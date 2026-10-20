package com.pos.purchasing.web;

import static com.pos.support.PurchasingClient.accepted;
import static com.pos.support.PurchasingClient.receiptBody;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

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
import com.pos.catalog.repository.CategoryRepository;
import com.pos.catalog.repository.ProductRepository;
import com.pos.suppliers.entity.Supplier;
import com.pos.suppliers.repository.SupplierRepository;
import com.pos.support.ApiAuth;
import com.pos.support.CatalogFixtures;
import com.pos.support.PurchasingClient;
import com.pos.support.PurchasingFixtures;
import com.pos.support.TestAccounts;

/** Concurrent and repeated receiving requests must never add stock twice. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class GoodsReceiptConcurrencyIntegrationTest {

    private static final int THREADS = 8;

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
    private String managerAuth;

    @BeforeEach
    void setUp() throws Exception {
        catalog = new CatalogFixtures(categoryRepository, productRepository);
        purchasing = new PurchasingFixtures(supplierRepository);
        managerAuth = ApiAuth.bearer(mockMvc, objectMapper, new TestAccounts(userRepository, passwordEncoder).create(Role.MANAGER));
        manager = new PurchasingClient(mockMvc, objectMapper, managerAuth);
    }

    private record Response(int status, String body, String replay) {
    }

    private List<Response> race(List<Callable<Response>> tasks) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        CountDownLatch ready = new CountDownLatch(tasks.size());
        CountDownLatch go = new CountDownLatch(1);
        try {
            List<Future<Response>> futures = new ArrayList<>();
            for (Callable<Response> task : tasks) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    go.await();
                    return task.call();
                }));
            }
            ready.await();
            go.countDown();
            List<Response> out = new ArrayList<>();
            for (Future<Response> f : futures) {
                out.add(f.get());
            }
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    private Response receive(String orderId, String key, String body) throws Exception {
        MvcResult r = mockMvc.perform(post("/api/purchase-orders/{id}/receipts", orderId)
                        .header("Authorization", managerAuth).header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andReturn();
        return new Response(r.getResponse().getStatus(), r.getResponse().getContentAsString(),
                r.getResponse().getHeader("Idempotent-Replay"));
    }

    private long count(List<Response> results, int status) {
        return results.stream().filter(r -> r.status() == status).count();
    }

    private long receipts(String orderId) {
        return jdbc.queryForObject("select count(*) from goods_receipts where purchase_order_id = ?::uuid", Long.class, orderId);
    }

    @Test
    void twoUsersCannotReceiveTheSameOutstandingQuantity() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "10"));

        List<Callable<Response>> tasks = new ArrayList<>();
        for (int i = 0; i < THREADS; i++) {
            tasks.add(() -> receive(orderId, PurchasingClient.newKey(), body));
        }
        List<Response> results = race(tasks);

        assertThat(count(results, 201)).isEqualTo(1);
        assertThat(count(results, 409)).isEqualTo(THREADS - 1);
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
        assertThat(receipts(orderId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select status from purchase_orders where id = ?::uuid", String.class, orderId))
                .isEqualTo("RECEIVED");
    }

    @Test
    void parallelPartialReceiptsNeverExceedTheOrderedQuantity() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "3"));

        List<Callable<Response>> tasks = new ArrayList<>();
        for (int i = 0; i < THREADS; i++) {
            tasks.add(() -> receive(orderId, PurchasingClient.newKey(), body));
        }
        List<Response> results = race(tasks);

        // 10 outstanding, 3 per delivery: exactly three deliveries fit (9), one unit stays outstanding
        assertThat(count(results, 201)).isEqualTo(3);
        assertThat(count(results, 409)).isEqualTo(THREADS - 3);
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("9");
        assertThat(jdbc.queryForObject("select received_quantity from purchase_order_items where purchase_order_id = ?::uuid",
                BigDecimal.class, orderId)).isEqualByComparingTo("9");
        assertThat(jdbc.queryForObject("select count(*) from inventory_transactions where product_id = ?", Long.class, p.getId()))
                .isEqualTo(3);
        assertThat(jdbc.queryForObject("select status from purchase_orders where id = ?::uuid", String.class, orderId))
                .isEqualTo("PARTIALLY_RECEIVED");
    }

    @Test
    void concurrentRequestsWithTheSameKeyCreateOneReceiptAndAddStockOnce() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "4"));
        String key = PurchasingClient.newKey();

        List<Callable<Response>> tasks = new ArrayList<>();
        for (int i = 0; i < THREADS; i++) {
            tasks.add(() -> receive(orderId, key, body));
        }
        List<Response> results = race(tasks);

        assertThat(count(results, 201)).isEqualTo(1);
        assertThat(count(results, 200)).isEqualTo(THREADS - 1);
        Set<String> numbers = new HashSet<>();
        for (Response r : results) {
            numbers.add(objectMapper.readTree(r.body()).get("receiptNumber").asText());
        }
        assertThat(numbers).hasSize(1);
        assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("4");
        assertThat(receipts(orderId)).isEqualTo(1);
    }

    @Test
    void receivingAndCancellingTheSameOrderAtOnceLeaveAConsistentResult() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product p = catalog.product("20.00", "0");
        JsonNode order = manager.approvedOrder(supplier, p, 10);
        String orderId = order.get("id").asText();
        String body = receiptBody(accepted(manager.itemId(order, p), "10"));

        List<Callable<Response>> tasks = List.of(
                () -> receive(orderId, PurchasingClient.newKey(), body),
                () -> {
                    MvcResult r = mockMvc.perform(post("/api/purchase-orders/{id}/cancel", orderId)
                                    .header("Authorization", managerAuth).contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"reason\":\"race\"}"))
                            .andReturn();
                    return new Response(r.getResponse().getStatus(), r.getResponse().getContentAsString(), null);
                });
        List<Response> results = race(tasks);

        String status = jdbc.queryForObject("select status from purchase_orders where id = ?::uuid", String.class, orderId);
        if (results.get(0).status() == 201) {
            assertThat(results.get(1).status()).isEqualTo(409);        // cancel refused: goods already received
            assertThat(status).isEqualTo("RECEIVED");
            assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("10");
        } else {
            assertThat(results.get(0).status()).isEqualTo(409);        // receive refused: order already cancelled
            assertThat(results.get(1).status()).isEqualTo(200);
            assertThat(status).isEqualTo("CANCELLED");
            assertThat(catalog.reload(p).getStockQuantity()).isEqualByComparingTo("0");
            assertThat(receipts(orderId)).isZero();
        }
    }

    @Test
    void ordersSharingProductsInOppositeLineOrderDoNotDeadlock() throws Exception {
        Supplier supplier = purchasing.supplier();
        Product a = catalog.product("20.00", "0");
        Product b = catalog.product("20.00", "0");
        JsonNode first = manager.approvedOrder(supplier, a, 100, b, 100);
        JsonNode second = manager.approvedOrder(supplier, b, 100, a, 100);

        List<Callable<Response>> tasks = new ArrayList<>();
        for (int i = 0; i < THREADS; i++) {
            JsonNode order = i % 2 == 0 ? first : second;
            String body = receiptBody(accepted(manager.itemId(order, a), "1"), accepted(manager.itemId(order, b), "1"));
            tasks.add(() -> receive(order.get("id").asText(), PurchasingClient.newKey(), body));
        }
        List<Response> results = race(tasks);

        assertThat(count(results, 201)).isEqualTo(THREADS);
        assertThat(catalog.reload(a).getStockQuantity()).isEqualByComparingTo(String.valueOf(THREADS));
        assertThat(catalog.reload(b).getStockQuantity()).isEqualByComparingTo(String.valueOf(THREADS));
    }
}
