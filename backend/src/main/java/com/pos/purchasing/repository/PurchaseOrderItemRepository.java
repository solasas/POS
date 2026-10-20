package com.pos.purchasing.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import com.pos.purchasing.entity.PurchaseOrderItem;

import jakarta.persistence.LockModeType;

public interface PurchaseOrderItemRepository extends JpaRepository<PurchaseOrderItem, UUID> {

    /** Approved-but-not-received quantity per product: [product id, outstanding quantity]. */
    @Query("select i.product.id, sum(i.orderedQuantity - i.receivedQuantity) from PurchaseOrderItem i "
            + "where i.purchaseOrder.status in (com.pos.purchasing.entity.PurchaseOrderStatus.APPROVED, "
            + "com.pos.purchasing.entity.PurchaseOrderStatus.PARTIALLY_RECEIVED) and i.product.id in :productIds "
            + "group by i.product.id")
    List<Object[]> outstandingByProduct(java.util.Collection<UUID> productIds);

    /** Row-locks all lines of an order in a fixed (id) order. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from PurchaseOrderItem i join fetch i.product where i.purchaseOrder.id = :orderId order by i.id")
    List<PurchaseOrderItem> findAllByOrderIdForUpdate(UUID orderId);
}
