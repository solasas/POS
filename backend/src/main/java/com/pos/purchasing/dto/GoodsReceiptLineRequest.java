package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * What physically happened to one order line. {@code delivered} must equal {@code accepted + rejected}:
 * nothing may go unaccounted for. Previously-received totals and stock levels are server-side facts and
 * are never accepted from the client.
 */
public record GoodsReceiptLineRequest(
        @NotNull UUID purchaseOrderItemId,
        @NotNull @DecimalMin("0.000") @Digits(integer = 9, fraction = 3) BigDecimal deliveredQuantity,
        @NotNull @DecimalMin("0.000") @Digits(integer = 9, fraction = 3) BigDecimal acceptedQuantity,
        @NotNull @DecimalMin("0.000") @Digits(integer = 9, fraction = 3) BigDecimal rejectedQuantity,
        @Size(max = 500) String discrepancyReason) {
}
