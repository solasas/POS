package com.pos.inventory.exception;

import org.springframework.http.HttpStatus;

public class InventoryException extends RuntimeException {

    private final HttpStatus status;
    private final String code;
    private final String field;

    public InventoryException(HttpStatus status, String code, String message, String field) {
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

    public static InventoryException productNotFound(Object id) {
        return new InventoryException(HttpStatus.NOT_FOUND, "PRODUCT_NOT_FOUND", "Product not found: " + id, "productId");
    }

    public static InventoryException movementNotFound(Object id) {
        return new InventoryException(HttpStatus.NOT_FOUND, "MOVEMENT_NOT_FOUND", "Inventory movement not found: " + id, null);
    }

    public static InventoryException wouldGoNegative(String name, String available, String change) {
        return new InventoryException(HttpStatus.CONFLICT, "INSUFFICIENT_STOCK",
                "Stock for '" + name + "' would go negative: on hand " + available + ", change " + change,
                "quantityChange");
    }

    public static InventoryException invalidQuantity(String message) {
        return new InventoryException(HttpStatus.BAD_REQUEST, "INVALID_QUANTITY", message, "quantityChange");
    }

    public static InventoryException confirmationRequired() {
        return new InventoryException(HttpStatus.BAD_REQUEST, "CONFIRMATION_REQUIRED",
                "The adjustment must be explicitly confirmed", "confirmed");
    }

    public static InventoryException noteRequired(String reasonCode) {
        return new InventoryException(HttpStatus.BAD_REQUEST, "NOTE_REQUIRED",
                "An explanatory note is required for " + reasonCode, "note");
    }

    public static InventoryException invalidDirection(String reasonCode, String expected) {
        return new InventoryException(HttpStatus.BAD_REQUEST, "INVALID_DIRECTION",
                reasonCode + " must " + expected + " stock", "quantityChange");
    }

    public static InventoryException countRequiresCorrection() {
        return new InventoryException(HttpStatus.BAD_REQUEST, "COUNT_ONLY_FOR_CORRECTION",
                "A counted quantity can only be used with COUNT_CORRECTION", "countedQuantity");
    }

    public static InventoryException exactlyOneQuantity() {
        return new InventoryException(HttpStatus.BAD_REQUEST, "QUANTITY_REQUIRED",
                "Provide either quantityChange or countedQuantity (not both)", "quantityChange");
    }

    public static InventoryException noChange() {
        return new InventoryException(HttpStatus.BAD_REQUEST, "NO_CHANGE",
                "The counted quantity equals the stock on hand; there is nothing to adjust", "countedQuantity");
    }
}
