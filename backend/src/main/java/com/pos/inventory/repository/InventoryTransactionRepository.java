package com.pos.inventory.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

import com.pos.inventory.entity.InventoryTransaction;

public interface InventoryTransactionRepository
        extends JpaRepository<InventoryTransaction, UUID>, JpaSpecificationExecutor<InventoryTransaction> {

    List<InventoryTransaction> findAllBySaleIdOrderByCreatedAtAsc(UUID saleId);

    List<InventoryTransaction> findAllByGoodsReceiptIdOrderByCreatedAtAsc(UUID goodsReceiptId);

    @Override
    @EntityGraph(attributePaths = "product")
    Page<InventoryTransaction> findAll(Specification<InventoryTransaction> spec, Pageable pageable);

    @EntityGraph(attributePaths = "product")
    @Query("select t from InventoryTransaction t where t.id = :id")
    Optional<InventoryTransaction> findDetailedById(UUID id);

    @EntityGraph(attributePaths = "product")
    List<InventoryTransaction> findTop8ByOrderByCreatedAtDescIdDesc();

    /** Newest movement per product: [product id, movement type, quantity change, created at, movement no]. */
    @Query(value = "select distinct on (product_id) product_id, movement_type, quantity_change, created_at, movement_no "
            + "from inventory_transactions where product_id in (:productIds) "
            + "order by product_id, created_at desc, id desc", nativeQuery = true)
    List<Object[]> findLatestPerProduct(java.util.Collection<UUID> productIds);
}
