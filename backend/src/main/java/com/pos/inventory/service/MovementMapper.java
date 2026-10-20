package com.pos.inventory.service;

import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import com.pos.auth.entity.User;
import com.pos.auth.repository.UserRepository;
import com.pos.inventory.dto.InventoryMovementResponse;
import com.pos.inventory.dto.InventoryMovementResponse.ActorRef;
import com.pos.inventory.dto.InventoryMovementResponse.ProductRef;
import com.pos.inventory.dto.InventoryMovementResponse.Related;
import com.pos.inventory.entity.InventoryTransaction;
import com.pos.inventory.entity.MovementType;
import com.pos.purchasing.entity.GoodsReceipt;
import com.pos.purchasing.entity.PurchaseOrder;
import com.pos.purchasing.repository.GoodsReceiptRepository;
import com.pos.purchasing.repository.PurchaseOrderRepository;
import com.pos.sales.entity.Sale;
import com.pos.sales.repository.SaleRepository;

import lombok.RequiredArgsConstructor;

/** Turns ledger rows into responses, resolving related document numbers and actor names in batches. */
@Component
@RequiredArgsConstructor
class MovementMapper {

    private final SaleRepository saleRepository;
    private final GoodsReceiptRepository receiptRepository;
    private final PurchaseOrderRepository orderRepository;
    private final UserRepository userRepository;

    List<InventoryMovementResponse> map(Collection<InventoryTransaction> rows) {
        Set<UUID> saleIds = new HashSet<>();
        Set<UUID> receiptIds = new HashSet<>();
        Set<UUID> orderIds = new HashSet<>();
        Set<UUID> actorIds = new HashSet<>();
        for (InventoryTransaction t : rows) {
            if (t.getSaleId() != null) saleIds.add(t.getSaleId());
            if (t.getGoodsReceiptId() != null) receiptIds.add(t.getGoodsReceiptId());
            if (t.getPurchaseOrderId() != null) orderIds.add(t.getPurchaseOrderId());
            actorIds.add(t.getActorId());
        }
        Map<UUID, String> saleNumbers = saleRepository.findAllById(saleIds).stream()
                .collect(Collectors.toMap(Sale::getId, Sale::getSaleNumber));
        Map<UUID, String> receiptNumbers = receiptRepository.findAllById(receiptIds).stream()
                .collect(Collectors.toMap(GoodsReceipt::getId, GoodsReceipt::getReceiptNumber));
        Map<UUID, String> orderNumbers = orderRepository.findAllById(orderIds).stream()
                .collect(Collectors.toMap(PurchaseOrder::getId, PurchaseOrder::getPoNumber));
        Map<UUID, String> actorNames = new HashMap<>(userRepository.findAllById(actorIds).stream()
                .collect(Collectors.toMap(User::getId, User::getName)));

        return rows.stream().map(t -> {
            Related related;
            if (t.getMovementType() == MovementType.SALE) {
                related = new Related("SALE", t.getSaleId(), saleNumbers.get(t.getSaleId()));
            } else if (t.getMovementType() == MovementType.PURCHASE_RECEIPT) {
                related = new Related("GOODS_RECEIPT", t.getGoodsReceiptId(), receiptNumbers.get(t.getGoodsReceiptId()));
            } else {
                related = new Related("ADJUSTMENT", t.getId(), InventoryMovementResponse.referenceFor(t.getMovementNo()));
            }
            return new InventoryMovementResponse(
                    t.getId(),
                    t.getMovementNo(),
                    InventoryMovementResponse.referenceFor(t.getMovementNo()),
                    t.getCreatedAt(),
                    new ProductRef(t.getProduct().getId(), t.getProduct().getName(), t.getProduct().getSku(),
                            t.getProduct().getUnit().name()),
                    t.getMovementType(),
                    t.getQuantityChange(),
                    t.getStockBefore(),
                    t.getStockAfter(),
                    t.getReasonCode(),
                    t.getReason(),
                    related,
                    t.getPurchaseOrderId() == null ? null : orderNumbers.get(t.getPurchaseOrderId()),
                    new ActorRef(t.getActorId(), actorNames.getOrDefault(t.getActorId(), "Unknown user")));
        }).toList();
    }

    InventoryMovementResponse mapOne(InventoryTransaction row) {
        return map(List.of(row)).get(0);
    }
}
