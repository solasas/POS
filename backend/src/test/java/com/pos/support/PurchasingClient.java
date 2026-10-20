package com.pos.support;

import static com.pos.support.PurchasingFixtures.line;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pos.catalog.entity.Product;
import com.pos.suppliers.entity.Supplier;

/** Drives the purchase-order and receiving endpoints as one authenticated user. */
public class PurchasingClient {

    private final MockMvc mockMvc;
    private final ObjectMapper objectMapper;
    private final String auth;

    public PurchasingClient(MockMvc mockMvc, ObjectMapper objectMapper, String auth) {
        this.mockMvc = mockMvc;
        this.objectMapper = objectMapper;
        this.auth = auth;
    }

    public JsonNode json(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    /** Creates and approves an order with one line per product at 5.00 each. */
    public JsonNode approvedOrder(Supplier supplier, Object... productsAndQuantities) throws Exception {
        String[] lines = new String[productsAndQuantities.length / 2];
        for (int i = 0; i < lines.length; i++) {
            lines[i] = line((Product) productsAndQuantities[2 * i], String.valueOf(productsAndQuantities[2 * i + 1]), "5.00");
        }
        MvcResult created = mockMvc.perform(post("/api/purchase-orders").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(PurchasingFixtures.order(supplier, lines)))
                .andExpect(status().isCreated()).andReturn();
        String id = json(created).get("id").asText();
        MvcResult approved = mockMvc.perform(post("/api/purchase-orders/{id}/approve", id).header("Authorization", auth))
                .andExpect(status().isOk()).andReturn();
        return json(approved);
    }

    public JsonNode order(String id) throws Exception {
        return json(mockMvc.perform(MockMvcRequestBuilders.get("/api/purchase-orders/{id}", id).header("Authorization", auth))
                .andExpect(status().isOk()).andReturn());
    }

    /** Line id of the order line for {@code product}. */
    public String itemId(JsonNode order, Product product) {
        for (JsonNode item : order.get("items")) {
            if (item.get("productId").asText().equals(product.getId().toString())) {
                return item.get("id").asText();
            }
        }
        throw new IllegalArgumentException("product not on order: " + product.getId());
    }

    public static String rline(String itemId, String delivered, String accepted, String rejected, String reason) {
        return "{\"purchaseOrderItemId\":\"%s\",\"deliveredQuantity\":%s,\"acceptedQuantity\":%s,\"rejectedQuantity\":%s%s}"
                .formatted(itemId, delivered, accepted, rejected,
                        reason == null ? "" : ",\"discrepancyReason\":\"" + reason + "\"");
    }

    /** A line where everything delivered is accepted. */
    public static String accepted(String itemId, String quantity) {
        return rline(itemId, quantity, quantity, "0", null);
    }

    public static String receiptBody(String... lines) {
        return "{\"deliveryNoteNumber\":\"DN-1001\",\"notes\":\"Dock 2\",\"lines\":[" + String.join(",", lines) + "]}";
    }

    public ResultActions receive(String orderId, String key, String body) throws Exception {
        var request = post("/api/purchase-orders/{id}/receipts", orderId)
                .header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
        if (key != null) {
            request.header("Idempotency-Key", key);
        }
        return mockMvc.perform(request);
    }

    public ResultActions receive(String orderId, String body) throws Exception {
        return receive(orderId, newKey(), body);
    }

    public ResultActions get(String url, Object... vars) throws Exception {
        return mockMvc.perform(MockMvcRequestBuilders.get(url, vars).header("Authorization", auth));
    }

    public static String newKey() {
        return "rk-" + UUID.randomUUID();
    }
}
