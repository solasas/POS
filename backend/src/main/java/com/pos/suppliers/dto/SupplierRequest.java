package com.pos.suppliers.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record SupplierRequest(
        @NotBlank @Size(max = 20)
        @Pattern(regexp = "^[A-Za-z0-9_-]{2,20}$", message = "2-20 letters, digits, '-' or '_'")
        String code,
        @NotBlank @Size(max = 200) String name,
        @NotBlank @Size(max = 120) String contactPerson,
        @NotBlank
        @Pattern(regexp = "^\\+?[0-9][0-9 ()-]{5,23}$", message = "enter a valid phone number (6-24 digits, spaces, - or brackets)")
        String phone,
        @NotBlank @Email @Size(max = 254) String email,
        @NotBlank @Size(max = 500) String address,
        @Size(max = 40) @Pattern(regexp = "^[A-Za-z0-9 -]*$", message = "letters, digits, spaces and '-' only")
        String taxNumber,
        @Size(max = 1000) String notes) {
}
