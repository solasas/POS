package com.pos.inventory.web;

import static com.pos.support.CheckoutClient.body;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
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
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pos.auth.entity.Role;
import com.pos.auth.repository.UserRepository;
import com.pos.catalog.entity.Product;
import com.pos.catalog.entity.UnitOfMeasure;
import com.pos.catalog.repository.CategoryRepository;
import com.pos.catalog.repository.ProductRepository;
import com.pos.support.ApiAuth;
import com.pos.support.CatalogFixtures;
import com.pos.support.CheckoutClient;
import com.pos.support.TestAccounts;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class InventoryApiIntegrationTest {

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
    private JdbcTemplate jdbc;

    private CatalogFixtures catalog;
    private CheckoutClient checkout;
    private String managerAuth;
    private String cashierAuth;
    private TestAccounts.Account managerAccount;

    @BeforeEach
    void setUp() throws Exception {
        catalog = new CatalogFixtures(categoryRepository, productRepository);
        TestAccounts accounts = new TestAccounts(userRepository, passwordEncoder);
        managerAccount = accounts.create(Role.MANAGER);
        managerAuth = ApiAuth.bearer(mockMvc, objectMapper, managerAccount);
        cashierAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.CASHIER));
        checkout = new CheckoutClient(mockMvc, objectMapper);
    }

    @AfterEach
    void switchOff() {
        jdbc.update("update app_settings set value = 'false' where key = 'allow_negative_stock'");
    }

    private ResultActions adjust(String auth, String json) throws Exception {
        return mockMvc.perform(post("/api/inventory/adjustments").header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String adj(Product p, String reason, String change, String note) {
        return "{\"productId\":\"%s\",\"reasonCode\":\"%s\",\"quantityChange\":%s,%s\"confirmed\":true}"
                .formatted(p.getId(), reason, change, note == null ? "" : "\"note\":\"" + note + "\",");
    }

    private JsonNode summary() throws Exception {
        return json(mockMvc.perform(get("/api/inventory/summary").header("Authorization", managerAuth))
                .andExpect(status().isOk()).andReturn());
    }

    private JsonNode json(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    // ---- reason-coded adjustments ----------------------------------------------------------------

    @Test
    void adjustmentsRecordReasonCodeStockBeforeAndAfterAndTheActor() throws Exception {
        Product p = catalog.product("10.00", "10");

        MvcResult result = adjust(managerAuth, adj(p, "DAMAGED", "-3", "Dropped pallet"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movementType", equalTo("ADJUSTMENT")))
                .andExpect(jsonPath("$.reasonCode", equalTo("DAMAGED")))
                .andExpect(jsonPath("$.reason", equalTo("Dropped pallet")))
                .andExpect(jsonPath("$.quantityChange", equalTo(-3)))
                .andExpect(jsonPath("$.stockBefore", equalTo(10.0)))
                .andExpect(jsonPath("$.stockAfter", equalTo(7.0)))
                .andExpect(jsonPath("$.actor.id", equalTo(managerAccount.user().getId().toString())))
                .andExpect(jsonPath("$.reference").value(org.hamcrest.Matchers.startsWith("MV-")))
                .andReturn();

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("7");
        UUID id = UUID.fromString(json(result).get("id").asText());
        assertThatThrownBy(() -> jdbc.update("update inventory_transactions set quantity_change = -99 where id = ?", id))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("delete from inventory_transactions where id = ?", id))
                .hasMessageContaining("append-only");
    }

    @Test
    void reasonCodesFixTheDirectionOfTheChange() throws Exception {
        Product p = catalog.product("10.00", "10");

        for (String decrease : new String[] {"DAMAGED", "EXPIRED", "LOST"}) {
            adjust(managerAuth, adj(p, decrease, "2", null))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code", equalTo("INVALID_DIRECTION")));
            adjust(managerAuth, adj(p, decrease, "-1", null)).andExpect(status().isCreated());
        }
        adjust(managerAuth, adj(p, "FOUND", "-2", null))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code", equalTo("INVALID_DIRECTION")));
        adjust(managerAuth, adj(p, "FOUND", "4", null)).andExpect(status().isCreated());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("11");   // 10 - 3 + 4
    }

    @Test
    void otherNeedsAnExplanationCountCorrectionDoesNotAndZeroChangesAreRefused() throws Exception {
        Product p = catalog.product("10.00", "10");

        adjust(managerAuth, adj(p, "OTHER", "1", null)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("NOTE_REQUIRED")));
        adjust(managerAuth, adj(p, "COUNT_CORRECTION", "1", "  ")).andExpect(status().isCreated());   // note is optional
        adjust(managerAuth, adj(p, "OTHER", "0", "nothing")).andExpect(status().isBadRequest());
        adjust(managerAuth, adj(p, "OTHER", "2", "Transferred in from another store")).andExpect(status().isCreated());
        adjust(managerAuth, adj(p, "COUNT_CORRECTION", "-1", "Recount aisle 4")).andExpect(status().isCreated());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("12");   // 10 + 1 + 2 - 1
    }

    @Test
    void anAdjustmentMustBeExplicitlyConfirmed() throws Exception {
        Product p = catalog.product("10.00", "10");
        String unconfirmed = "{\"productId\":\"%s\",\"reasonCode\":\"FOUND\",\"quantityChange\":5,\"confirmed\":false}".formatted(p.getId());
        String missing = "{\"productId\":\"%s\",\"reasonCode\":\"FOUND\",\"quantityChange\":5}".formatted(p.getId());

        adjust(managerAuth, unconfirmed).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("CONFIRMATION_REQUIRED")));
        adjust(managerAuth, missing).andExpect(status().isBadRequest());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?", Long.class, p.getId())).isZero();
    }

    @Test
    void aPhysicalCountIsConvertedToTheCorrectDeltaOnTheServer() throws Exception {
        Product p = catalog.product("10.00", "10");
        String count = "{\"productId\":\"%s\",\"reasonCode\":\"COUNT_CORRECTION\",\"countedQuantity\":7,\"note\":\"Shelf count\",\"confirmed\":true}"
                .formatted(p.getId());

        adjust(managerAuth, count)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.quantityChange", equalTo(-3.0)))
                .andExpect(jsonPath("$.stockBefore", equalTo(10.0)))
                .andExpect(jsonPath("$.stockAfter", equalTo(7.0)));
        adjust(managerAuth, count)   // counted == on hand now
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code", equalTo("NO_CHANGE")));
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("7");
    }

    @Test
    void quantityInputsAreValidated() throws Exception {
        Product piece = catalog.product("10.00", "10");
        Product kg = catalog.product("10.00", "10", UnitOfMeasure.KG, true);
        String both = "{\"productId\":\"%s\",\"reasonCode\":\"COUNT_CORRECTION\",\"quantityChange\":1,\"countedQuantity\":5,\"note\":\"x\",\"confirmed\":true}".formatted(piece.getId());
        String neither = "{\"productId\":\"%s\",\"reasonCode\":\"FOUND\",\"confirmed\":true}".formatted(piece.getId());
        String countWrongReason = "{\"productId\":\"%s\",\"reasonCode\":\"LOST\",\"countedQuantity\":5,\"confirmed\":true}".formatted(piece.getId());
        String negativeCount = "{\"productId\":\"%s\",\"reasonCode\":\"COUNT_CORRECTION\",\"countedQuantity\":-1,\"note\":\"x\",\"confirmed\":true}".formatted(piece.getId());
        String fractionalCount = "{\"productId\":\"%s\",\"reasonCode\":\"COUNT_CORRECTION\",\"countedQuantity\":7.5,\"note\":\"x\",\"confirmed\":true}".formatted(piece.getId());

        adjust(managerAuth, both).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code", equalTo("QUANTITY_REQUIRED")));
        adjust(managerAuth, neither).andExpect(status().isBadRequest());
        adjust(managerAuth, countWrongReason).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("COUNT_ONLY_FOR_CORRECTION")));
        adjust(managerAuth, negativeCount).andExpect(status().isBadRequest());
        adjust(managerAuth, fractionalCount).andExpect(status().isBadRequest());
        adjust(managerAuth, adj(piece, "FOUND", "1.5", null)).andExpect(status().isBadRequest());
        adjust(managerAuth, adj(kg, "FOUND", "1.5", null)).andExpect(status().isCreated());   // weighed goods allow decimals
        adjust(managerAuth, adj(Product.builder().id(UUID.randomUUID()).build(), "FOUND", "1", null))
                .andExpect(status().isNotFound());
    }

    @Test
    void stockCanNeverBecomeNegative() throws Exception {
        Product p = catalog.product("10.00", "5");

        adjust(managerAuth, adj(p, "LOST", "-20", "Stolen")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("INSUFFICIENT_STOCK")));
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("5");
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?", Long.class, p.getId())).isZero();

        // even with the store selling beyond stock, an adjustment cannot take stock below zero
        mockMvc.perform(put("/api/settings").header("Authorization", managerAuth).contentType(MediaType.APPLICATION_JSON)
                .content("{\"allowNegativeStock\": true}")).andExpect(status().isOk());
        adjust(managerAuth, adj(p, "LOST", "-20", "Stolen")).andExpect(status().isConflict());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("5");

        // and the database refuses it too
        assertThatThrownBy(() -> jdbc.update("update products set stock_quantity = -1 where id = ?", p.getId()))
                .hasMessageContaining("chk_products_stock_quantity_non_negative");
    }

    @Test
    void receivedGoodsIncreaseStock() throws Exception {
        Product p = catalog.product("10.00", "2");
        adjust(managerAuth, adj(p, "RECEIVED", "10", "Delivery from wholesaler")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.reasonCode", equalTo("RECEIVED")))
                .andExpect(jsonPath("$.stockAfter", equalTo(12.0)));
        adjust(managerAuth, adj(p, "RECEIVED", "-1", null)).andExpect(status().isBadRequest());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("12");
    }

    @Test
    void theProductApiCannotEditStockDirectly() throws Exception {
        Product p = catalog.product("10.00", "10");
        String body = """
                {"name": "Renamed", "categoryId": "%s", "unit": "PIECE", "price": 12.50,
                 "costPrice": 5.00, "lowStockThreshold": 3, "stockQuantity": 9999}
                """.formatted(p.getCategory().getId());

        mockMvc.perform(put("/api/products/{id}", p.getId()).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
    }

    // ---- authorization ------------------------------------------------------------------------------

    @Test
    void cashiersAndAnonymousUsersCannotAdjustOrReadInventoryHistory() throws Exception {
        Product p = catalog.product("10.00", "10");
        adjust(cashierAuth, adj(p, "FOUND", "100", "Nice try")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/inventory/adjustments").contentType(MediaType.APPLICATION_JSON)
                .content(adj(p, "FOUND", "100", "anon"))).andExpect(status().isUnauthorized());
        for (String url : new String[] {"/api/inventory", "/api/inventory/summary", "/api/inventory/movements"}) {
            mockMvc.perform(get(url).header("Authorization", cashierAuth)).andExpect(status().isForbidden());
            mockMvc.perform(get(url)).andExpect(status().isUnauthorized());
        }
        mockMvc.perform(get("/api/inventory/movements/{id}", UUID.randomUUID()).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
    }

    // ---- movement history ------------------------------------------------------------------------------

    @Test
    void salesAndAdjustmentsAppearInOneHistoryWithTheirRelatedDocuments() throws Exception {
        Product p = catalog.product("10.00", "0");
        adjust(managerAuth, adj(p, "RECEIVED", "10", "Delivery")).andExpect(status().isCreated());
        MvcResult sale = checkout.checkout(cashierAuth, body("CARD", null, null, p.getId(), 2))
                .andExpect(status().isCreated()).andReturn();
        String saleNumber = checkout.json(sale).get("saleNumber").asText();
        adjust(managerAuth, adj(p, "DAMAGED", "-1", "Leaking")).andExpect(status().isCreated());

        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth)
                        .param("productId", p.getId().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements", equalTo(3)))
                // newest first: damage, sale, delivery
                .andExpect(jsonPath("$.content[0].movementType", equalTo("ADJUSTMENT")))
                .andExpect(jsonPath("$.content[1].movementType", equalTo("SALE")))
                .andExpect(jsonPath("$.content[1].related.type", equalTo("SALE")))
                .andExpect(jsonPath("$.content[1].related.number", equalTo(saleNumber)))
                .andExpect(jsonPath("$.content[1].quantityChange", equalTo(-2.0)))
                .andExpect(jsonPath("$.content[2].reasonCode", equalTo("RECEIVED")))
                .andExpect(jsonPath("$.content[2].actor.name", notNullValue()))
                .andExpect(jsonPath("$.content[0].stockBefore", equalTo(8.0)))
                .andExpect(jsonPath("$.content[0].stockAfter", equalTo(7.0)));
    }

    @Test
    void historyCanBeFilteredByProductTypeDateRelatedDocumentAndReference() throws Exception {
        Product a = catalog.product("10.00", "5");
        Product b = catalog.product("10.00", "0");
        MvcResult adjusted = adjust(managerAuth, adj(b, "FOUND", "4", "Back room")).andExpect(status().isCreated()).andReturn();
        String movementRef = json(adjusted).get("reference").asText();
        MvcResult sale = checkout.checkout(cashierAuth, body("CARD", null, null, a.getId(), 1)).andExpect(status().isCreated()).andReturn();
        String saleId = checkout.json(sale).get("id").asText();
        String saleNumber = checkout.json(sale).get("saleNumber").asText();

        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth)
                        .param("productId", a.getId().toString()).param("type", "SALE"))
                .andExpect(jsonPath("$.totalElements", equalTo(1)));
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth).param("relatedId", saleId))
                .andExpect(jsonPath("$.totalElements", equalTo(1)));
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth).param("reference", saleNumber.toLowerCase()))
                .andExpect(jsonPath("$.totalElements", equalTo(1)));
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth).param("reference", movementRef))
                .andExpect(jsonPath("$.totalElements", equalTo(1)))
                .andExpect(jsonPath("$.content[0].product.id", equalTo(b.getId().toString())));
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth).param("reference", "NOPE-1"))
                .andExpect(jsonPath("$.totalElements", equalTo(0)));
        // date range
        Instant now = Instant.now();
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth)
                        .param("productId", b.getId().toString())
                        .param("from", now.minus(1, ChronoUnit.HOURS).toString()).param("to", now.plus(1, ChronoUnit.HOURS).toString()))
                .andExpect(jsonPath("$.totalElements", equalTo(1)));
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth)
                        .param("productId", b.getId().toString()).param("from", now.plus(1, ChronoUnit.HOURS).toString()))
                .andExpect(jsonPath("$.totalElements", equalTo(0)));
        // pagination
        adjust(managerAuth, adj(b, "FOUND", "1", "Shelf")).andExpect(status().isCreated());
        mockMvc.perform(get("/api/inventory/movements").header("Authorization", managerAuth)
                        .param("productId", b.getId().toString()).param("size", "1").param("page", "1"))
                .andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.totalPages", equalTo(2)));
    }

    @Test
    void aSingleMovementCanBeInspectedAndUnknownOnesAre404() throws Exception {
        Product p = catalog.product("10.00", "10");
        MvcResult adjusted = adjust(managerAuth, adj(p, "EXPIRED", "-2", "Past date")).andExpect(status().isCreated()).andReturn();
        String id = json(adjusted).get("id").asText();

        mockMvc.perform(get("/api/inventory/movements/{id}", id).header("Authorization", managerAuth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reasonCode", equalTo("EXPIRED")))
                .andExpect(jsonPath("$.related.type", equalTo("ADJUSTMENT")))
                .andExpect(jsonPath("$.product.name", equalTo(p.getName())));
        mockMvc.perform(get("/api/inventory/movements/{id}", UUID.randomUUID()).header("Authorization", managerAuth))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", equalTo("MOVEMENT_NOT_FOUND")));
    }

    @Test
    void everyLedgerRowBalances() throws Exception {
        Product p = catalog.product("10.00", "0");
        adjust(managerAuth, adj(p, "RECEIVED", "10", "Delivery")).andExpect(status().isCreated());
        checkout.checkout(cashierAuth, body("CARD", null, null, p.getId(), 3)).andExpect(status().isCreated());
        adjust(managerAuth, adj(p, "LOST", "-2", "Missing")).andExpect(status().isCreated());

        assertThat(jdbc.queryForObject("""
                select count(*) from inventory_transactions
                where product_id = ? and stock_after <> stock_before + quantity_change""", Long.class, p.getId())).isZero();
        assertThat(jdbc.queryForObject("select sum(quantity_change) from inventory_transactions where product_id = ?",
                BigDecimal.class, p.getId())).isEqualByComparingTo(catalog.reload(p).getStockQuantity());
    }

    // ---- stock overview ------------------------------------------------------------------------------------

    @Test
    void theOverviewShowsStatusAndLatestMovement() throws Exception {
        Product p = catalog.product("10.00", "4");
        p.setLowStockThreshold(new BigDecimal("5"));
        productRepository.saveAndFlush(p);

        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth).param("search", p.getName()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].stockQuantity", equalTo(4.0)))
                .andExpect(jsonPath("$.content[0].stockStatus", equalTo("LOW_STOCK")))
                .andExpect(jsonPath("$.content[0].latestMovement").value(org.hamcrest.Matchers.nullValue()));

        adjust(managerAuth, adj(p, "RECEIVED", "6", "Delivery")).andExpect(status().isCreated());
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth).param("search", p.getName()))
                .andExpect(jsonPath("$.content[0].stockQuantity", equalTo(10.0)))
                .andExpect(jsonPath("$.content[0].stockStatus", equalTo("IN_STOCK")))
                .andExpect(jsonPath("$.content[0].latestMovement.type", equalTo("ADJUSTMENT")))
                .andExpect(jsonPath("$.content[0].latestMovement.quantityChange", equalTo(6.0)))
                .andExpect(jsonPath("$.content[0].latestMovement.reference").value(org.hamcrest.Matchers.startsWith("MV-")));
    }

    @Test
    void theOverviewFiltersByStatusSearchCategoryAndPaginates() throws Exception {
        Product out = catalog.product("10.00", "0");
        Product plenty = catalog.product("10.00", "50");
        Product inactive = catalog.product("10.00", "9", UnitOfMeasure.PIECE, false);
        String categoryId = out.getCategory().getId().toString();

        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth)
                        .param("categoryId", categoryId).param("status", "OUT_OF_STOCK"))
                .andExpect(jsonPath("$.totalElements", equalTo(1)))
                .andExpect(jsonPath("$.content[0].productId", equalTo(out.getId().toString())));
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth)
                        .param("categoryId", categoryId).param("status", "IN_STOCK").param("active", "true"))
                .andExpect(jsonPath("$.totalElements", equalTo(1)))
                .andExpect(jsonPath("$.content[0].productId", equalTo(plenty.getId().toString())));
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth)
                        .param("categoryId", categoryId).param("active", "false"))
                .andExpect(jsonPath("$.content[0].productId", equalTo(inactive.getId().toString())));
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth)
                        .param("categoryId", categoryId).param("sortBy", "stock").param("direction", "desc").param("size", "2"))
                .andExpect(jsonPath("$.content", hasSize(2)))
                .andExpect(jsonPath("$.content[0].productId", equalTo(plenty.getId().toString())))
                .andExpect(jsonPath("$.totalPages", equalTo(2)));
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth).param("status", "OVERSOLD"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/inventory").header("Authorization", managerAuth).param("sortBy", "password"))
                .andExpect(status().isBadRequest());
    }

    // ---- summary ---------------------------------------------------------------------------------------------

    @Test
    void theSummaryCountsRealStock() throws Exception {
        JsonNode before = summary();

        catalog.product("10.00", "0");
        Product low = catalog.product("10.00", "3");
        low.setLowStockThreshold(new BigDecimal("5"));
        productRepository.saveAndFlush(low);
        catalog.product("10.00", "20");
        catalog.product("10.00", "99", UnitOfMeasure.PIECE, false);                      // inactive: ignored
        catalog.product("10.00", "7.5", UnitOfMeasure.KG, true);

        JsonNode after = summary();
        assertThat(after.get("activeProducts").asLong() - before.get("activeProducts").asLong()).isEqualTo(4);
        assertThat(after.get("outOfStockProducts").asLong() - before.get("outOfStockProducts").asLong()).isEqualTo(1);
        assertThat(after.get("lowStockProducts").asLong() - before.get("lowStockProducts").asLong()).isEqualTo(1);
        assertThat(after.has("oversoldProducts")).isFalse();

        // units on hand: stock of ACTIVE products only, per unit (3 + 20 pieces, 7.5 kg)
        assertThat(units(after, "PIECE").subtract(units(before, "PIECE"))).isEqualByComparingTo("23");
        assertThat(units(after, "KG").subtract(units(before, "KG"))).isEqualByComparingTo("7.5");
    }

    @Test
    void theSummaryListsRecentMovements() throws Exception {
        Product p = catalog.product("10.00", "0");
        adjust(managerAuth, adj(p, "RECEIVED", "4", "Delivery")).andExpect(status().isCreated());

        JsonNode summary = summary();
        assertThat(summary.get("recentMovements").get(0).get("reasonCode").asText()).isEqualTo("RECEIVED");
        assertThat(summary.get("recentMovements").size()).isLessThanOrEqualTo(8);
    }

    private static BigDecimal units(JsonNode summary, String unit) {
        for (JsonNode u : summary.get("unitsOnHand")) {
            if (u.get("unit").asText().equals(unit)) {
                return u.get("quantity").decimalValue();
            }
        }
        return BigDecimal.ZERO;
    }
}
