package com.pos.purchasing.entity;

/**
 * DRAFT -> APPROVED -> PARTIALLY_RECEIVED -> RECEIVED, with CANCELLED reachable only from DRAFT or
 * APPROVED (and never once a goods receipt exists).
 */
public enum PurchaseOrderStatus {
    DRAFT,
    APPROVED,
    PARTIALLY_RECEIVED,
    RECEIVED,
    CANCELLED;

    /** Goods may be received against an order in these states. */
    public boolean canReceive() {
        return this == APPROVED || this == PARTIALLY_RECEIVED;
    }
}
