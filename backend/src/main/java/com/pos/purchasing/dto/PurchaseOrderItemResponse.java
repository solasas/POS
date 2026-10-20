package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.util.UUID;

import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.purchasing.entity.PurchaseOrderItem;

public record PurchaseOrderItemResponse(
        UUID id,
        int lineNumber,
        UUID productId,
        String productName,
        String sku,
        UnitOfMeasure unit,
        BigDecimal orderedQuantity,
        BigDecimal receivedQuantity,
        BigDecimal outstandingQuantity,
        BigDecimal unitCost,
        BigDecimal discountAmount,
        BigDecimal taxRatePercent,
        BigDecimal taxAmount,
        BigDecimal lineTotal) {

    public static PurchaseOrderItemResponse from(PurchaseOrderItem item) {
        return new PurchaseOrderItemResponse(
                item.getId(),
                item.getLineNumber(),
                item.getProduct().getId(),
                item.getProductName(),
                item.getProductSku(),
                item.getUnit(),
                item.getOrderedQuantity(),
                item.getReceivedQuantity(),
                item.getOutstandingQuantity(),
                item.getUnitCost(),
                item.getDiscountAmount(),
                item.getTaxRate(),
                item.getTaxAmount(),
                item.getLineTotal());
    }
}
