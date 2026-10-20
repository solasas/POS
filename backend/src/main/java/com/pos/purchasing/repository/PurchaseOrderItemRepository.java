package com.pos.purchasing.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import com.pos.purchasing.entity.PurchaseOrderItem;

import jakarta.persistence.LockModeType;

public interface PurchaseOrderItemRepository extends JpaRepository<PurchaseOrderItem, UUID> {

    /** Row-locks all lines of an order in a fixed (id) order. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from PurchaseOrderItem i join fetch i.product where i.purchaseOrder.id = :orderId order by i.id")
    List<PurchaseOrderItem> findAllByOrderIdForUpdate(UUID orderId);
}
