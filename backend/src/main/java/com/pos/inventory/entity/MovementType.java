package com.pos.inventory.entity;

/**
 * Ledger convention: {@code quantityChange} is signed and {@code stockAfter = stockBefore + quantityChange}.
 * <ul>
 *   <li>SALE: always negative, linked to a sale.</li>
 *   <li>PURCHASE_RECEIPT: always positive (accepted goods only), linked to a goods receipt and purchase order.</li>
 *   <li>ADJUSTMENT: manual correction, positive or negative, carrying a reason code. (This value predates
 *       the purchasing module and is kept so existing ledger rows stay valid; it is the "stock adjustment"
 *       movement.)</li>
 * </ul>
 */
public enum MovementType {
    SALE,
    PURCHASE_RECEIPT,
    ADJUSTMENT
}
