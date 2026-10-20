package com.pos.inventory.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.purchasing.entity.PurchaseOrderStatus;

/**
 * Inventory health, computed from the database.
 * <p>Aggregation rules: only ACTIVE products are counted. {@code outOfStockProducts} counts stock at or
 * below zero (so it includes oversold products, which are also counted in {@code oversoldProducts});
 * {@code lowStockProducts} counts stock above zero and at or below the threshold, so the two never
 * overlap. {@code unitsOnHand} adds up positive stock only and is grouped by unit of measure, because
 * kilograms, litres and pieces cannot be meaningfully summed together. Ordered-but-not-received
 * quantities are never included.</p>
 */
public record InventorySummaryResponse(
        long activeProducts,
        long outOfStockProducts,
        long oversoldProducts,
        long lowStockProducts,
        List<UnitTotal> unitsOnHand,
        long outstandingOrderCount,
        List<OrderRef> outstandingOrders,
        List<OrderRef> recentlyReceivedOrders,
        List<InventoryMovementResponse> recentMovements) {

    public record UnitTotal(UnitOfMeasure unit, BigDecimal quantity, long productCount) {
    }

    public record OrderRef(
            UUID id,
            String poNumber,
            String supplierName,
            PurchaseOrderStatus status,
            LocalDate expectedDeliveryDate,
            Instant lastReceivedAt,
            int outstandingLines) {
    }
}
