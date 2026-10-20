package com.pos.purchasing.repository;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import com.pos.purchasing.entity.PurchaseOrder;

import jakarta.persistence.LockModeType;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, UUID>, JpaSpecificationExecutor<PurchaseOrder> {

    @Override
    @EntityGraph(attributePaths = "supplier")
    Page<PurchaseOrder> findAll(Specification<PurchaseOrder> spec, Pageable pageable);

    @EntityGraph(attributePaths = {"supplier", "items"})
    @Query("select p from PurchaseOrder p where p.id = :id")
    Optional<PurchaseOrder> findDetailedById(UUID id);

    /**
     * Row-locks the order ({@code SELECT ... FOR UPDATE}). Every state change and every receipt takes
     * this lock first, so approving, cancelling and receiving the same order are serialised.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from PurchaseOrder p where p.id = :id")
    Optional<PurchaseOrder> findByIdForUpdate(UUID id);

    long countByStatusIn(java.util.Collection<com.pos.purchasing.entity.PurchaseOrderStatus> statuses);

    /** Orders still awaiting goods, soonest expected delivery first (undated orders last). */
    @Query("select p from PurchaseOrder p join fetch p.supplier where p.status in :statuses "
            + "order by case when p.expectedDeliveryDate is null then 1 else 0 end, p.expectedDeliveryDate asc, p.createdAt asc")
    java.util.List<PurchaseOrder> findAwaitingGoods(
            java.util.Collection<com.pos.purchasing.entity.PurchaseOrderStatus> statuses, Pageable pageable);

    @Query(value = "select nextval('purchase_order_number_seq')", nativeQuery = true)
    long nextPoSequence();
}
