package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.entity.PurchaseOrderStatus;

public record PurchaseOrderResponse(
        UUID id,
        String poNumber,
        PurchaseOrderStatus status,
        SupplierRef supplier,
        LocalDate orderDate,
        LocalDate expectedDeliveryDate,
        String notes,
        BigDecimal subtotal,
        BigDecimal discountTotal,
        BigDecimal taxTotal,
        BigDecimal grandTotal,
        UUID createdBy,
        String createdByName,
        UUID approvedBy,
        String approvedByName,
        Instant approvedAt,
        String cancelledByName,
        Instant cancelledAt,
        String cancelReason,
        List<PurchaseOrderItemResponse> items,
        int receiptCount,
        Instant createdAt,
        Instant updatedAt) {

    public record SupplierRef(UUID id, String code, String name, boolean active) {
    }

    public static PurchaseOrderResponse from(PurchaseOrder po, int receiptCount) {
        return new PurchaseOrderResponse(
                po.getId(),
                po.getPoNumber(),
                po.getStatus(),
                new SupplierRef(po.getSupplier().getId(), po.getSupplier().getCode(),
                        po.getSupplier().getName(), po.getSupplier().isActive()),
                po.getOrderDate(),
                po.getExpectedDeliveryDate(),
                po.getNotes(),
                po.getSubtotal(),
                po.getDiscountTotal(),
                po.getTaxTotal(),
                po.getGrandTotal(),
                po.getCreatedBy(),
                po.getCreatedByName(),
                po.getApprovedBy(),
                po.getApprovedByName(),
                po.getApprovedAt(),
                po.getCancelledByName(),
                po.getCancelledAt(),
                po.getCancelReason(),
                po.getItems().stream().map(PurchaseOrderItemResponse::from).toList(),
                receiptCount,
                po.getCreatedAt(),
                po.getUpdatedAt());
    }
}
