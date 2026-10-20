package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.pos.purchasing.entity.GoodsReceipt;
import com.pos.purchasing.entity.GoodsReceiptItem;
import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderStatus;

public record GoodsReceiptResponse(
        UUID id,
        String receiptNumber,
        UUID purchaseOrderId,
        String poNumber,
        PurchaseOrderStatus orderStatus,
        UUID supplierId,
        String supplierName,
        Instant receivedAt,
        UUID receivedBy,
        String receivedByName,
        String deliveryNoteNumber,
        String notes,
        String status,
        List<Line> lines,
        List<StockChange> stockChanges,
        List<Outstanding> outstanding) {

    public record Line(
            UUID purchaseOrderItemId,
            UUID productId,
            String productName,
            String sku,
            BigDecimal orderedQuantity,
            BigDecimal previouslyReceivedQuantity,
            BigDecimal deliveredQuantity,
            BigDecimal acceptedQuantity,
            BigDecimal rejectedQuantity,
            BigDecimal unitCost,
            String discrepancyReason) {

        static Line from(GoodsReceiptItem item) {
            return new Line(
                    item.getPurchaseOrderItem().getId(),
                    item.getProduct().getId(),
                    item.getProductName(),
                    item.getProductSku(),
                    item.getOrderedQuantity(),
                    item.getPreviouslyReceivedQuantity(),
                    item.getDeliveredQuantity(),
                    item.getAcceptedQuantity(),
                    item.getRejectedQuantity(),
                    item.getUnitCost(),
                    item.getDiscrepancyReason());
        }
    }

    /** The ledger entry written for accepted goods: proof of exactly how stock moved. */
    public record StockChange(
            UUID productId,
            String productName,
            BigDecimal quantityChange,
            BigDecimal stockBefore,
            BigDecimal stockAfter,
            UUID movementId,
            Long movementNo) {
    }

    /** What is still owed on the order after this receipt. */
    public record Outstanding(UUID purchaseOrderItemId, String productName, String sku, BigDecimal outstandingQuantity) {
    }

    public static GoodsReceiptResponse from(GoodsReceipt receipt, PurchaseOrder order, List<StockChange> stockChanges) {
        List<Outstanding> outstanding = order.getItems().stream()
                .filter(i -> i.getOutstandingQuantity().signum() > 0)
                .map(i -> new Outstanding(i.getId(), i.getProductName(), i.getProductSku(), i.getOutstandingQuantity()))
                .toList();
        return new GoodsReceiptResponse(
                receipt.getId(),
                receipt.getReceiptNumber(),
                order.getId(),
                order.getPoNumber(),
                order.getStatus(),
                receipt.getSupplier().getId(),
                receipt.getSupplier().getName(),
                receipt.getReceivedAt(),
                receipt.getReceivedBy(),
                receipt.getReceivedByName(),
                receipt.getDeliveryNoteNumber(),
                receipt.getNotes(),
                receipt.getStatus(),
                receipt.getItems().stream()
                        .sorted((a, b) -> a.getProductName().compareToIgnoreCase(b.getProductName()))
                        .map(Line::from).toList(),
                stockChanges,
                outstanding);
    }
}
