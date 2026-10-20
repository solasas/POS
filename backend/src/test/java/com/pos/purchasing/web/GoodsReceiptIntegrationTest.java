package com.pos.purchasing.web;

import static com.pos.support.PurchasingClient.accepted;
import static com.pos.support.PurchasingClient.receiptBody;
import static com.pos.support.PurchasingClient.rline;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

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

import com.fasterxml.jackson.databind.JsonNode;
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
import com.pos.support.PurchasingClient;
import com.pos.support.PurchasingFixtures;
import com.pos.support.TestAccounts;

/** Goods-receiving business rules, status transitions, ledger integration and authorization. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class GoodsReceiptIntegrationTest {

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
    private PurchasingClient manager;
    private String cashierAuth;
    private String managerAuth;
    private TestAccounts.Account managerAccount;

    @BeforeEach
    void setUp() throws Exception {
        catalog = new CatalogFixtures(categoryRepository, productRepository);
        purchasing = new PurchasingFixtures(supplierRepository);
        TestAccounts accounts = new TestAccounts(userRepository, passwordEncoder);
        managerAccount = accounts.create(Role.MANAGER);
        managerAuth = ApiAuth.bearer(mockMvc, objectMapper, managerAccount);
        cashierAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.CASHIER));
        manager = new PurchasingClient(mockMvc, objectMapper, managerAuth);
    }

    private long ledgerRows(Product p) {
        return jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?", Long.class, p.getId());
    }

    private long receipts(String orderId) {
        return jdbc.queryForObject("select count(*) from goods_receipts where purchase_order_id = ?::uuid", Long.class, orderId);
    }

    // ---- full and partial receipts --------------------------------------------------------

    @Test
    void aCompleteOrderIsReceivedAndStockIncreasesExactlyByTheAcceptedQuantities() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product a = catalog.product("20.00", "3");
        Product b = catalog.product("30.00", "0", UnitOfMeasure.KG, true);
        JsonNode order = manager.approvedOrder(supplier, a, 10, b, "4.5");
        String orderId = order.get("id").asText();

        manager.receive(orderId, receiptBody(
                        accepted(manager.itemId(order, a), "10"), accepted(manager.itemId(order, b), "4.5")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.receiptNumber", startsWith("GR")))
                .andExpect(jsonPath("$.orderStatus", equalTo("RECEIVED")))
                .andExpect(jsonPath("$.deliveryNoteNumber", equalTo("DN-1001")))
                .andExpect(jsonPath("$.receivedByName", notNullValue()))
                .andExpect(jsonPath("$.lines", hasSize(2)))
                .andExpect(jsonPath("$.stockChanges", hasSize(2)))
                .andExpect(jsonPath("$.outstanding", hasSize(0)));

        assertThat(catalog.reload(a).getStockQuantity()).isEqualByComparingTo("13");
        assertThat(catalog.reload(b).getStockQuantity()).isEqualByComparingTo("4.5");
        JsonNode after = manager.order(orderId);
        assertThat(after.get("status").asText()).isEqualTo("RECEIVED");
        assertThat(after.get("items").get(0).get("outstandingQuantity").decimalValue()).isEqualByComparingTo("0");
    }

    @Test
    void everyAcceptedQuantityHasAMatchingLedgerEntry() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "3");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();

        MvcResult result = manager.receive(orderId, receiptBody(accepted(manager.itemId(order, p), "10")))
                .andExpect(status().isCreated()).andReturn();
        UUID receiptId = UUID.fromString(manager.json(result).get("id").asText());

        var row = jdbc.queryForMap("""
                select movement_type, quantity_change, stock_before, stock_after, goods_receipt_id, purchase_order_id,
                       actor_id, movement_no from inventory_transactions where product_id = ?""", p.getId());
        assertThat(row.get("movement_type")).isEqualTo("PURCHASE_RECEIPT");
        assertThat((java.math.BigDecimal) row.get("quantity_change")).isEqualByComparingTo("10");
        assertThat((java.math.BigDecimal) row.get("stock_before")).isEqualByComparingTo("3");
        assertThat((java.math.BigDecimal) row.get("stock_after")).isEqualByComparingTo("13");
        assertThat(row.get("goods_receipt_id")).isEqualTo(receiptId);
        assertThat(row.get("purchase_order_id")).isEqualTo(UUID.fromString(orderId));
        assertThat(row.get("actor_id")).isEqualTo(managerAccount.user().getId());
        assertThat(row.get("movement_no")).isNotNull();
    }

    @Test
    void partialDeliveriesAcrossSeveralSessionsCompleteTheOrder() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product a = catalog.product("20.00", "0");
        Product b = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, a, 10, b, 6);
        String orderId = order.get("id").asText();
        String itemA = manager.itemId(order, a);
        String itemB = manager.itemId(order, b);

        // first delivery: 4 of A only
        manager.receive(orderId, receiptBody(accepted(itemA, "4")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderStatus", equalTo("PARTIALLY_RECEIVED")))
                .andExpect(jsonPath("$.outstanding", hasSize(2)))
                .andExpect(jsonPath("$.lines[0].previouslyReceivedQuantity", equalTo(0.0)));
        assertThat(catalog.reload(a).getStockQuantity()).isEqualByComparingTo("4");

        // the order shows exactly what is still owed
        manager.get("/api/purchase-orders/{id}", orderId)
                .andExpect(jsonPath("$.status", equalTo("PARTIALLY_RECEIVED")))
                .andExpect(jsonPath("$.items[?(@.id=='%s')].outstandingQuantity".formatted(itemA)).value(6.0))
                .andExpect(jsonPath("$.items[?(@.id=='%s')].receivedQuantity".formatted(itemA)).value(4.0))
                .andExpect(jsonPath("$.items[?(@.id=='%s')].outstandingQuantity".formatted(itemB)).value(6.0));

        // second delivery: the rest of A and part of B; the snapshot shows what was received before
        manager.receive(orderId, receiptBody(accepted(itemA, "6"), accepted(itemB, "2")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderStatus", equalTo("PARTIALLY_RECEIVED")))
                .andExpect(jsonPath("$.outstanding", hasSize(1)))
                .andExpect(jsonPath("$.lines[?(@.purchaseOrderItemId=='%s')].previouslyReceivedQuantity".formatted(itemA)).value(4.0));

        // final delivery completes it
        manager.receive(orderId, receiptBody(accepted(itemB, "4")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderStatus", equalTo("RECEIVED")));

        assertThat(catalog.reload(a).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(catalog.reload(b).getStockQuantity()).isEqualByComparingTo("6");
        assertThat(receipts(orderId)).isEqualTo(3);
        manager.get("/api/purchase-orders/{id}/receipts", orderId).andExpect(jsonPath("$", hasSize(3)));
    }

    @Test
    void receivingMoreThanOutstandingIsRejectedAndChangesNothing() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "2");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String item = manager.itemId(order, p);
        manager.receive(orderId, receiptBody(accepted(item, "8"))).andExpect(status().isCreated());

        manager.receive(orderId, receiptBody(accepted(item, "3")))   // only 2 outstanding
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("EXCEEDS_OUTSTANDING")))
                .andExpect(jsonPath("$.fieldErrors['lines.%s']".formatted(item)).exists());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(receipts(orderId)).isEqualTo(1);
        assertThat(ledgerRows(p)).isEqualTo(1);
    }

    @Test
    void anOverDeliveryMustBeRecordedAsRejectedNeverSilentlyAccepted() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String item = manager.itemId(order, p);

        // 12 arrived for an order of 10: accept 10, reject the 2 extra with a note
        manager.receive(order.get("id").asText(), receiptBody(rline(item, "12", "10", "2", "Supplier over-delivered")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderStatus", equalTo("RECEIVED")))
                .andExpect(jsonPath("$.lines[0].rejectedQuantity", equalTo(2)));
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
    }

    // ---- rejected / damaged goods ------------------------------------------------------------

    @Test
    void rejectedQuantitiesAreRecordedButDoNotIncreaseSellableStock() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "5");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String item = manager.itemId(order, p);

        // 10 delivered: 7 good, 3 damaged
        manager.receive(orderId, receiptBody(rline(item, "10", "7", "3", "Crushed in transit")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.lines[0].deliveredQuantity", equalTo(10)))
                .andExpect(jsonPath("$.lines[0].acceptedQuantity", equalTo(7)))
                .andExpect(jsonPath("$.lines[0].rejectedQuantity", equalTo(3)))
                .andExpect(jsonPath("$.lines[0].discrepancyReason", equalTo("Crushed in transit")))
                // outstanding = ordered - ACCEPTED, so the rejected 3 are still owed by the supplier
                .andExpect(jsonPath("$.orderStatus", equalTo("PARTIALLY_RECEIVED")))
                .andExpect(jsonPath("$.outstanding[0].outstandingQuantity", equalTo(3.0)));

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("12");   // 5 + 7, not +10
        var change = jdbc.queryForMap("select quantity_change from inventory_transactions where product_id = ?", p.getId());
        assertThat((java.math.BigDecimal) change.get("quantity_change")).isEqualByComparingTo("7");
    }

    @Test
    void aFullyRejectedDeliveryIsRecordedWithoutAnyStockMovement() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "5");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();

        manager.receive(orderId, receiptBody(rline(manager.itemId(order, p), "10", "0", "10", "All spoiled")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.stockChanges", hasSize(0)))
                .andExpect(jsonPath("$.orderStatus", equalTo("APPROVED")));

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("5");
        assertThat(ledgerRows(p)).isZero();
        assertThat(receipts(orderId)).isEqualTo(1);
    }

    @Test
    void aRejectionNeedsAnExplanation() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);

        manager.receive(order.get("id").asText(), receiptBody(rline(manager.itemId(order, p), "10", "8", "2", null)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("DISCREPANCY_REASON_REQUIRED")));
        manager.receive(order.get("id").asText(), receiptBody(rline(manager.itemId(order, p), "10", "8", "2", "   ")))
                .andExpect(status().isBadRequest());
        assertThat(receipts(order.get("id").asText())).isZero();
    }

    @Test
    void deliveredMustEqualAcceptedPlusRejectedSoNothingIsSilentlyDiscarded() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String item = manager.itemId(order, p);

        // 10 arrived but only 6 + 2 are accounted for
        manager.receive(orderId, receiptBody(rline(item, "10", "6", "2", "two missing?")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("QUANTITY_MISMATCH")));
        // accepted + rejected exceed what arrived
        manager.receive(orderId, receiptBody(rline(item, "5", "5", "1", "extra")))
                .andExpect(status().isBadRequest());

        assertThat(receipts(orderId)).isZero();
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("0");
        assertThat(ledgerRows(p)).isZero();
    }

    @Test
    void unitRulesAndNegativesAreEnforced() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product piece = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, piece, 10);
        String orderId = order.get("id").asText();
        String item = manager.itemId(order, piece);

        manager.receive(orderId, receiptBody(accepted(item, "2.5"))).andExpect(status().isBadRequest());
        manager.receive(orderId, receiptBody(rline(item, "-1", "-1", "0", null))).andExpect(status().isBadRequest());
        manager.receive(orderId, receiptBody(rline(item, "3", "4", "-1", "x"))).andExpect(status().isBadRequest());
        manager.receive(orderId, receiptBody(accepted(item, "0"))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("NOTHING_DELIVERED")));
        assertThat(receipts(orderId)).isZero();
    }

    @Test
    void duplicateAndForeignLinesAreRejected() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        Product q = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        JsonNode other = manager.approvedOrder(supplier, q, 10);
        String item = manager.itemId(order, p);

        manager.receive(order.get("id").asText(), receiptBody(accepted(item, "1"), accepted(item, "2")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("DUPLICATE_LINE")));
        manager.receive(order.get("id").asText(), receiptBody(accepted(manager.itemId(other, q), "1")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("UNKNOWN_ORDER_LINE")));
        manager.receive(order.get("id").asText(), receiptBody(accepted(UUID.randomUUID().toString(), "1")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void theClientCannotSupplyStockLevelsOrReceivedTotals() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "5");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String item = manager.itemId(order, p);
        String body = """
                {"stockBefore": 999, "stockAfter": 9999, "status": "RECEIVED", "receivedQuantity": 10,
                 "lines": [{"purchaseOrderItemId":"%s","deliveredQuantity":4,"acceptedQuantity":4,"rejectedQuantity":0,
                            "stockBefore":0,"stockAfter":100,"previouslyReceivedQuantity":99}]}
                """.formatted(item);

        manager.receive(order.get("id").asText(), PurchasingClient.newKey(), body)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderStatus", equalTo("PARTIALLY_RECEIVED")))
                .andExpect(jsonPath("$.stockChanges[0].stockBefore", equalTo(5.0)))
                .andExpect(jsonPath("$.stockChanges[0].stockAfter", equalTo(9.0)))
                .andExpect(jsonPath("$.lines[0].previouslyReceivedQuantity", equalTo(0.0)));
    }

    @Test
    void receivingRaisesAnOversoldNegativeBalanceTowardsZero() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "-3");
        JsonNode order = manager.approvedOrder(supplier, p, 10);

        manager.receive(order.get("id").asText(), receiptBody(accepted(manager.itemId(order, p), "10")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.stockChanges[0].stockBefore", equalTo(-3.0)))
                .andExpect(jsonPath("$.stockChanges[0].stockAfter", equalTo(7.0)));
    }

    // ---- state rules ----------------------------------------------------------------------------

    @Test
    void goodsCannotBeReceivedAgainstDraftCancelledOrReceivedOrders() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");

        // draft
        MvcResult draft = mockMvc.perform(post("/api/purchase-orders").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(PurchasingFixtures.order(supplier, PurchasingFixtures.line(p, "5", "5.00"))))
                .andExpect(status().isCreated()).andReturn();
        JsonNode draftOrder = manager.json(draft);
        manager.receive(draftOrder.get("id").asText(), receiptBody(accepted(draftOrder.get("items").get(0).get("id").asText(), "1")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("INVALID_ORDER_STATE")));

        // cancelled
        JsonNode approvedOrder = manager.approvedOrder(supplier, p, 5);
        String cancelledId = approvedOrder.get("id").asText();
        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", cancelledId).header("Authorization", managerAuth)
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"No longer needed\"}")).andExpect(status().isOk());
        manager.receive(cancelledId, receiptBody(accepted(manager.itemId(approvedOrder, p), "1")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("CANCELLED")));

        // fully received
        JsonNode done = manager.approvedOrder(supplier, p, 5);
        manager.receive(done.get("id").asText(), receiptBody(accepted(manager.itemId(done, p), "5"))).andExpect(status().isCreated());
        manager.receive(done.get("id").asText(), receiptBody(accepted(manager.itemId(done, p), "1")))
                .andExpect(status().isConflict());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("5");   // only the 5 received once
        manager.receive(UUID.randomUUID().toString(), receiptBody(accepted(UUID.randomUUID().toString(), "1")))
                .andExpect(status().isNotFound());
    }

    @Test
    void anOrderWithAnyReceiptCanNoLongerBeCancelled() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();

        // even a delivery that was entirely rejected means goods physically arrived
        manager.receive(orderId, receiptBody(rline(manager.itemId(order, p), "5", "0", "5", "wrong item"))).andExpect(status().isCreated());

        mockMvc.perform(post("/api/purchase-orders/{id}/cancel", orderId).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"changed our mind\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("ORDER_HAS_RECEIPTS")));
    }

    // ---- history & immutability ------------------------------------------------------------------

    @Test
    void receiptsCanBeInspectedAndNeverChanged() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        MvcResult result = manager.receive(order.get("id").asText(), receiptBody(accepted(manager.itemId(order, p), "10")))
                .andExpect(status().isCreated()).andReturn();
        String receiptId = manager.json(result).get("id").asText();

        manager.get("/api/goods-receipts/{id}", receiptId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lines[0].unitCost", equalTo(5.0)))
                .andExpect(jsonPath("$.lines[0].orderedQuantity", equalTo(10.0)))
                .andExpect(jsonPath("$.stockChanges[0].quantityChange", equalTo(10.0)));
        manager.get("/api/goods-receipts/{id}", UUID.randomUUID()).andExpect(status().isNotFound());

        assertThatThrownBy(() -> jdbc.update("update goods_receipts set notes = 'tampered' where id = ?::uuid", receiptId))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("delete from goods_receipts where id = ?::uuid", receiptId))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("update goods_receipt_items set accepted_quantity = 99, delivered_quantity = 99 where goods_receipt_id = ?::uuid", receiptId))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("update inventory_transactions set quantity_change = 99 where goods_receipt_id = ?::uuid", receiptId))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("delete from inventory_transactions where goods_receipt_id = ?::uuid", receiptId))
                .hasMessageContaining("append-only");
    }

    @Test
    void theDatabaseItselfRefusesUnbalancedOrUnexplainedReceiptLines() {
        // the database mirrors the API rules, so a bug in the code cannot create bad history
        assertThatThrownBy(() -> jdbc.update("""
                insert into goods_receipt_items (goods_receipt_id, purchase_order_item_id, product_id, product_name, product_sku,
                    ordered_quantity, previously_received_quantity, delivered_quantity, accepted_quantity, rejected_quantity, unit_cost)
                values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x', 'x', 10, 0, 10, 5, 2, 1)"""))
                .hasMessageContaining("chk_gr_items_balance");
        assertThatThrownBy(() -> jdbc.update("""
                insert into goods_receipt_items (goods_receipt_id, purchase_order_item_id, product_id, product_name, product_sku,
                    ordered_quantity, previously_received_quantity, delivered_quantity, accepted_quantity, rejected_quantity, unit_cost)
                values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x', 'x', 10, 0, 10, 5, 5, 1)"""))
                .hasMessageContaining("chk_gr_items_rejection_explained");
    }

    @Test
    void anIdempotencyKeyIsRequired() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);

        manager.receive(order.get("id").asText(), null, receiptBody(accepted(manager.itemId(order, p), "1")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", equalTo("INVALID_IDEMPOTENCY_KEY")));
    }

    @Test
    void retryingTheSameKeyReturnsTheOriginalReceiptAndAddsStockOnce() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "4"));
        String key = PurchasingClient.newKey();

        MvcResult first = manager.receive(orderId, key, body).andExpect(status().isCreated()).andReturn();
        manager.receive(orderId, key, body)
                .andExpect(status().isOk())
                .andExpect(header().string("Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.receiptNumber", equalTo(manager.json(first).get("receiptNumber").asText())));
        manager.receive(orderId, key, body).andExpect(status().isOk());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("4");
        assertThat(receipts(orderId)).isEqualTo(1);
        assertThat(ledgerRows(p)).isEqualTo(1);
    }

    @Test
    void reusingAKeyWithADifferentDeliveryOrByAnotherUserIsRejected() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String item = manager.itemId(order, p);
        String key = PurchasingClient.newKey();
        manager.receive(orderId, key, receiptBody(accepted(item, "4"))).andExpect(status().isCreated());

        manager.receive(orderId, key, receiptBody(accepted(item, "5")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("IDEMPOTENCY_KEY_REUSED")));

        PurchasingClient otherManager = new PurchasingClient(mockMvc, objectMapper,
                ApiAuth.bearer(mockMvc, objectMapper, new TestAccounts(userRepository, passwordEncoder).create(Role.MANAGER)));
        otherManager.receive(orderId, key, receiptBody(accepted(item, "4")))
                .andExpect(status().isConflict());
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("4");
    }

    // ---- authorization -----------------------------------------------------------------------------

    @Test
    void cashiersAndAnonymousUsersCannotReceiveGoodsOrReadReceipts() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "5"));
        MvcResult made = manager.receive(orderId, body).andExpect(status().isCreated()).andReturn();
        String receiptId = manager.json(made).get("id").asText();

        mockMvc.perform(post("/api/purchase-orders/{id}/receipts", orderId).header("Authorization", cashierAuth)
                        .header("Idempotency-Key", PurchasingClient.newKey())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/purchase-orders/{id}/receipts", orderId)
                        .header("Idempotency-Key", PurchasingClient.newKey())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/purchase-orders/{id}/receipts", orderId).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/goods-receipts/{id}", receiptId).header("Authorization", cashierAuth))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/goods-receipts/{id}", receiptId)).andExpect(status().isUnauthorized());

        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("5");
        assertThat(receipts(orderId)).isEqualTo(1);
    }
}
