package com.pos.purchasing.web;

import static com.pos.support.PurchasingFixtures.line;
import static com.pos.support.PurchasingFixtures.order;
import static com.pos.support.PurchasingFixtures.orderWith;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.List;
import java.util.ArrayList;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pos.auth.entity.Role;
import com.pos.auth.repository.UserRepository;
import com.pos.catalog.entity.Product;
import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.catalog.repository.CategoryRepository;
import com.pos.catalog.repository.ProductRepository;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.repository.SupplierRepository;
import com.pos.support.ApiAuth;
import com.pos.support.CatalogFixtures;
import com.pos.support.PurchasingFixtures;
import com.pos.support.TestAccounts;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class PurchaseOrderIntegrationTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private PasswordEncoder passwordEncoder;
    @Autowired
    private CategoryRepository categoryRepository;
    @Autowired
    private ProductRepository productRepository;
    @Autowired
    private SupplierRepository supplierRepository;
    @Autowired
    private JdbcTemplate jdbc;

    private CatalogFixtures catalog;
    private PurchasingFixtures purchasing;
    private String managerAuth;
    private String cashierAuth;
    private String adminAuth;
    private TestAccounts.Account manager;

    @BeforeEach
    void setUp() throws Exception {
        catalog = new CatalogFixtures(categoryRepository, productRepository);
        purchasing = new PurchasingFixtures(supplierRepository);
        TestAccounts accounts = new TestAccounts(userRepository, passwordEncoder);
        manager = accounts.create(Role.MANAGER);
        managerAuth = ApiAuth.bearer(mockMvc, objectMapper, manager);
        cashierAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.CASHIER));
        adminAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.ADMIN));
    }

    private String json(MvcResult r, String field) throws Exception {
        return objectMapper.readTree(r.getResponse().getContentAsString()).get(field).asText();
    }

    private MvcResult createOrder(String body) throws Exception {
        return mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn();
    }

    private String approved(Supplier supplier, Product... products) throws Exception {
        String[] lines = new String[products.length];
        for (int i = 0; i < products.length; i++) {
            lines[i] = line(products[i], "10", "5.00");
        }
        String id = json(createOrder(order(supplier, lines)), "id");
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", managerAuth))
                .andExpect(status().isOk());
        return id;
    }

    // ---- creating drafts ---------------------------------------------------------------

    @Test
    void createsADraftWithSeveralProductsAndServerCalculatedTotals() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product milk = catalog.product("20.00", "5");
        Product rice = catalog.product("90.00", "0", UnitOfMeasure.KG, true);

        // milk: 3 x 12.50 = 37.50, discount 2.50, 5% tax on 35.00 = 1.75 -> 36.75
        // rice: 2.5 kg x 60.00 = 150.00, no discount/tax -> 150.00
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(orderWith(supplier, LocalDate.now().plusDays(3).toString(), "Weekly top-up",
                                line(milk, "3", "12.50", "2.50", "5"), line(rice, "2.5", "60.00"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status", equalTo("DRAFT")))
                .andExpect(jsonPath("$.poNumber").value(org.hamcrest.Matchers.startsWith("PO")))
                .andExpect(jsonPath("$.supplier.code", equalTo(supplier.getCode())))
                .andExpect(jsonPath("$.items", hasSize(2)))
                .andExpect(jsonPath("$.items[0].lineTotal", equalTo(36.75)))
                .andExpect(jsonPath("$.items[1].lineTotal", equalTo(150.0)))
                .andExpect(jsonPath("$.subtotal", equalTo(187.5)))
                .andExpect(jsonPath("$.discountTotal", equalTo(2.5)))
                .andExpect(jsonPath("$.taxTotal", equalTo(1.75)))
                .andExpect(jsonPath("$.grandTotal", equalTo(186.75)))
                .andExpect(jsonPath("$.notes", equalTo("Weekly top-up")))
                .andExpect(jsonPath("$.createdByName", notNullValue()))
                .andExpect(jsonPath("$.approvedBy", nullValue()))
                .andExpect(jsonPath("$.items[1].outstandingQuantity", equalTo(2.5)));
    }

    @Test
    void aDraftNeverTouchesStock() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "7");

        createOrder(order(supplier, line(p, "50", "10.00")));

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("7");
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?",
                Long.class, p.getId())).isZero();
    }

    @Test
    void theClientCannotChooseTheStatusOrTotals() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String body = """
                {"supplierId":"%s","status":"RECEIVED","grandTotal":0.01,"subtotal":0.01,"approvedBy":"%s",
                 "items":[{"productId":"%s","quantity":2,"unitCost":10.00,"lineTotal":0.01,"receivedQuantity":2}]}
                """.formatted(supplier.getId(), UUID.randomUUID(), p.getId());

        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status", equalTo("DRAFT")))
                .andExpect(jsonPath("$.grandTotal", equalTo(20.0)))
                .andExpect(jsonPath("$.approvedBy", nullValue()))
                .andExpect(jsonPath("$.items[0].receivedQuantity", equalTo(0)));
    }

    @Test
    void invalidQuantitiesAndCostsAreRejected() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product piece = catalog.product("20.00", "0");

        for (String bad : new String[] {line(piece, "0", "5.00"), line(piece, "-3", "5.00"),
                line(piece, "2", "0"), line(piece, "2", "-1.00"), line(piece, "2", "5.001"),
                line(piece, "1.5", "5.00"), line(piece, "2", "5.00", "999.00", "0")}) {
            mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                            .contentType(MediaType.APPLICATION_JSON).content(order(supplier, bad)))
                    .andExpect(status().isBadRequest());
        }
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void duplicateUnknownAndInactiveProductsAreRejected() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        Product inactive = catalog.product("20.00", "0", UnitOfMeasure.PIECE, false);
        Product ghost = Product.builder().id(UUID.randomUUID()).build();

        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(order(supplier, line(p, "1", "5.00"), line(p, "2", "5.00"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("DUPLICATE_LINE")));
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier, line(inactive, "1", "5.00"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("PRODUCT_INACTIVE")));
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier, line(ghost, "1", "5.00"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", equalTo("PRODUCT_NOT_FOUND")));
    }

    @Test
    void inactiveAndUnknownSuppliersCannotBeUsedForNewOrders() throws Exception {
        Supplier inactive = purchasing.supplier(false);
        Product p = catalog.product("20.00", "0");
        Supplier unknown = Supplier.builder().id(UUID.randomUUID()).build();

        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(inactive, line(p, "1", "5.00"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("SUPPLIER_INACTIVE")));
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(unknown, line(p, "1", "5.00"))))
                .andExpect(status().isNotFound());

        // and an existing draft cannot be switched to an inactive supplier
        String id = json(createOrder(order(purchasing.supplier(), line(p, "1", "5.00"))), "id");
        mockMvc.perform(put("/api/purchase-orders/{id}", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(inactive, line(p, "1", "5.00"))))
                .andExpect(status().isConflict());
    }

    @Test
    void theExpectedDeliveryDateCannotBeInThePast() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");

        mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(orderWith(supplier, LocalDate.now().minusDays(2).toString(), "late", line(p, "1", "5.00"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.expectedDeliveryDate").exists());
    }

    // ---- editing drafts ----------------------------------------------------------------

    @Test
    void aDraftCanBeEditedIncludingReusingTheSameProduct() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product a = catalog.product("20.00", "0");
        Product b = catalog.product("30.00", "0");
        String id = json(createOrder(order(supplier, line(a, "2", "5.00"), line(b, "1", "7.00"))), "id");

        mockMvc.perform(put("/api/purchase-orders/{id}", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier, line(a, "10", "4.50"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].orderedQuantity", equalTo(10)))
                .andExpect(jsonPath("$.items[0].unitCost", equalTo(4.5)))
                .andExpect(jsonPath("$.grandTotal", equalTo(45.0)));
    }

    @Test
    void anApprovedOrderCannotBeEditedThroughTheApi() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String id = approved(supplier, p);

        mockMvc.perform(put("/api/purchase-orders/{id}", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier, line(p, "99", "1.00"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("INVALID_ORDER_STATE")));
    }

    // ---- approval ------------------------------------------------------------------------

    @Test
    void approvingRecordsWhoAndWhenAndDoesNotIncreaseStock() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "4");
        String id = json(createOrder(order(supplier, line(p, "25", "5.00"))), "id");

        mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", managerAuth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", equalTo("APPROVED")))
                .andExpect(jsonPath("$.approvedBy", equalTo(manager.user().getId().toString())))
                .andExpect(jsonPath("$.approvedAt", notNullValue()));

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("4");
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?",
                Long.class, p.getId())).isZero();
    }

    @Test
    void invalidTransitionsAreRejected() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String approvedId = approved(supplier, p);
        String draftId = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");
        String cancelledId = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");
        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", cancelledId).header("Authorization", managerAuth)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isOk());

        // approve twice, approve a cancelled order
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", approvedId).header("Authorization", managerAuth))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code", equalTo("INVALID_ORDER_STATE")));
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", cancelledId).header("Authorization", managerAuth))
                .andExpect(status().isConflict());
        // cancel twice, edit a cancelled order
        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", cancelledId).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"again\"}"))
                .andExpect(status().isConflict());
        mockMvc.perform(put("/api/purchase-orders/{id}", cancelledId).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(order(supplier, line(p, "1", "5.00"))))
                .andExpect(status().isConflict());
        assertThat(draftId).isNotBlank();
    }

    @Test
    void approvalFailsIfTheSupplierOrAProductWasDeactivatedInTheMeantime() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String id = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");

        Supplier stored = purchasing.reloadSupplier(supplier);
        stored.setActive(false);
        supplierRepository.saveAndFlush(stored);
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", managerAuth))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code", equalTo("SUPPLIER_INACTIVE")));

        stored.setActive(true);
        supplierRepository.saveAndFlush(stored);
        Product product = catalog.reload(p);
        product.setActive(false);
        productRepository.saveAndFlush(product);
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", managerAuth))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code", equalTo("PRODUCT_INACTIVE")));
    }

    @Test
    void historicalLinesKeepTheirOriginalDescriptionAndCostWhenTheCatalogChanges() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String originalName = p.getName();
        String id = approved(supplier, p);

        Product edited = catalog.reload(p);
        edited.setName("Renamed Later");
        edited.setSku("CHANGED-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase());
        edited.setCostPrice(new BigDecimal("999.00"));
        edited.setPrice(new BigDecimal("1999.00"));
        productRepository.saveAndFlush(edited);
        Supplier renamed = purchasing.reloadSupplier(supplier);
        renamed.setName("Supplier Renamed");
        supplierRepository.saveAndFlush(renamed);

        mockMvc.perform(get("/api/purchase-orders/{id}", id).header("Authorization", managerAuth))
                .andExpect(jsonPath("$.items[0].productName", equalTo(originalName)))
                .andExpect(jsonPath("$.items[0].sku", equalTo(p.getSku())))
                .andExpect(jsonPath("$.items[0].unitCost", equalTo(5.0)))
                .andExpect(jsonPath("$.grandTotal", equalTo(50.0)));
    }

    @Test
    void termsAreFrozenByTheDatabaseOnceApproved() throws Exception {
        Supplier supplier = purchasing.supplier();
        Supplier other = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        Product extra = catalog.product("20.00", "0");
        String id = approved(supplier, p);

        assertThatThrownBy(() -> jdbc.update("update purchase_order_items set ordered_quantity = 999 where purchase_order_id = ?::uuid", id))
                .hasMessageContaining("frozen");
        assertThatThrownBy(() -> jdbc.update("update purchase_order_items set unit_cost = 0.01 where purchase_order_id = ?::uuid", id))
                .hasMessageContaining("frozen");
        assertThatThrownBy(() -> jdbc.update("update purchase_orders set supplier_id = ?::uuid where id = ?::uuid", other.getId().toString(), id))
                .hasMessageContaining("terms cannot change");
        assertThatThrownBy(() -> jdbc.update("update purchase_orders set grand_total = 1 where id = ?::uuid", id))
                .hasMessageContaining("terms cannot change");
        assertThatThrownBy(() -> jdbc.update("delete from purchase_order_items where purchase_order_id = ?::uuid", id))
                .hasMessageContaining("draft");
        assertThatThrownBy(() -> jdbc.update("""
                insert into purchase_order_items (purchase_order_id, line_number, product_id, product_name, product_sku,
                  unit, ordered_quantity, unit_cost, line_total)
                values (?::uuid, 9, ?::uuid, 'x', 'x', 'PIECE', 1, 1, 1)""", id, extra.getId().toString()))
                .hasMessageContaining("draft");
        assertThatThrownBy(() -> jdbc.update("delete from purchase_orders where id = ?::uuid", id))
                .hasMessageContaining("append-only");
        // the DB also refuses to receive more than was ordered
        assertThatThrownBy(() -> jdbc.update("update purchase_order_items set received_quantity = 11 where purchase_order_id = ?::uuid", id))
                .hasMessageContaining("chk_po_items_received_range");
    }

    // ---- cancellation ---------------------------------------------------------------------

    @Test
    void draftsCancelWithoutAReasonButApprovedOrdersNeedOne() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String draftId = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");
        String approvedId = approved(supplier, p);

        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", draftId).header("Authorization", managerAuth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", equalTo("CANCELLED")));

        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", approvedId).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("CANCEL_REASON_REQUIRED")));
        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", approvedId).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"Supplier out of stock\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", equalTo("CANCELLED")))
                .andExpect(jsonPath("$.cancelReason", equalTo("Supplier out of stock")))
                .andExpect(jsonPath("$.cancelledAt", notNullValue()));
    }

    // ---- listing ----------------------------------------------------------------------------

    @Test
    void ordersCanBeFilteredSearchedAndPaginatedAndShownInASuppliersHistory() throws Exception {
        Supplier supplier = purchasing.supplier();
        Supplier otherSupplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String draftId = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");
        String approvedId = approved(supplier, p);
        createOrder(order(otherSupplier, line(p, "1", "5.00")));
        String poNumber = json(createOrder(order(supplier, line(p, "1", "5.00"))), "poNumber");

        mockMvc.perform(get("/api/purchase-orders").header("Authorization", managerAuth)
                        .param("supplierId", supplier.getId().toString()))
                .andExpect(jsonPath("$.totalElements", equalTo(3)));
        mockMvc.perform(get("/api/purchase-orders").header("Authorization", managerAuth)
                        .param("supplierId", supplier.getId().toString()).param("status", "APPROVED"))
                .andExpect(jsonPath("$.totalElements", equalTo(1)))
                .andExpect(jsonPath("$.content[0].id", equalTo(approvedId)))
                .andExpect(jsonPath("$.content[0].outstandingLines", equalTo(1)));
        mockMvc.perform(get("/api/purchase-orders").header("Authorization", managerAuth)
                        .param("search", poNumber.toLowerCase()))
                .andExpect(jsonPath("$.totalElements", equalTo(1)));
        mockMvc.perform(get("/api/purchase-orders").header("Authorization", managerAuth)
                        .param("supplierId", supplier.getId().toString()).param("size", "2").param("page", "1"))
                .andExpect(jsonPath("$.content.length()", equalTo(1)))
                .andExpect(jsonPath("$.totalPages", equalTo(2)));
        mockMvc.perform(get("/api/purchase-orders").header("Authorization", managerAuth)
                        .param("supplierId", supplier.getId().toString())
                        .param("from", LocalDate.now().plusDays(1).toString()))
                .andExpect(jsonPath("$.totalElements", equalTo(0)));

        mockMvc.perform(get("/api/suppliers/{id}/purchase-orders", supplier.getId()).header("Authorization", managerAuth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements", equalTo(3)));
        mockMvc.perform(get("/api/suppliers/{id}/purchase-orders", UUID.randomUUID()).header("Authorization", managerAuth))
                .andExpect(status().isNotFound());
        assertThat(draftId).isNotBlank();
    }

    @Test
    void unknownOrdersAreNotFound() throws Exception {
        mockMvc.perform(get("/api/purchase-orders/{id}", UUID.randomUUID()).header("Authorization", managerAuth))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", equalTo("PURCHASE_ORDER_NOT_FOUND")));
    }

    // ---- authorization ----------------------------------------------------------------------

    @Test
    void cashiersCannotUseAnyPurchaseOrderEndpoint() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String id = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");
        String body = order(supplier, line(p, "1", "5.00"));

        mockMvc.perform(get("/api/purchase-orders").header("Authorization", cashierAuth)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/purchase-orders/{id}", id).header("Authorization", cashierAuth)).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/purchase-orders").header("Authorization", cashierAuth)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mockMvc.perform(put("/api/purchase-orders/{id}", id).header("Authorization", cashierAuth)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", id).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/suppliers/{id}/purchase-orders", supplier.getId()).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/purchase-orders")).andExpect(status().isUnauthorized());

        // the cashier's attempt changed nothing
        mockMvc.perform(get("/api/purchase-orders/{id}", id).header("Authorization", managerAuth))
                .andExpect(jsonPath("$.status", equalTo("DRAFT")));
        mockMvc.perform(get("/api/purchase-orders").header("Authorization", adminAuth)).andExpect(status().isOk());
    }

    @Test
    void concurrentApprovalsApproveExactlyOnce() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        String id = json(createOrder(order(supplier, line(p, "1", "5.00"))), "id");

        int threads = 6;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                Callable<Integer> task = () -> {
                    ready.countDown();
                    go.await();
                    return mockMvc.perform(post("/api/purchase-orders/{id}/approve", id)
                            .header("Authorization", managerAuth)).andReturn().getResponse().getStatus();
                };
                futures.add(pool.submit(task));
            }
            ready.await();
            go.countDown();
            int ok = 0;
            int conflict = 0;
            for (Future<Integer> f : futures) {
                int s = f.get();
                if (s == 200) ok++;
                else if (s == 409) conflict++;
            }
            assertThat(ok).isEqualTo(1);
            assertThat(conflict).isEqualTo(threads - 1);
        } finally {
            pool.shutdownNow();
        }
    }
}
