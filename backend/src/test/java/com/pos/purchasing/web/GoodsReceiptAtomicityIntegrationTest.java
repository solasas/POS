package com.pos.purchasing.web;

import static com.pos.support.PurchasingClient.accepted;
import static com.pos.support.PurchasingClient.receiptBody;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pos.auth.entity.Role;
import com.pos.auth.repository.UserRepository;
import com.pos.catalog.entity.Product;
import com.pos.catalog.repository.CategoryRepository;
import com.pos.catalog.repository.ProductRepository;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.repository.SupplierRepository;
import com.pos.support.ApiAuth;
import com.pos.support.CatalogFixtures;
import com.pos.support.PurchasingClient;
import com.pos.support.PurchasingFixtures;
import com.pos.support.TestAccounts;

/**
 * Proves a receipt is all-or-nothing. Faults are injected inside PostgreSQL with temporary triggers,
 * so a real statement fails part-way through a real transaction (no mocks).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class GoodsReceiptAtomicityIntegrationTest {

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

    @BeforeEach
    void setUp() throws Exception {
        catalog = new CatalogFixtures(categoryRepository, productRepository);
        purchasing = new PurchasingFixtures(supplierRepository);
        manager = new PurchasingClient(mockMvc, objectMapper,
                ApiAuth.bearer(mockMvc, objectMapper, new TestAccounts(userRepository, passwordEncoder).create(Role.MANAGER)));
        jdbc.execute("""
                create or replace function test_fail_statement() returns trigger as $$
                begin raise exception 'injected failure on %', tg_table_name; end;
                $$ language plpgsql""");
    }

    @AfterEach
    void removeFaults() {
        jdbc.execute("drop trigger if exists test_fail_ledger on inventory_transactions");
        jdbc.execute("drop trigger if exists test_fail_receipt_items on goods_receipt_items");
        jdbc.execute("drop trigger if exists test_fail_order_status on purchase_orders");
        jdbc.execute("drop trigger if exists test_fail_stock on products");
    }

    private void assertNothingChanged(JsonNode order, Product a, Product b, String key) {
        String orderId = order.get("id").asText();
        assertThat(jdbc.queryForObject("select count(*) from goods_receipts where idempotency_key = ?", Long.class, key)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from goods_receipts where purchase_order_id = ?::uuid", Long.class, orderId)).isZero();
        assertThat(jdbc.queryForObject("""
                select count(*) from goods_receipt_items gi join goods_receipts g on g.id = gi.goods_receipt_id
                where g.purchase_order_id = ?::uuid""", Long.class, orderId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id in (?, ?)",
                Long.class, a.getId(), b.getId())).isZero();
        assertThat(catalog.reload(a).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(catalog.reload(b).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(jdbc.queryForObject("select coalesce(sum(received_quantity), 0) from purchase_order_items where purchase_order_id = ?::uuid",
                java.math.BigDecimal.class, orderId)).isEqualByComparingTo("0");
        assertThat(jdbc.queryForObject("select status from purchase_orders where id = ?::uuid", String.class, orderId))
                .isEqualTo("APPROVED");
    }

    private record Setup(Supplier supplier, Product a, Product b, JsonNode order, String body) {
    }

    private Setup setup() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product a = catalog.product("20.00", "10");
        Product b = catalog.product("20.00", "10");
        JsonNode order = manager.approvedOrder(supplier, a, 5, b, 5);
        String body = receiptBody(accepted(manager.itemId(order, a), "5"), accepted(manager.itemId(order, b), "5"));
        return new Setup(supplier, a, b, order, body);
    }

    @Test
    void aFailureWritingALedgerEntryRollsBackEverythingAndFreesTheKey() throws Exception {
        Setup s = setup();
        jdbc.execute("create trigger test_fail_ledger before insert on inventory_transactions for each row "
                + "when (new.product_id = '" + s.b().getId() + "') execute function test_fail_statement()");
        String key = PurchasingClient.newKey();

        manager.receive(s.order().get("id").asText(), key, s.body())
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.message", equalTo("An unexpected error occurred. Please try again.")));

        assertNothingChanged(s.order(), s.a(), s.b(), key);

        // the failed attempt did not consume its key: once the fault is gone the same retry succeeds
        removeFaults();
        manager.receive(s.order().get("id").asText(), key, s.body()).andExpect(status().isCreated());
        assertThat(catalog.reload(s.a()).getStockQuantity()).isEqualByComparingTo("15");
        assertThat(catalog.reload(s.b()).getStockQuantity()).isEqualByComparingTo("15");
    }

    @Test
    void aFailureWritingReceiptLinesLeavesNoReceiptBehind() throws Exception {
        Setup s = setup();
        jdbc.execute("create trigger test_fail_receipt_items before insert on goods_receipt_items "
                + "for each row execute function test_fail_statement()");
        String key = PurchasingClient.newKey();

        manager.receive(s.order().get("id").asText(), key, s.body()).andExpect(status().isInternalServerError());

        assertNothingChanged(s.order(), s.a(), s.b(), key);
    }

    @Test
    void aFailureUpdatingStockLeavesNoReceiptAndNoLedger() throws Exception {
        Setup s = setup();
        jdbc.execute("create trigger test_fail_stock before update on products for each row "
                + "when (new.id = '" + s.b().getId() + "' and new.stock_quantity <> old.stock_quantity) "
                + "execute function test_fail_statement()");
        String key = PurchasingClient.newKey();

        manager.receive(s.order().get("id").asText(), key, s.body()).andExpect(status().isInternalServerError());

        assertNothingChanged(s.order(), s.a(), s.b(), key);
    }

    @Test
    void aFailureAtTheVeryLastStepUpdatingTheOrderStatusUndoesTheStockToo() throws Exception {
        Setup s = setup();
        jdbc.execute("create trigger test_fail_order_status before update on purchase_orders for each row "
                + "when (new.status = 'RECEIVED') execute function test_fail_statement()");
        String key = PurchasingClient.newKey();

        manager.receive(s.order().get("id").asText(), key, s.body()).andExpect(status().isInternalServerError());

        assertNothingChanged(s.order(), s.a(), s.b(), key);
    }
}
