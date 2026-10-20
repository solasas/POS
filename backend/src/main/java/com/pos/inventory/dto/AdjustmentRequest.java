package com.pos.inventory.dto;

import java.math.BigDecimal;
import java.util.UUID;

import com.pos.inventory.entity.AdjustmentReason;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * A manual stock correction. Provide exactly one of:
 * <ul>
 *   <li>{@code quantityChange}: signed delta (positive adds, negative removes), or</li>
 *   <li>{@code countedQuantity}: the physically counted quantity, only with COUNT_CORRECTION; the server
 *       calculates the delta against the stock on hand at the moment of the adjustment.</li>
 * </ul>
 * {@code confirmed} must be true: the caller has explicitly confirmed the change. Stock-before and
 * stock-after are never accepted from the client.
 */
public record AdjustmentRequest(
        @NotNull UUID productId,
        @NotNull AdjustmentReason reasonCode,
        @Digits(integer = 8, fraction = 3, message = "at most 3 decimal places") BigDecimal quantityChange,
        @DecimalMin(value = "0.000", message = "cannot be negative")
        @Digits(integer = 8, fraction = 3, message = "at most 3 decimal places") BigDecimal countedQuantity,
        @Size(max = 255) String note,
        @NotNull Boolean confirmed) {
}
