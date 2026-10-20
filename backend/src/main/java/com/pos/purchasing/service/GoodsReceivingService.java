package com.pos.purchasing.service;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.catalog.entity.Product;
import com.pos.catalog.repository.ProductRepository;
import com.pos.inventory.entity.InventoryTransaction;
import com.pos.inventory.entity.MovementType;
import com.pos.inventory.repository.InventoryTransactionRepository;
import com.pos.purchasing.dto.GoodsReceiptLineRequest;
import com.pos.purchasing.dto.GoodsReceiptRequest;
import com.pos.purchasing.dto.GoodsReceiptResponse;
import com.pos.purchasing.entity.GoodsReceipt;
import com.pos.purchasing.entity.GoodsReceiptItem;
import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderItem;
import com.pos.purchasing.entity.PurchaseOrderStatus;
import com.pos.purchasing.exception.PurchasingException;
import com.pos.purchasing.repository.GoodsReceiptRepository;
import com.pos.purchasing.repository.PurchaseOrderItemRepository;
import com.pos.purchasing.repository.PurchaseOrderRepository;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;

/**
 * Confirms a delivery as ONE database transaction: the goods receipt and its lines, the stock
 * increase, the ledger entries, the received totals and the order status commit together or not at
 * all.
 *
 * <h2>Concurrency</h2>
 * The purchase order row is locked first ({@code SELECT ... FOR UPDATE}), then its lines, then the
 * affected products in ascending id order. Receiving, approving and cancelling the same order are
 * therefore serialised, and outstanding quantities are recomputed from the locked rows, so two
 * users cannot both receive the same outstanding quantity. A database CHECK
 * ({@code received_quantity <= ordered_quantity}) is the last line of defence.
 *
 * <h2>Idempotency</h2>
 * The client's {@code Idempotency-Key} is stored on the receipt (unique index) with a hash of the
 * request. A transaction-scoped advisory lock on the key serialises concurrent retries, so a retry
 * or double-click returns the original receipt instead of adding stock twice. A failed attempt
 * rolls back with its key, so the key stays usable.
 *
 * <h2>Accepted vs rejected</h2>
 * Only accepted quantities enter sellable stock. Rejected goods are recorded on the receipt for
 * audit and never touch stock. Outstanding = ordered - accepted, so rejected units remain owed.
 */
@Service
@RequiredArgsConstructor
public class GoodsReceivingService {

    private static final Logger log = LoggerFactory.getLogger(GoodsReceivingService.class);
    private static final DateTimeFormatter GR_DATE = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);

    private final PurchaseOrderRepository orderRepository;
    private final PurchaseOrderItemRepository itemRepository;
    private final GoodsReceiptRepository receiptRepository;
    private final ProductRepository productRepository;
    private final InventoryTransactionRepository ledger;
    private final EntityManager entityManager;

    /** {@code replayed} is true when an earlier identical request is being returned. */
    public record Outcome(GoodsReceiptResponse receipt, boolean replayed) {
    }

    @Transactional
    public Outcome receive(AuthenticatedUser actor, UUID orderId, String idempotencyKey, GoodsReceiptRequest request) {
        if (idempotencyKey == null || !idempotencyKey.matches("[A-Za-z0-9_-]{1,64}")) {
            throw PurchasingException.invalidIdempotencyKey();
        }
        log.info("goods_receipt.attempt key={} order={} lines={} actor={}",
                idempotencyKey, orderId, request.lines().size(), actor.id());
        try {
            return doReceive(actor, orderId, idempotencyKey, request);
        } catch (PurchasingException ex) {
            log.warn("goods_receipt.rejected key={} order={} code={} detail=\"{}\" actor={}",
                    idempotencyKey, orderId, ex.getCode(), ex.getMessage(), actor.id());
            throw ex;
        }
    }

    private Outcome doReceive(AuthenticatedUser actor, UUID orderId, String key, GoodsReceiptRequest request) {
        String requestHash = fingerprint(orderId, request);

        // 1. serialise attempts that share a key (released at commit/rollback)
        entityManager.createNativeQuery("select cast(pg_advisory_xact_lock(hashtextextended(:k, 0)) as text)")
                .setParameter("k", key).getSingleResult();

        Optional<GoodsReceipt> existing = receiptRepository.findDetailedByIdempotencyKey(key);
        if (existing.isPresent()) {
            GoodsReceipt receipt = existing.get();
            if (!receipt.getRequestHash().equals(requestHash) || !receipt.getReceivedBy().equals(actor.id())) {
                throw PurchasingException.idempotencyKeyReused();
            }
            log.info("goods_receipt.idempotent_replay key={} receipt={} actor={}", key, receipt.getReceiptNumber(), actor.id());
            return new Outcome(toResponse(receipt, receipt.getPurchaseOrder()), true);
        }

        // 2. lock the order, then its lines (fixed order); only now are the figures authoritative
        PurchaseOrder order = orderRepository.findByIdForUpdate(orderId)
                .orElseThrow(() -> PurchasingException.orderNotFound(orderId));
        if (!order.getStatus().canReceive()) {
            throw PurchasingException.invalidState("receive goods for", order.getPoNumber(), order.getStatus());
        }
        Map<UUID, PurchaseOrderItem> items = itemRepository.findAllByOrderIdForUpdate(orderId).stream()
                .collect(Collectors.toMap(PurchaseOrderItem::getId, Function.identity()));

        // 3. validate every submitted line against the locked, authoritative quantities
        record Accepted(PurchaseOrderItem item, GoodsReceiptLineRequest line) {
        }
        List<Accepted> lines = new ArrayList<>();
        Set<UUID> seen = new HashSet<>();
        for (GoodsReceiptLineRequest line : request.lines()) {
            PurchaseOrderItem item = items.get(line.purchaseOrderItemId());
            if (item == null) {
                throw PurchasingException.unknownLine(line.purchaseOrderItemId());
            }
            if (!seen.add(item.getId())) {
                throw PurchasingException.duplicateReceiptLine(item.getId());
            }
            validateLine(item, line);
            if (line.deliveredQuantity().signum() > 0) {
                lines.add(new Accepted(item, line));
            }
        }
        if (lines.isEmpty()) {
            throw PurchasingException.nothingDelivered();
        }

        // 4. lock the affected products in ascending id order
        List<UUID> productIds = lines.stream().map(a -> a.item().getProduct().getId()).sorted().toList();
        Map<UUID, Product> products = productRepository.findAllByIdForUpdate(productIds).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));

        // 5. create the immutable receipt
        Instant now = Instant.now();
        GoodsReceipt receipt = GoodsReceipt.builder()
                .receiptNumber("GR" + GR_DATE.format(now) + "-" + String.format("%06d", receiptRepository.nextReceiptSequence()))
                .purchaseOrder(order)
                .supplier(order.getSupplier())
                .receivedAt(now)
                .receivedBy(actor.id())
                .receivedByName(actor.name())
                .deliveryNoteNumber(blankToNull(request.deliveryNoteNumber()))
                .notes(blankToNull(request.notes()))
                .idempotencyKey(key)
                .requestHash(requestHash)
                .build();
        lines.sort(Comparator.comparing(a -> a.item().getLineNumber()));
        for (Accepted a : lines) {
            PurchaseOrderItem item = a.item();
            GoodsReceiptLineRequest line = a.line();
            receipt.getItems().add(GoodsReceiptItem.builder()
                    .goodsReceipt(receipt)
                    .purchaseOrderItem(item)
                    .product(item.getProduct())
                    .productName(item.getProductName())
                    .productSku(item.getProductSku())
                    .orderedQuantity(item.getOrderedQuantity())
                    .previouslyReceivedQuantity(item.getReceivedQuantity())
                    .deliveredQuantity(line.deliveredQuantity())
                    .acceptedQuantity(line.acceptedQuantity())
                    .rejectedQuantity(line.rejectedQuantity())
                    .unitCost(item.getUnitCost())
                    .discrepancyReason(blankToNull(line.discrepancyReason()))
                    .build());
        }
        receiptRepository.saveAndFlush(receipt);

        // 6. stock + ledger + received totals, accepted quantities only (rows are already locked)
        for (Accepted a : lines) {
            BigDecimal accepted = a.line().acceptedQuantity();
            if (accepted.signum() == 0) {
                continue;
            }
            Product product = products.get(a.item().getProduct().getId());
            BigDecimal before = product.getStockQuantity();
            BigDecimal after = before.add(accepted);
            product.setStockQuantity(after);

            ledger.save(InventoryTransaction.builder()
                    .product(product)
                    .movementType(MovementType.PURCHASE_RECEIPT)
                    .quantityChange(accepted)
                    .stockBefore(before)
                    .stockAfter(after)
                    .goodsReceiptId(receipt.getId())
                    .purchaseOrderId(order.getId())
                    .reason("Goods receipt " + receipt.getReceiptNumber())
                    .actorId(actor.id())
                    .build());

            a.item().setReceivedQuantity(a.item().getReceivedQuantity().add(accepted));
        }

        // 7. order status follows from the authoritative received totals
        boolean complete = items.values().stream().allMatch(i -> i.getOutstandingQuantity().signum() == 0);
        boolean anyReceived = items.values().stream().anyMatch(i -> i.getReceivedQuantity().signum() > 0);
        if (complete) {
            order.setStatus(PurchaseOrderStatus.RECEIVED);
        } else if (anyReceived) {
            order.setStatus(PurchaseOrderStatus.PARTIALLY_RECEIVED);
        }
        itemRepository.flush();
        productRepository.flush();
        ledger.flush();
        orderRepository.saveAndFlush(order);

        log.info("goods_receipt.completed key={} receipt={} order={} orderStatus={} lines={} actor={}",
                key, receipt.getReceiptNumber(), order.getPoNumber(), order.getStatus(), lines.size(), actor.id());
        return new Outcome(toResponse(receipt, order), false);
    }

    private static void validateLine(PurchaseOrderItem item, GoodsReceiptLineRequest line) {
        BigDecimal delivered = line.deliveredQuantity();
        BigDecimal accepted = line.acceptedQuantity();
        BigDecimal rejected = line.rejectedQuantity();
        String name = item.getProductName();

        if (item.getUnit().requiresWholeQuantities()
                && (delivered.remainder(BigDecimal.ONE).signum() != 0
                || accepted.remainder(BigDecimal.ONE).signum() != 0
                || rejected.remainder(BigDecimal.ONE).signum() != 0)) {
            throw PurchasingException.quantityMismatch(name, item.getId(),
                    "this product is counted in whole units; use whole-number quantities");
        }
        // Every delivered unit must be either accepted or rejected: nothing goes unaccounted for.
        if (delivered.compareTo(accepted.add(rejected)) != 0) {
            throw PurchasingException.quantityMismatch(name, item.getId(),
                    "delivered (" + plain(delivered) + ") must equal accepted (" + plain(accepted)
                            + ") plus rejected (" + plain(rejected) + ")");
        }
        if (accepted.compareTo(item.getOutstandingQuantity()) > 0) {
            throw PurchasingException.exceedsOutstanding(name, item.getId(),
                    plain(accepted), plain(item.getOutstandingQuantity()));
        }
        if (rejected.signum() > 0 && (line.discrepancyReason() == null || line.discrepancyReason().isBlank())) {
            throw PurchasingException.discrepancyReasonRequired(name, item.getId());
        }
    }

    // ---- queries ------------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public GoodsReceiptResponse get(UUID receiptId) {
        GoodsReceipt receipt = receiptRepository.findDetailedById(receiptId)
                .orElseThrow(() -> PurchasingException.receiptNotFound(receiptId));
        return toResponse(receipt, receipt.getPurchaseOrder());
    }

    @Transactional(readOnly = true)
    public List<GoodsReceiptResponse> listForOrder(UUID orderId) {
        PurchaseOrder order = orderRepository.findDetailedById(orderId)
                .orElseThrow(() -> PurchasingException.orderNotFound(orderId));
        return receiptRepository.findAllDetailedByPurchaseOrderId(orderId).stream()
                .map(r -> toResponse(r, order)).toList();
    }

    private GoodsReceiptResponse toResponse(GoodsReceipt receipt, PurchaseOrder order) {
        List<GoodsReceiptResponse.StockChange> changes = ledger.findAllByGoodsReceiptIdOrderByCreatedAtAsc(receipt.getId())
                .stream()
                .map(t -> new GoodsReceiptResponse.StockChange(
                        t.getProduct().getId(), t.getProduct().getName(), t.getQuantityChange(),
                        t.getStockBefore(), t.getStockAfter(), t.getId(), t.getMovementNo()))
                .toList();
        return GoodsReceiptResponse.from(receipt, order, changes);
    }

    // ---- helpers ------------------------------------------------------------------------------

    private static String plain(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /** Canonical SHA-256 of the logical request, so a retry matches and a changed delivery does not. */
    static String fingerprint(UUID orderId, GoodsReceiptRequest request) {
        StringBuilder canonical = new StringBuilder("order=").append(orderId).append(';');
        request.lines().stream()
                .sorted(Comparator.comparing(GoodsReceiptLineRequest::purchaseOrderItemId))
                .forEach(l -> canonical.append(l.purchaseOrderItemId())
                        .append(':').append(plain(l.deliveredQuantity()))
                        .append(':').append(plain(l.acceptedQuantity()))
                        .append(':').append(plain(l.rejectedQuantity()))
                        .append(':').append(l.discrepancyReason() == null ? "" : l.discrepancyReason().trim())
                        .append(';'));
        canonical.append("note=").append(request.deliveryNoteNumber() == null ? "" : request.deliveryNoteNumber().trim())
                .append(";notes=").append(request.notes() == null ? "" : request.notes().trim());
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(canonical.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
