package com.pos.purchasing.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Status, totals and approval details are never accepted from the client. */
public record PurchaseOrderRequest(
        @NotNull UUID supplierId,
        LocalDate expectedDeliveryDate,
        @Size(max = 1000) String notes,
        @NotEmpty @Size(max = 200) List<@NotNull @Valid PurchaseOrderItemRequest> items) {
}
