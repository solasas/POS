package com.pos.inventory.service;

import java.math.BigDecimal;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.pos.auth.security.AuthenticatedUser;
import com.pos.catalog.entity.Product;
import com.pos.catalog.repository.ProductRepository;
import com.pos.inventory.dto.AdjustmentRequest;
import com.pos.inventory.dto.InventoryMovementResponse;
import com.pos.inventory.entity.AdjustmentReason;
import com.pos.inventory.entity.InventoryTransaction;
import com.pos.inventory.entity.MovementType;
import com.pos.inventory.exception.InventoryException;
import com.pos.inventory.repository.InventoryTransactionRepository;
import com.pos.settings.service.AppSettingsService;

import lombok.RequiredArgsConstructor;

/**
 * Manual stock corrections. Stock only ever changes by appending a ledger entry in the same
 * transaction, never by editing a product's quantity. A mistake is fixed with another (compensating)
 * adjustment, never by editing history.
 */
@Service
@RequiredArgsConstructor
public class InventoryService {

    private static final Logger log = LoggerFactory.getLogger(InventoryService.class);

    private final ProductRepository productRepository;
    private final InventoryTransactionRepository ledger;
    private final AppSettingsService settingsService;
    private final MovementMapper mapper;

    @Transactional
    public InventoryMovementResponse adjust(AuthenticatedUser actor, AdjustmentRequest request) {
        if (!Boolean.TRUE.equals(request.confirmed())) {
            throw InventoryException.confirmationRequired();
        }
        AdjustmentReason reason = request.reasonCode();
        String note = request.note() == null || request.note().isBlank() ? null : request.note().trim();
        if (reason.noteRequired() && note == null) {
            throw InventoryException.noteRequired(reason.name());
        }
        boolean hasChange = request.quantityChange() != null;
        boolean hasCount = request.countedQuantity() != null;
        if (hasChange == hasCount) {
            throw InventoryException.exactlyOneQuantity();
        }
        if (hasCount && reason != AdjustmentReason.COUNT_CORRECTION) {
            throw InventoryException.countRequiresCorrection();
        }

        // the product row is locked before the stock is read, so the delta and the new balance are exact
        Product product = productRepository.findByIdForUpdate(request.productId())
                .orElseThrow(() -> InventoryException.productNotFound(request.productId()));
        BigDecimal before = product.getStockQuantity();

        BigDecimal change = hasCount ? request.countedQuantity().subtract(before) : request.quantityChange();
        if (change.signum() == 0) {
            throw hasCount ? InventoryException.noChange() : InventoryException.invalidQuantity("Quantity change must not be zero");
        }
        if (reason.direction() == AdjustmentReason.Direction.DECREASE && change.signum() > 0) {
            throw InventoryException.invalidDirection(reason.name(), "decrease");
        }
        if (reason.direction() == AdjustmentReason.Direction.INCREASE && change.signum() < 0) {
            throw InventoryException.invalidDirection(reason.name(), "increase");
        }
        if (product.getUnit().requiresWholeQuantities()
                && (change.remainder(BigDecimal.ONE).signum() != 0
                || (hasCount && request.countedQuantity().remainder(BigDecimal.ONE).signum() != 0))) {
            throw InventoryException.invalidQuantity(
                    "'" + product.getName() + "' is counted in whole units; use a whole-number quantity");
        }

        BigDecimal after = before.add(change);
        // stock never goes below zero, even when billing beyond stock is switched on
        if (after.signum() < 0) {
            throw InventoryException.wouldGoNegative(product.getName(),
                    before.stripTrailingZeros().toPlainString(), change.stripTrailingZeros().toPlainString());
        }

        product.setStockQuantity(after);
        InventoryTransaction saved = ledger.saveAndFlush(InventoryTransaction.builder()
                .product(product)
                .movementType(MovementType.ADJUSTMENT)
                .quantityChange(change)
                .stockBefore(before)
                .stockAfter(after)
                .reasonCode(reason)
                .reason(note != null ? note : reason.name())
                .actorId(actor.id())
                .build());

        log.info("inventory.adjusted product={} reason={} change={} before={} after={} actor={}",
                product.getId(), reason, change, before, after, actor.id());
        return mapper.mapOne(saved);
    }
}
