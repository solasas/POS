package com.pos.inventory.web;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.common.web.PageResponse;
import com.pos.inventory.dto.AdjustmentRequest;
import com.pos.inventory.dto.InventoryItemResponse;
import com.pos.inventory.dto.InventoryItemResponse.StockStatus;
import com.pos.inventory.dto.InventoryMovementResponse;
import com.pos.inventory.dto.InventorySummaryResponse;
import com.pos.inventory.entity.MovementType;
import com.pos.inventory.exception.InventoryException;
import com.pos.inventory.service.InventoryQueryService;
import com.pos.inventory.service.InventoryService;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/inventory")
@RequiredArgsConstructor
@Tag(name = "Inventory")
public class InventoryController {

    private static final Map<String, String> ITEM_SORT = Map.of(
            "name", "name", "sku", "sku", "stock", "stockQuantity", "threshold", "lowStockThreshold");

    private final InventoryService inventoryService;
    private final InventoryQueryService queryService;

    @PostMapping("/adjustments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Adjust stock with a reason code (MANAGER+)",
            description = "reasonCode: DAMAGED, EXPIRED, LOST (decrease only), FOUND (increase only), "
                    + "COUNT_CORRECTION, OTHER (either; a note is required). Provide quantityChange (signed) or, "
                    + "for COUNT_CORRECTION, countedQuantity (the server computes the delta). confirmed must be true. "
                    + "Appends an immutable ADJUSTMENT ledger entry; stock cannot go negative unless the store's "
                    + "'bill even when out of stock' switch is on.")
    public InventoryMovementResponse adjust(
            @AuthenticationPrincipal AuthenticatedUser actor, @Valid @RequestBody AdjustmentRequest request) {
        return inventoryService.adjust(actor, request);
    }

    @GetMapping
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Current stock per product (MANAGER+)",
            description = "stockQuantity is on hand and sellable; onOrderQuantity is approved-but-not-received and "
                    + "is not available inventory. Filters: search (name/SKU/barcode), categoryId, status "
                    + "(OVERSOLD, OUT_OF_STOCK, LOW_STOCK, IN_STOCK), active. sortBy: name, sku, stock, threshold.")
    public PageResponse<InventoryItemResponse> items(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) UUID categoryId,
            @RequestParam(required = false) StockStatus status,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "name") String sortBy,
            @RequestParam(defaultValue = "asc") String direction,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        String property = ITEM_SORT.get(sortBy);
        if (property == null) {
            throw new InventoryException(HttpStatus.BAD_REQUEST, "INVALID_SORT",
                    "sortBy must be one of " + ITEM_SORT.keySet(), "sortBy");
        }
        Sort.Direction dir = "desc".equalsIgnoreCase(direction) ? Sort.Direction.DESC : Sort.Direction.ASC;
        var pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(dir, property).and(Sort.by("id")));
        return PageResponse.of(queryService.items(
                new InventoryQueryService.ItemFilter(search, categoryId, status, active), pageable), i -> i);
    }

    @GetMapping("/summary")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Inventory overview for the dashboard (MANAGER+)",
            description = "Counts active products only. Units on hand are grouped by unit of measure and exclude "
                    + "negative balances; outstanding purchase orders are never counted as stock.")
    public InventorySummaryResponse summary() {
        return queryService.summary();
    }

    @GetMapping("/movements")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "Inventory movement history, newest first (MANAGER+)",
            description = "One ledger for sales, goods receipts and adjustments. Filters: productId, sku, type, "
                    + "from/to (ISO instants), relatedId (sale, receipt, order or movement id), reference "
                    + "(sale number, receipt number, PO number or MV-reference). Read-only: ledger entries are "
                    + "never modified or deleted.")
    public PageResponse<InventoryMovementResponse> movements(
            @RequestParam(required = false) UUID productId,
            @RequestParam(required = false) String sku,
            @RequestParam(required = false) MovementType type,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(required = false) UUID relatedId,
            @RequestParam(required = false) String reference,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        var pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id")));
        var filter = new InventoryQueryService.MovementFilter(productId, sku, type, from, to, relatedId, reference);
        return PageResponse.of(queryService.movements(filter, pageable), m -> m);
    }

    @GetMapping("/movements/{id}")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "One inventory movement (MANAGER+)")
    public InventoryMovementResponse movement(@PathVariable UUID id) {
        return queryService.movement(id);
    }
}
