package com.pos.inventory.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.inventory.entity.MovementType;

/**
 * One product's stock position. {@code stockQuantity} is what is physically on hand and sellable;
 * {@code onOrderQuantity} is approved-but-not-yet-received and is NOT available inventory.
 */
public record InventoryItemResponse(
        UUID productId,
        String name,
        String sku,
        String barcode,
        String categoryName,
        UnitOfMeasure unit,
        boolean active,
        BigDecimal stockQuantity,
        BigDecimal lowStockThreshold,
        StockStatus stockStatus,
        BigDecimal onOrderQuantity,
        LatestMovement latestMovement) {

    public record LatestMovement(MovementType type, BigDecimal quantityChange, Instant at, String reference) {
    }

    public enum StockStatus {
        /** Stock below zero: more was sold than recorded as received. */
        OVERSOLD,
        OUT_OF_STOCK,
        /** Above zero but at or below the low-stock threshold. */
        LOW_STOCK,
        IN_STOCK;

        public static StockStatus of(BigDecimal stock, BigDecimal threshold) {
            if (stock.signum() < 0) {
                return OVERSOLD;
            }
            if (stock.signum() == 0) {
                return OUT_OF_STOCK;
            }
            return stock.compareTo(threshold) <= 0 ? LOW_STOCK : IN_STOCK;
        }
    }
}
