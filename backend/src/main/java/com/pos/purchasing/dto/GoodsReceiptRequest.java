package com.pos.purchasing.dto;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record GoodsReceiptRequest(
        @Size(max = 60) String deliveryNoteNumber,
        @Size(max = 1000) String notes,
        @NotEmpty @Size(max = 200) List<@NotNull @Valid GoodsReceiptLineRequest> lines) {
}
