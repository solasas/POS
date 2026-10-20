package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderStatus;

public record PurchaseOrderSummaryResponse(
        UUID id,
        String poNumber,
        PurchaseOrderStatus status,
        UUID supplierId,
        String supplierCode,
        String supplierName,
        LocalDate orderDate,
        LocalDate expectedDeliveryDate,
        int lineCount,
        int outstandingLines,
        BigDecimal grandTotal,
        Instant createdAt) {

    public static PurchaseOrderSummaryResponse from(PurchaseOrder po) {
        long outstanding = po.getItems().stream()
                .filter(i -> i.getOutstandingQuantity().signum() > 0).count();
        return new PurchaseOrderSummaryResponse(
                po.getId(),
                po.getPoNumber(),
                po.getStatus(),
                po.getSupplier().getId(),
                po.getSupplier().getCode(),
                po.getSupplier().getName(),
                po.getOrderDate(),
                po.getExpectedDeliveryDate(),
                po.getItems().size(),
                (int) outstanding,
                po.getGrandTotal(),
                po.getCreatedAt());
    }
}
