package com.pos.inventory.entity;

/** Why stock was changed by hand. Mirrors the chk_inventory_tx_reason_code constraint. */
public enum AdjustmentReason {
    /** Goods damaged in store or in transit (stock decrease). */
    DAMAGED(Direction.DECREASE, false),
    /** Past its date (stock decrease). */
    EXPIRED(Direction.DECREASE, false),
    /** Missing or stolen (stock decrease). */
    LOST(Direction.DECREASE, false),
    /** A delivery arrived and is added to stock (stock increase). */
    RECEIVED(Direction.INCREASE, false),
    /** Stock turned up that the system did not know about (stock increase). */
    FOUND(Direction.INCREASE, false),
    /** The physical count differs from the system; either direction, explanation required. */
    COUNT_CORRECTION(Direction.EITHER, true),
    /** Anything else; either direction, explanation required. */
    OTHER(Direction.EITHER, true);

    public enum Direction { INCREASE, DECREASE, EITHER }

    private final Direction direction;
    private final boolean noteRequired;

    AdjustmentReason(Direction direction, boolean noteRequired) {
        this.direction = direction;
        this.noteRequired = noteRequired;
    }

    public Direction direction() {
        return direction;
    }

    public boolean noteRequired() {
        return noteRequired;
    }
}
