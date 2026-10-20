package com.pos.purchasing.dto;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;

/** One line of a purchase order. The cost is the supplier's price, never the retail price. */
public record PurchaseOrderItemRequest(
        @NotNull UUID productId,
        @NotNull @DecimalMin(value = "0.001", message = "must be greater than 0")
        @Digits(integer = 9, fraction = 3, message = "at most 9 digits and 3 decimal places") BigDecimal quantity,
        @NotNull @DecimalMin(value = "0.01", message = "must be greater than 0")
        @Digits(integer = 10, fraction = 2, message = "at most 2 decimal places") BigDecimal unitCost,
        @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal discountAmount,
        @DecimalMin("0.00") @DecimalMax("100.00") @Digits(integer = 3, fraction = 2) BigDecimal taxRatePercent) {
}
