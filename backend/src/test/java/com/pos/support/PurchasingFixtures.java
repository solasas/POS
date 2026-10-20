package com.pos.support;

import java.math.BigDecimal;
import java.util.UUID;

import com.pos.catalog.entity.Product;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.repository.SupplierRepository;

/** Builders for suppliers and purchase-order request bodies. */
public class PurchasingFixtures {

    private final SupplierRepository supplierRepository;

    public PurchasingFixtures(SupplierRepository supplierRepository) {
        this.supplierRepository = supplierRepository;
    }

    public Supplier supplier() {
        return supplier(true);
    }

    public Supplier supplier(boolean active) {
        String token = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        return supplierRepository.saveAndFlush(Supplier.builder()
                .code("S-" + token)
                .name("Supplier " + token)
                .contactPerson("Contact " + token)
                .phone("9876543210")
                .email("s-" + token.toLowerCase() + "@example.test")
                .address("1 Warehouse Road")
                .active(active)
                .build());
    }

    public Supplier reloadSupplier(Supplier supplier) {
        return supplierRepository.findById(supplier.getId()).orElseThrow();
    }

    /** One order line: {@code quantity} of {@code product} at {@code unitCost}. */
    public static String line(Product product, String quantity, String unitCost) {
        return "{\"productId\":\"%s\",\"quantity\":%s,\"unitCost\":%s}".formatted(product.getId(), quantity, unitCost);
    }

    public static String line(Product product, String quantity, String unitCost, String discount, String taxPercent) {
        return ("{\"productId\":\"%s\",\"quantity\":%s,\"unitCost\":%s,\"discountAmount\":%s,"
                + "\"taxRatePercent\":%s}").formatted(product.getId(), quantity, unitCost, discount, taxPercent);
    }

    public static String order(Supplier supplier, String... lines) {
        return "{\"supplierId\":\"%s\",\"items\":[%s]}".formatted(supplier.getId(), String.join(",", lines));
    }

    public static String orderWith(Supplier supplier, String expectedDate, String notes, String... lines) {
        return ("{\"supplierId\":\"%s\",\"expectedDeliveryDate\":\"%s\",\"notes\":\"%s\",\"items\":[%s]}")
                .formatted(supplier.getId(), expectedDate, notes, String.join(",", lines));
    }

    public static BigDecimal bd(String value) {
        return new BigDecimal(value);
    }
}
