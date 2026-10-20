package com.pos.purchasing.web;

import java.time.LocalDate;
import java.util.UUID;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.common.web.PageResponse;
import com.pos.purchasing.dto.CancelRequest;
import com.pos.purchasing.dto.PurchaseOrderRequest;
import com.pos.purchasing.dto.PurchaseOrderResponse;
import com.pos.purchasing.dto.PurchaseOrderSummaryResponse;
import com.pos.purchasing.entity.PurchaseOrderStatus;
import com.pos.purchasing.service.PurchaseOrderService;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Tag(name = "Purchase orders")
public class PurchaseOrderController {

    private final PurchaseOrderService purchaseOrderService;

    @GetMapping("/purchase-orders")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "List purchase orders, newest first (MANAGER+)",
            description = "Filters: status, supplierId, search (PO number), from/to (order date, inclusive).")
    public PageResponse<PurchaseOrderSummaryResponse> list(
            @RequestParam(required = false) PurchaseOrderStatus status,
            @RequestParam(required = false) UUID supplierId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        var filter = new PurchaseOrderService.Filter(status, supplierId, search, from, to);
        return PageResponse.of(purchaseOrderService.list(filter, pageable(page, size)), p -> p);
    }

    @GetMapping("/suppliers/{supplierId}/purchase-orders")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "A supplier's purchase order history (MANAGER+)")
    public PageResponse<PurchaseOrderSummaryResponse> forSupplier(
            @PathVariable UUID supplierId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return PageResponse.of(purchaseOrderService.listForSupplier(supplierId, pageable(page, size)), p -> p);
    }

    @GetMapping("/purchase-orders/{id}")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Purchase order detail with lines, received and outstanding quantities (MANAGER+)")
    public PurchaseOrderResponse get(@PathVariable UUID id) {
        return purchaseOrderService.get(id);
    }

    @PostMapping("/purchase-orders")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Create a DRAFT purchase order (MANAGER+)",
            description = "Totals and status are calculated by the server. A draft never affects stock.")
    public ResponseEntity<PurchaseOrderResponse> create(
            @AuthenticationPrincipal AuthenticatedUser actor, @Valid @RequestBody PurchaseOrderRequest request) {
        PurchaseOrderResponse created = purchaseOrderService.create(actor, request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .header(HttpHeaders.LOCATION, "/api/purchase-orders/" + created.id())
                .body(created);
    }

    @PutMapping("/purchase-orders/{id}")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Replace a DRAFT purchase order's supplier, dates and lines (MANAGER+)",
            description = "Only drafts can be edited; approved orders are frozen. To change an approved order, "
                    + "cancel it (if nothing was received) and create a replacement.")
    public PurchaseOrderResponse update(
            @AuthenticationPrincipal AuthenticatedUser actor,
            @PathVariable UUID id,
            @Valid @RequestBody PurchaseOrderRequest request) {
        return purchaseOrderService.update(actor, id, request);
    }

    @PostMapping("/purchase-orders/{id}/approve")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Approve a DRAFT purchase order (MANAGER+)",
            description = "Records who approved and when, freezes the terms. Approval does not change stock.")
    public PurchaseOrderResponse approve(@AuthenticationPrincipal AuthenticatedUser actor, @PathVariable UUID id) {
        return purchaseOrderService.approve(actor, id);
    }

    @PostMapping("/purchase-orders/{id}/cancel")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Cancel a DRAFT or APPROVED purchase order with no receipts (MANAGER+)",
            description = "A reason is required for approved orders.")
    public PurchaseOrderResponse cancel(
            @AuthenticationPrincipal AuthenticatedUser actor,
            @PathVariable UUID id,
            @Valid @RequestBody(required = false) CancelRequest request) {
        return purchaseOrderService.cancel(actor, id, request == null ? null : request.reason());
    }

    private static PageRequest pageable(int page, int size) {
        return PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id")));
    }
}
