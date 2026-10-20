package com.pos.suppliers.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.equalTo;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pos.auth.entity.Role;
import com.pos.auth.repository.UserRepository;
import com.pos.support.ApiAuth;
import com.pos.support.Json;
import com.pos.support.TestAccounts;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class SupplierApiIntegrationTest {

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
    private JdbcTemplate jdbc;

    private String managerAuth;
    private String cashierAuth;
    private String adminAuth;

    @BeforeEach
    void login() throws Exception {
        TestAccounts accounts = new TestAccounts(userRepository, passwordEncoder);
        managerAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.MANAGER));
        cashierAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.CASHIER));
        adminAuth = ApiAuth.bearer(mockMvc, objectMapper, accounts.create(Role.ADMIN));
    }

    static String body(String code, String name) {
        return """
                {"code": "%s", "name": "%s", "contactPerson": "Asha Rao", "phone": "+91 98765 43210",
                 "email": "Sales@Acme.example", "address": "12 Market Road, Pune", "taxNumber": "27AAAAA0000A1Z5",
                 "notes": "Delivers on Tuesdays"}
                """.formatted(code, name);
    }

    private String create(String code, String name) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/suppliers").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body(code, name)))
                .andExpect(status().isCreated()).andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    @Test
    void managerCreatesASupplierAndCodeAndEmailAreNormalised() throws Exception {
        String code = "sup-" + Json.token();

        mockMvc.perform(post("/api/suppliers").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body(code, "Acme Traders")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.code", equalTo(code.toUpperCase())))
                .andExpect(jsonPath("$.email", equalTo("sales@acme.example")))
                .andExpect(jsonPath("$.active", equalTo(true)))
                .andExpect(jsonPath("$.createdAt").exists());
    }

    @Test
    void duplicateCodesAreRejectedIgnoringCase() throws Exception {
        String code = "dup-" + Json.token();
        create(code, "First");

        mockMvc.perform(post("/api/suppliers").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body(code.toUpperCase(), "Second")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", equalTo("SUPPLIER_CODE_TAKEN")))
                .andExpect(jsonPath("$.fieldErrors.code").exists());
    }

    @Test
    void requiredFieldsAndFormatsAreValidatedPerField() throws Exception {
        String bad = """
                {"code": "x", "name": " ", "contactPerson": "", "phone": "abc", "email": "not-an-email",
                 "address": "", "taxNumber": "bad!!", "notes": null}
                """;

        mockMvc.perform(post("/api/suppliers").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(bad))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.code").exists())
                .andExpect(jsonPath("$.fieldErrors.name").exists())
                .andExpect(jsonPath("$.fieldErrors.contactPerson").exists())
                .andExpect(jsonPath("$.fieldErrors.phone").exists())
                .andExpect(jsonPath("$.fieldErrors.email").exists())
                .andExpect(jsonPath("$.fieldErrors.address").exists())
                .andExpect(jsonPath("$.fieldErrors.taxNumber").exists());
    }

    @Test
    void optionalFieldsMayBeOmitted() throws Exception {
        String minimal = """
                {"code": "min-%s", "name": "Minimal Co", "contactPerson": "Ravi", "phone": "9876543210",
                 "email": "ravi@min.example", "address": "1 Road"}
                """.formatted(Json.token());

        mockMvc.perform(post("/api/suppliers").header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(minimal))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.taxNumber").value(org.hamcrest.Matchers.nullValue()));
    }

    @Test
    void updateChangesFieldsAndCannotTakeAnotherSuppliersCode() throws Exception {
        String otherCode = "oth-" + Json.token();
        create(otherCode, "Other");
        String id = create("upd-" + Json.token(), "Before");

        mockMvc.perform(put("/api/suppliers/{id}", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("upd-" + Json.token(), "After")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name", equalTo("After")));

        mockMvc.perform(put("/api/suppliers/{id}", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body(otherCode, "After")))
                .andExpect(status().isConflict());
    }

    @Test
    void suppliersCanBeSearchedFilteredAndPaginated() throws Exception {
        String marker = "Zq" + Json.token();
        String activeId = create("a-" + Json.token(), marker + " Foods");
        create("b-" + Json.token(), marker + " Dairy");
        create("c-" + Json.token(), marker + " Bakery");
        mockMvc.perform(patch("/api/suppliers/{id}/status", activeId).header("Authorization", managerAuth)
                .contentType(MediaType.APPLICATION_JSON).content("{\"active\": false}")).andExpect(status().isOk());

        mockMvc.perform(get("/api/suppliers").header("Authorization", managerAuth).param("search", marker.toLowerCase()))
                .andExpect(jsonPath("$.totalElements", equalTo(3)));
        mockMvc.perform(get("/api/suppliers").header("Authorization", managerAuth)
                        .param("search", marker).param("active", "false"))
                .andExpect(jsonPath("$.totalElements", equalTo(1)))
                .andExpect(jsonPath("$.content[0].id", equalTo(activeId)));
        mockMvc.perform(get("/api/suppliers").header("Authorization", managerAuth)
                        .param("search", marker).param("size", "2").param("page", "1"))
                .andExpect(jsonPath("$.content.length()", equalTo(1)))
                .andExpect(jsonPath("$.totalPages", equalTo(2)));
        // contact information is searchable too
        mockMvc.perform(get("/api/suppliers").header("Authorization", managerAuth)
                        .param("search", "98765 43210").param("size", "100"))
                .andExpect(jsonPath("$.totalElements").value(org.hamcrest.Matchers.greaterThanOrEqualTo(3)));
    }

    @Test
    void searchTreatsWildcardsLiterally() throws Exception {
        create("w-" + Json.token(), "Plain Supplier");

        mockMvc.perform(get("/api/suppliers").header("Authorization", managerAuth).param("search", "%"))
                .andExpect(jsonPath("$.totalElements", equalTo(0)));
    }

    @Test
    void aSupplierCanBeDeactivatedAndReactivated() throws Exception {
        String id = create("tg-" + Json.token(), "Toggle Co");

        mockMvc.perform(patch("/api/suppliers/{id}/status", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"active\": false}"))
                .andExpect(jsonPath("$.active", equalTo(false)));
        mockMvc.perform(patch("/api/suppliers/{id}/status", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"active\": true}"))
                .andExpect(jsonPath("$.active", equalTo(true)));
        mockMvc.perform(patch("/api/suppliers/{id}/status", id).header("Authorization", managerAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void unknownSuppliersAreNotFound() throws Exception {
        mockMvc.perform(get("/api/suppliers/{id}", UUID.randomUUID()).header("Authorization", managerAuth))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", equalTo("SUPPLIER_NOT_FOUND")));
    }

    @Test
    void cashiersCannotUseTheSupplierApiAtAll() throws Exception {
        String id = create("cs-" + Json.token(), "Guarded");

        mockMvc.perform(get("/api/suppliers").header("Authorization", cashierAuth)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/suppliers/{id}", id).header("Authorization", cashierAuth)).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/suppliers").header("Authorization", cashierAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body("x-" + Json.token(), "Nope")))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/suppliers/{id}", id).header("Authorization", cashierAuth)
                        .contentType(MediaType.APPLICATION_JSON).content(body("cs-" + Json.token(), "Nope")))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/suppliers/{id}/status", id).header("Authorization", cashierAuth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"active\": false}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/suppliers")).andExpect(status().isUnauthorized());
    }

    @Test
    void adminsInheritManagerAccess() throws Exception {
        mockMvc.perform(get("/api/suppliers").header("Authorization", adminAuth)).andExpect(status().isOk());
    }

    @Test
    void suppliersCannotBePhysicallyDeletedAndCodesStayUpperCase() throws Exception {
        String id = create("del-" + Json.token(), "Keep Me");

        assertThatThrownBy(() -> jdbc.update("delete from suppliers where id = ?::uuid", id))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("update suppliers set code = lower(code) where id = ?::uuid", id))
                .hasMessageContaining("chk_suppliers_code_upper");
        assertThat(jdbc.queryForObject("select count(*) from suppliers where id = ?::uuid", Long.class, id)).isEqualTo(1);
    }
}
