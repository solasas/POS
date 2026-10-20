package com.pos.suppliers.dto;

import java.time.Instant;
import java.util.UUID;

import com.pos.suppliers.entity.Supplier;

public record SupplierResponse(
        UUID id,
        String code,
        String name,
        String contactPerson,
        String phone,
        String email,
        String address,
        String taxNumber,
        String notes,
        boolean active,
        Instant createdAt,
        Instant updatedAt) {

    public static SupplierResponse from(Supplier supplier) {
        return new SupplierResponse(
                supplier.getId(),
                supplier.getCode(),
                supplier.getName(),
                supplier.getContactPerson(),
                supplier.getPhone(),
                supplier.getEmail(),
                supplier.getAddress(),
                supplier.getTaxNumber(),
                supplier.getNotes(),
                supplier.isActive(),
                supplier.getCreatedAt(),
                supplier.getUpdatedAt());
    }
}
