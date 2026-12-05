package com.pos.inventory.dto;

import java.math.BigDecimal;
import java.util.List;

import com.pos.catalog.entity.UnitOfMeasure;

/**
 * Inventory health, computed from the database.
 * <p>Aggregation rules: only ACTIVE products are counted. {@code outOfStockProducts} counts stock at
 * zero; {@code lowStockProducts} counts stock above zero and at or below the threshold, so the two never
 * overlap. {@code unitsOnHand} is grouped by unit of measure, because kilograms, litres and pieces cannot
 * be meaningfully summed together.</p>
 */
public record InventorySummaryResponse(
        long activeProducts,
        long outOfStockProducts,
        long lowStockProducts,
        List<UnitTotal> unitsOnHand,
        List<InventoryMovementResponse> recentMovements) {

    public record UnitTotal(UnitOfMeasure unit, BigDecimal quantity, long productCount) {
    }
}
