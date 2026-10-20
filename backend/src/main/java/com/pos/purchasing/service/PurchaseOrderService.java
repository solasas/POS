package com.pos.purchasing.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.catalog.entity.Product;
import com.pos.catalog.repository.ProductRepository;
import com.pos.purchasing.dto.PurchaseOrderItemRequest;
import com.pos.purchasing.dto.PurchaseOrderRequest;
import com.pos.purchasing.dto.PurchaseOrderResponse;
import com.pos.purchasing.dto.PurchaseOrderSummaryResponse;
import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderItem;
import com.pos.purchasing.entity.PurchaseOrderStatus;
import com.pos.purchasing.exception.PurchasingException;
import com.pos.purchasing.repository.GoodsReceiptRepository;
import com.pos.purchasing.repository.PurchaseOrderRepository;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.service.SupplierService;

import lombok.RequiredArgsConstructor;

/**
 * Purchase-order lifecycle. A draft is freely editable and never touches stock. Approval freezes
 * the commercial terms (also enforced by database triggers). Only a receipt (see
 * {@link GoodsReceivingService}) changes received quantities and the receiving statuses.
 */
@Service
@RequiredArgsConstructor
public class PurchaseOrderService {

    private static final Logger log = LoggerFactory.getLogger(PurchaseOrderService.class);
    private static final DateTimeFormatter PO_DATE = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);

    private final PurchaseOrderRepository orderRepository;
    private final GoodsReceiptRepository receiptRepository;
    private final ProductRepository productRepository;
    private final SupplierService supplierService;

    // ---- queries ---------------------------------------------------------------------------

    public record Filter(PurchaseOrderStatus status, UUID supplierId, String search, LocalDate from, LocalDate to) {
    }

    @Transactional(readOnly = true)
    public Page<PurchaseOrderSummaryResponse> list(Filter filter, Pageable pageable) {
        Specification<PurchaseOrder> spec = (root, query, cb) -> cb.conjunction();
        if (filter.status() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("status"), filter.status()));
        }
        if (filter.supplierId() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("supplier").get("id"), filter.supplierId()));
        }
        if (filter.search() != null && !filter.search().isBlank()) {
            String pattern = "%" + filter.search().trim().toLowerCase()
                    .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            spec = spec.and((root, query, cb) -> cb.like(cb.lower(root.get("poNumber")), pattern, '\\'));
        }
        if (filter.from() != null) {
            spec = spec.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("orderDate"), filter.from()));
        }
        if (filter.to() != null) {
            spec = spec.and((root, query, cb) -> cb.lessThanOrEqualTo(root.get("orderDate"), filter.to()));
        }
        return orderRepository.findAll(spec, pageable).map(PurchaseOrderSummaryResponse::from);
    }

    @Transactional(readOnly = true)
    public Page<PurchaseOrderSummaryResponse> listForSupplier(UUID supplierId, Pageable pageable) {
        supplierService.get(supplierId);   // 404 if unknown
        return list(new Filter(null, supplierId, null, null, null), pageable);
    }

    @Transactional(readOnly = true)
    public PurchaseOrderResponse get(UUID id) {
        return toResponse(findDetailed(id));
    }

    // ---- commands ---------------------------------------------------------------------------

    @Transactional
    public PurchaseOrderResponse create(AuthenticatedUser actor, PurchaseOrderRequest request) {
        Supplier supplier = supplierService.requireActive(request.supplierId());
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        validateExpectedDate(request.expectedDeliveryDate(), today);

        Instant now = Instant.now();
        PurchaseOrder po = PurchaseOrder.builder()
                .poNumber("PO" + PO_DATE.format(now) + "-" + String.format("%06d", orderRepository.nextPoSequence()))
                .supplier(supplier)
                .status(PurchaseOrderStatus.DRAFT)
                .orderDate(today)
                .createdBy(actor.id())
                .createdByName(actor.name())
                .subtotal(BigDecimal.ZERO)
                .discountTotal(BigDecimal.ZERO)
                .taxTotal(BigDecimal.ZERO)
                .grandTotal(BigDecimal.ZERO)
                .build();
        applyContent(po, request);
        PurchaseOrder saved = orderRepository.saveAndFlush(po);
        log.info("purchase_order.created po={} supplier={} lines={} total={} actor={}",
                saved.getPoNumber(), supplier.getCode(), saved.getItems().size(), saved.getGrandTotal(), actor.id());
        return toResponse(saved);
    }

    @Transactional
    public PurchaseOrderResponse update(AuthenticatedUser actor, UUID id, PurchaseOrderRequest request) {
        PurchaseOrder po = lock(id);
        requireStatus(po, "edit", PurchaseOrderStatus.DRAFT);

        po.setSupplier(supplierService.requireActive(request.supplierId()));
        validateExpectedDate(request.expectedDeliveryDate(), po.getOrderDate());

        // replace the lines: delete the old ones first so the (order, product) unique key is free
        po.getItems().clear();
        orderRepository.flush();
        applyContent(po, request);
        PurchaseOrder saved = orderRepository.saveAndFlush(po);
        log.info("purchase_order.updated po={} lines={} total={} actor={}",
                saved.getPoNumber(), saved.getItems().size(), saved.getGrandTotal(), actor.id());
        return toResponse(saved);
    }

    @Transactional
    public PurchaseOrderResponse approve(AuthenticatedUser actor, UUID id) {
        PurchaseOrder po = lock(id);
        requireStatus(po, "approve", PurchaseOrderStatus.DRAFT);

        // the draft may have sat around: the supplier and every product must still be eligible
        if (!po.getSupplier().isActive()) {
            throw PurchasingException.supplierInactive(po.getSupplier().getName());
        }
        for (PurchaseOrderItem item : po.getItems()) {
            if (!item.getProduct().isActive()) {
                throw PurchasingException.productInactive(item.getProductName(), item.getProduct().getId());
            }
        }

        po.setStatus(PurchaseOrderStatus.APPROVED);
        po.setApprovedBy(actor.id());
        po.setApprovedByName(actor.name());
        po.setApprovedAt(Instant.now());
        PurchaseOrder saved = orderRepository.saveAndFlush(po);
        log.info("purchase_order.approved po={} actor={}", saved.getPoNumber(), actor.id());
        return toResponse(saved);
    }

    @Transactional
    public PurchaseOrderResponse cancel(AuthenticatedUser actor, UUID id, String reason) {
        PurchaseOrder po = lock(id);
        requireStatus(po, "cancel", PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.APPROVED);

        // any receipt means goods physically arrived; that needs a returns process, not a cancel
        if (receiptRepository.existsByPurchaseOrderId(po.getId())) {
            throw PurchasingException.cannotCancelReceived(po.getPoNumber());
        }
        String trimmed = reason == null || reason.isBlank() ? null : reason.trim();
        if (po.getStatus() == PurchaseOrderStatus.APPROVED && trimmed == null) {
            throw PurchasingException.cancelReasonRequired();
        }

        po.setStatus(PurchaseOrderStatus.CANCELLED);
        po.setCancelledBy(actor.id());
        po.setCancelledByName(actor.name());
        po.setCancelledAt(Instant.now());
        po.setCancelReason(trimmed);
        PurchaseOrder saved = orderRepository.saveAndFlush(po);
        log.info("purchase_order.cancelled po={} actor={}", saved.getPoNumber(), actor.id());
        return toResponse(saved);
    }

    // ---- helpers ------------------------------------------------------------------------------

    private void applyContent(PurchaseOrder po, PurchaseOrderRequest request) {
        po.setExpectedDeliveryDate(request.expectedDeliveryDate());
        po.setNotes(request.notes() == null || request.notes().isBlank() ? null : request.notes().trim());

        Set<UUID> seen = new HashSet<>();
        for (PurchaseOrderItemRequest line : request.items()) {
            if (!seen.add(line.productId())) {
                throw PurchasingException.duplicateLine(line.productId());
            }
        }
        Map<UUID, Product> products = productRepository.findAllById(seen).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));

        List<PurchaseOrderItem> items = new ArrayList<>();
        BigDecimal subtotal = BigDecimal.ZERO;
        BigDecimal discountTotal = BigDecimal.ZERO;
        BigDecimal taxTotal = BigDecimal.ZERO;
        BigDecimal grandTotal = BigDecimal.ZERO;
        int lineNumber = 1;

        for (PurchaseOrderItemRequest line : request.items()) {
            Product product = products.get(line.productId());
            if (product == null) {
                throw PurchasingException.productNotFound(line.productId());
            }
            if (!product.isActive()) {
                throw PurchasingException.productInactive(product.getName(), product.getId());
            }
            if (product.getUnit().requiresWholeQuantities() && line.quantity().remainder(BigDecimal.ONE).signum() != 0) {
                throw PurchasingException.invalidQuantity("'" + product.getName()
                        + "' is counted in whole units and needs a whole-number quantity", product.getId());
            }
            PurchaseOrderPricing.Line priced = PurchaseOrderPricing.price(
                    line.quantity(), line.unitCost(), line.discountAmount(), line.taxRatePercent());
            if (priced == null) {
                throw PurchasingException.invalidAmount(
                        "'" + product.getName() + "': discount cannot exceed the line amount", product.getId());
            }

            items.add(PurchaseOrderItem.builder()
                    .purchaseOrder(po)
                    .lineNumber(lineNumber++)
                    .product(product)
                    .productName(product.getName())
                    .productSku(product.getSku())
                    .unit(product.getUnit())
                    .orderedQuantity(line.quantity())
                    .unitCost(line.unitCost())
                    .discountAmount(priced.discount())
                    .taxRate(line.taxRatePercent() == null ? BigDecimal.ZERO : line.taxRatePercent())
                    .taxAmount(priced.tax())
                    .lineTotal(priced.total())
                    .build());
            subtotal = subtotal.add(priced.gross());
            discountTotal = discountTotal.add(priced.discount());
            taxTotal = taxTotal.add(priced.tax());
            grandTotal = grandTotal.add(priced.total());
        }

        po.getItems().addAll(items);
        po.setSubtotal(subtotal);
        po.setDiscountTotal(discountTotal);
        po.setTaxTotal(taxTotal);
        po.setGrandTotal(grandTotal);
    }

    private static void validateExpectedDate(LocalDate expected, LocalDate orderDate) {
        if (expected != null && expected.isBefore(orderDate)) {
            throw new PurchasingException(org.springframework.http.HttpStatus.BAD_REQUEST, "INVALID_DATE",
                    "Expected delivery date cannot be before the order date", "expectedDeliveryDate");
        }
    }

    private static void requireStatus(PurchaseOrder po, String action, PurchaseOrderStatus... allowed) {
        for (PurchaseOrderStatus status : allowed) {
            if (po.getStatus() == status) {
                return;
            }
        }
        throw PurchasingException.invalidState(action, po.getPoNumber(), po.getStatus());
    }

    private PurchaseOrder lock(UUID id) {
        return orderRepository.findByIdForUpdate(id).orElseThrow(() -> PurchasingException.orderNotFound(id));
    }

    private PurchaseOrder findDetailed(UUID id) {
        return orderRepository.findDetailedById(id).orElseThrow(() -> PurchasingException.orderNotFound(id));
    }

    private PurchaseOrderResponse toResponse(PurchaseOrder po) {
        return PurchaseOrderResponse.from(po, (int) receiptRepository.countByPurchaseOrderId(po.getId()));
    }
}
