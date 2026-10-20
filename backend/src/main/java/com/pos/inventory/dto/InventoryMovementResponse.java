package com.pos.inventory.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import com.pos.inventory.entity.AdjustmentReason;
import com.pos.inventory.entity.MovementType;

/** One ledger entry, with the sale / receipt / order it belongs to and who made it. */
public record InventoryMovementResponse(
        UUID id,
        Long movementNo,
        String reference,
        Instant createdAt,
        ProductRef product,
        MovementType movementType,
        BigDecimal quantityChange,
        BigDecimal stockBefore,
        BigDecimal stockAfter,
        AdjustmentReason reasonCode,
        String reason,
        Related related,
        String purchaseOrderNumber,
        ActorRef actor) {

    public record ProductRef(UUID id, String name, String sku, String unit) {
    }

    /** {@code type} is SALE, GOODS_RECEIPT or ADJUSTMENT (an adjustment relates to itself). */
    public record Related(String type, UUID id, String number) {
    }

    public record ActorRef(UUID id, String name) {
    }

    public static String referenceFor(Long movementNo) {
        return movementNo == null ? null : String.format("MV-%06d", movementNo);
    }
}
