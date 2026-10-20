package com.pos.inventory.service;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.catalog.entity.Product;
import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.catalog.repository.ProductRepository;
import com.pos.inventory.dto.InventoryItemResponse;
import com.pos.inventory.dto.InventoryItemResponse.LatestMovement;
import com.pos.inventory.dto.InventoryItemResponse.StockStatus;
import com.pos.inventory.dto.InventoryMovementResponse;
import com.pos.inventory.dto.InventorySummaryResponse;
import com.pos.inventory.entity.InventoryTransaction;
import com.pos.inventory.entity.MovementType;
import com.pos.inventory.exception.InventoryException;
import com.pos.inventory.repository.InventoryTransactionRepository;
import com.pos.purchasing.entity.GoodsReceipt;
import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderStatus;
import com.pos.purchasing.repository.GoodsReceiptRepository;
import com.pos.purchasing.repository.PurchaseOrderItemRepository;
import com.pos.purchasing.repository.PurchaseOrderRepository;
import com.pos.sales.entity.Sale;

import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import lombok.RequiredArgsConstructor;

/** Read side of inventory: stock positions, the movement history and the dashboard summary. */
@Service
@RequiredArgsConstructor
public class InventoryQueryService {

    private static final List<PurchaseOrderStatus> AWAITING = List.of(
            PurchaseOrderStatus.APPROVED, PurchaseOrderStatus.PARTIALLY_RECEIVED);

    private final ProductRepository productRepository;
    private final InventoryTransactionRepository ledger;
    private final PurchaseOrderRepository orderRepository;
    private final PurchaseOrderItemRepository orderItemRepository;
    private final GoodsReceiptRepository receiptRepository;
    private final MovementMapper mapper;

    // ---- movement history ---------------------------------------------------------------------

    public record MovementFilter(
            UUID productId, String sku, MovementType type, Instant from, Instant to, UUID relatedId, String reference) {
    }

    @Transactional(readOnly = true)
    public Page<InventoryMovementResponse> movements(MovementFilter f, Pageable pageable) {
        Specification<InventoryTransaction> spec = (root, query, cb) -> cb.conjunction();
        if (f.productId() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("product").get("id"), f.productId()));
        }
        if (f.sku() != null && !f.sku().isBlank()) {
            String pattern = "%" + f.sku().trim().toLowerCase()
                    .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            spec = spec.and((root, query, cb) -> cb.like(cb.lower(root.get("product").get("sku")), pattern, '\\'));
        }
        if (f.type() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("movementType"), f.type()));
        }
        if (f.from() != null) {
            spec = spec.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("createdAt"), f.from()));
        }
        if (f.to() != null) {
            spec = spec.and((root, query, cb) -> cb.lessThan(root.get("createdAt"), f.to()));
        }
        if (f.relatedId() != null) {
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.equal(root.get("saleId"), f.relatedId()),
                    cb.equal(root.get("goodsReceiptId"), f.relatedId()),
                    cb.equal(root.get("purchaseOrderId"), f.relatedId()),
                    cb.equal(root.get("id"), f.relatedId())));
        }
        if (f.reference() != null && !f.reference().isBlank()) {
            String ref = f.reference().trim().toUpperCase();
            spec = spec.and((root, query, cb) -> {
                List<Predicate> any = new ArrayList<>();
                Subquery<UUID> sales = query.subquery(UUID.class);
                Root<Sale> s = sales.from(Sale.class);
                sales.select(s.get("id")).where(cb.equal(cb.upper(s.get("saleNumber")), ref));
                any.add(root.get("saleId").in(sales));

                Subquery<UUID> receipts = query.subquery(UUID.class);
                Root<GoodsReceipt> r = receipts.from(GoodsReceipt.class);
                receipts.select(r.get("id")).where(cb.equal(cb.upper(r.get("receiptNumber")), ref));
                any.add(root.get("goodsReceiptId").in(receipts));

                Subquery<UUID> orders = query.subquery(UUID.class);
                Root<PurchaseOrder> o = orders.from(PurchaseOrder.class);
                orders.select(o.get("id")).where(cb.equal(cb.upper(o.get("poNumber")), ref));
                any.add(root.get("purchaseOrderId").in(orders));

                if (ref.matches("MV-\\d{1,12}")) {
                    any.add(cb.equal(root.get("movementNo"), Long.parseLong(ref.substring(3))));
                }
                return cb.or(any.toArray(Predicate[]::new));
            });
        }
        Page<InventoryTransaction> page = ledger.findAll(spec, pageable);
        List<InventoryMovementResponse> mapped = mapper.map(page.getContent());
        return new org.springframework.data.domain.PageImpl<>(mapped, pageable, page.getTotalElements());
    }

    @Transactional(readOnly = true)
    public InventoryMovementResponse movement(UUID id) {
        InventoryTransaction row = ledger.findDetailedById(id).orElseThrow(() -> InventoryException.movementNotFound(id));
        return mapper.mapOne(row);
    }

    // ---- stock positions ----------------------------------------------------------------------------

    public record ItemFilter(String search, UUID categoryId, StockStatus status, Boolean active) {
    }

    @Transactional(readOnly = true)
    public Page<InventoryItemResponse> items(ItemFilter f, Pageable pageable) {
        Specification<Product> spec = (root, query, cb) -> cb.conjunction();
        if (f.search() != null && !f.search().isBlank()) {
            String pattern = "%" + f.search().trim().toLowerCase()
                    .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), pattern, '\\'),
                    cb.like(cb.lower(root.get("sku")), pattern, '\\'),
                    cb.like(cb.lower(root.get("barcode")), pattern, '\\')));
        }
        if (f.categoryId() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("category").get("id"), f.categoryId()));
        }
        if (f.active() != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), f.active()));
        }
        if (f.status() != null) {
            spec = spec.and((root, query, cb) -> switch (f.status()) {
                case OVERSOLD -> cb.lessThan(root.<BigDecimal>get("stockQuantity"), BigDecimal.ZERO);
                case OUT_OF_STOCK -> cb.equal(root.<BigDecimal>get("stockQuantity"), BigDecimal.ZERO);
                case LOW_STOCK -> cb.and(
                        cb.greaterThan(root.<BigDecimal>get("stockQuantity"), BigDecimal.ZERO),
                        cb.lessThanOrEqualTo(root.<BigDecimal>get("stockQuantity"), root.<BigDecimal>get("lowStockThreshold")));
                case IN_STOCK -> cb.greaterThan(root.<BigDecimal>get("stockQuantity"), root.<BigDecimal>get("lowStockThreshold"));
            });
        }

        Page<Product> page = productRepository.findAll(spec, pageable);
        List<UUID> ids = page.getContent().stream().map(Product::getId).toList();

        Map<UUID, BigDecimal> onOrder = new HashMap<>();
        Map<UUID, LatestMovement> latest = new HashMap<>();
        if (!ids.isEmpty()) {
            for (Object[] row : orderItemRepository.outstandingByProduct(ids)) {
                onOrder.put((UUID) row[0], (BigDecimal) row[1]);
            }
            for (Object[] row : ledger.findLatestPerProduct(ids)) {
                Instant at = row[3] instanceof Timestamp ts ? ts.toInstant() : (Instant) row[3];
                Long no = row[4] == null ? null : ((Number) row[4]).longValue();
                latest.put((UUID) row[0], new LatestMovement(MovementType.valueOf((String) row[1]),
                        (BigDecimal) row[2], at, InventoryMovementResponse.referenceFor(no)));
            }
        }

        return page.map(p -> new InventoryItemResponse(
                p.getId(), p.getName(), p.getSku(), p.getBarcode(), p.getCategory().getName(), p.getUnit(),
                p.isActive(), p.getStockQuantity(), p.getLowStockThreshold(),
                StockStatus.of(p.getStockQuantity(), p.getLowStockThreshold()),
                onOrder.getOrDefault(p.getId(), BigDecimal.ZERO), latest.get(p.getId())));
    }

    // ---- dashboard summary ---------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public InventorySummaryResponse summary() {
        List<InventorySummaryResponse.UnitTotal> units = new ArrayList<>();
        for (Object[] row : productRepository.unitsOnHand()) {
            units.add(new InventorySummaryResponse.UnitTotal((UnitOfMeasure) row[0], (BigDecimal) row[1], (Long) row[2]));
        }

        List<PurchaseOrder> awaiting = orderRepository.findAwaitingGoods(AWAITING, PageRequest.of(0, 5));
        List<InventorySummaryResponse.OrderRef> outstanding = awaiting.stream()
                .map(po -> orderRef(po, null)).toList();

        // newest receipts first; show each order once, with the time of its latest receipt
        Map<UUID, InventorySummaryResponse.OrderRef> recent = new LinkedHashMap<>();
        for (GoodsReceipt receipt : receiptRepository.findRecent(PageRequest.of(0, 20))) {
            PurchaseOrder po = receipt.getPurchaseOrder();
            if (recent.size() < 5) {
                recent.putIfAbsent(po.getId(), new InventorySummaryResponse.OrderRef(
                        po.getId(), po.getPoNumber(), receipt.getSupplier().getName(), po.getStatus(),
                        po.getExpectedDeliveryDate(), receipt.getReceivedAt(), 0));
            }
        }

        List<InventoryMovementResponse> recentMovements = mapper.map(ledger.findTop8ByOrderByCreatedAtDescIdDesc());

        return new InventorySummaryResponse(
                productRepository.countByActiveTrue(),
                productRepository.countActiveOutOfStock(),
                productRepository.countActiveOversold(),
                productRepository.countActiveLowStock(),
                units,
                orderRepository.countByStatusIn(AWAITING),
                outstanding,
                List.copyOf(recent.values()),
                recentMovements);
    }

    private static InventorySummaryResponse.OrderRef orderRef(PurchaseOrder po, Instant lastReceivedAt) {
        int outstandingLines = (int) po.getItems().stream().filter(i -> i.getOutstandingQuantity().signum() > 0).count();
        return new InventorySummaryResponse.OrderRef(po.getId(), po.getPoNumber(), po.getSupplier().getName(),
                po.getStatus(), po.getExpectedDeliveryDate(), lastReceivedAt, outstandingLines);
    }
}
