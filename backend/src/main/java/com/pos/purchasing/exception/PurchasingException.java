package com.pos.purchasing.exception;

import org.springframework.http.HttpStatus;

/**
 * A supplier, purchase-order or goods-receipt failure with an HTTP status, a stable machine-readable
 * code and (optionally) the request field it belongs to. Messages are safe to show to the user.
 */
public class PurchasingException extends RuntimeException {

    private final HttpStatus status;
    private final String code;
    private final String field;

    public PurchasingException(HttpStatus status, String code, String message, String field) {
        super(message);
        this.status = status;
        this.code = code;
        this.field = field;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }

    public String getField() {
        return field;
    }

    // ---- suppliers ------------------------------------------------------------------------

    public static PurchasingException supplierNotFound(Object id) {
        return new PurchasingException(HttpStatus.NOT_FOUND, "SUPPLIER_NOT_FOUND", "Supplier not found: " + id, null);
    }

    public static PurchasingException supplierCodeTaken(String code) {
        return new PurchasingException(HttpStatus.CONFLICT, "SUPPLIER_CODE_TAKEN",
                "Supplier code '" + code + "' is already in use", "code");
    }

    public static PurchasingException supplierInactive(String name) {
        return new PurchasingException(HttpStatus.CONFLICT, "SUPPLIER_INACTIVE",
                "Supplier '" + name + "' is inactive and cannot be used for new purchase orders", "supplierId");
    }

    // ---- purchase orders ---------------------------------------------------------------------

    public static PurchasingException orderNotFound(Object id) {
        return new PurchasingException(HttpStatus.NOT_FOUND, "PURCHASE_ORDER_NOT_FOUND",
                "Purchase order not found: " + id, null);
    }

    public static PurchasingException invalidState(String action, String number, Object status) {
        return new PurchasingException(HttpStatus.CONFLICT, "INVALID_ORDER_STATE",
                "Cannot " + action + " purchase order " + number + " while it is " + status, null);
    }

    public static PurchasingException productNotFound(Object productId) {
        return new PurchasingException(HttpStatus.NOT_FOUND, "PRODUCT_NOT_FOUND",
                "Product not found: " + productId, "items." + productId);
    }

    public static PurchasingException productInactive(String name, Object productId) {
        return new PurchasingException(HttpStatus.CONFLICT, "PRODUCT_INACTIVE",
                "'" + name + "' is inactive and cannot be ordered", "items." + productId);
    }

    public static PurchasingException duplicateLine(Object productId) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "DUPLICATE_LINE",
                "The same product appears more than once; combine it into one line", "items." + productId);
    }

    public static PurchasingException invalidQuantity(String message, Object key) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "INVALID_QUANTITY", message, "items." + key);
    }

    public static PurchasingException invalidAmount(String message, Object key) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "INVALID_AMOUNT", message, "items." + key);
    }

    public static PurchasingException cancelReasonRequired() {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "CANCEL_REASON_REQUIRED",
                "A reason is required to cancel an approved purchase order", "reason");
    }

    public static PurchasingException cannotCancelReceived(String number) {
        return new PurchasingException(HttpStatus.CONFLICT, "ORDER_HAS_RECEIPTS",
                "Purchase order " + number + " already has goods receipts and cannot be cancelled", null);
    }

    // ---- goods receiving ---------------------------------------------------------------------

    public static PurchasingException receiptNotFound(Object id) {
        return new PurchasingException(HttpStatus.NOT_FOUND, "GOODS_RECEIPT_NOT_FOUND",
                "Goods receipt not found: " + id, null);
    }

    public static PurchasingException invalidIdempotencyKey() {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "INVALID_IDEMPOTENCY_KEY",
                "Idempotency-Key header is required (1-64 characters: letters, digits, '-' or '_')", null);
    }

    public static PurchasingException idempotencyKeyReused() {
        return new PurchasingException(HttpStatus.CONFLICT, "IDEMPOTENCY_KEY_REUSED",
                "This Idempotency-Key was already used for a different receipt", null);
    }

    public static PurchasingException unknownLine(Object itemId) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "UNKNOWN_ORDER_LINE",
                "Line " + itemId + " does not belong to this purchase order", "lines." + itemId);
    }

    public static PurchasingException duplicateReceiptLine(Object itemId) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "DUPLICATE_LINE",
                "The same order line appears more than once", "lines." + itemId);
    }

    public static PurchasingException quantityMismatch(String productName, Object itemId, String detail) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "QUANTITY_MISMATCH",
                "'" + productName + "': " + detail, "lines." + itemId);
    }

    public static PurchasingException exceedsOutstanding(String productName, Object itemId, String accepted, String outstanding) {
        return new PurchasingException(HttpStatus.CONFLICT, "EXCEEDS_OUTSTANDING",
                "'" + productName + "': cannot accept " + accepted + "; only " + outstanding + " still outstanding",
                "lines." + itemId);
    }

    public static PurchasingException discrepancyReasonRequired(String productName, Object itemId) {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "DISCREPANCY_REASON_REQUIRED",
                "'" + productName + "': a note is required when goods are rejected", "lines." + itemId);
    }

    public static PurchasingException nothingDelivered() {
        return new PurchasingException(HttpStatus.BAD_REQUEST, "NOTHING_DELIVERED",
                "Enter a delivered quantity for at least one line", "lines");
    }
}
