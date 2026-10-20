package com.pos.purchasing.web;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.purchasing.dto.GoodsReceiptRequest;
import com.pos.purchasing.dto.GoodsReceiptResponse;
import com.pos.purchasing.service.GoodsReceivingService;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Tag(name = "Goods receiving")
public class GoodsReceiptController {

    public static final String IDEMPOTENCY_HEADER = "Idempotency-Key";
    public static final String REPLAY_HEADER = "Idempotent-Replay";

    private final GoodsReceivingService receivingService;

    @PostMapping("/purchase-orders/{id}/receipts")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Confirm a delivery against an APPROVED or PARTIALLY_RECEIVED order (MANAGER+)",
            description = "One atomic transaction: records the immutable receipt, increases stock by ACCEPTED "
                    + "quantities only, writes ledger entries and updates received totals and order status. "
                    + "Each line must satisfy delivered = accepted + rejected, and accepted cannot exceed the "
                    + "outstanding quantity. Requires an Idempotency-Key header: retrying the same key with the "
                    + "same body returns the original receipt (200, Idempotent-Replay: true).")
    public ResponseEntity<GoodsReceiptResponse> receive(
            @AuthenticationPrincipal AuthenticatedUser actor,
            @PathVariable UUID id,
            @Parameter(description = "Unique per receiving attempt, 1-64 chars [A-Za-z0-9_-]", required = true)
            @RequestHeader(name = IDEMPOTENCY_HEADER, required = false) String idempotencyKey,
            @Valid @RequestBody GoodsReceiptRequest request) {
        GoodsReceivingService.Outcome outcome = receivingService.receive(actor, id, idempotencyKey, request);
        if (outcome.replayed()) {
            return ResponseEntity.ok().header(REPLAY_HEADER, "true").body(outcome.receipt());
        }
        return ResponseEntity.status(HttpStatus.CREATED)
                .header(HttpHeaders.LOCATION, "/api/goods-receipts/" + outcome.receipt().id())
                .body(outcome.receipt());
    }

    @GetMapping("/purchase-orders/{id}/receipts")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Goods receipts for a purchase order, newest first (MANAGER+)")
    public List<GoodsReceiptResponse> listForOrder(@PathVariable UUID id) {
        return receivingService.listForOrder(id);
    }

    @GetMapping("/goods-receipts/{receiptId}")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "A goods receipt (read-only history) (MANAGER+)")
    public GoodsReceiptResponse get(@PathVariable UUID receiptId) {
        return receivingService.get(receiptId);
    }
}
