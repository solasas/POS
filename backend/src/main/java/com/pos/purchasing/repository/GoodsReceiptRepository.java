package com.pos.purchasing.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import com.pos.purchasing.entity.GoodsReceipt;

public interface GoodsReceiptRepository extends JpaRepository<GoodsReceipt, UUID> {

    boolean existsByPurchaseOrderId(UUID purchaseOrderId);

    long countByPurchaseOrderId(UUID purchaseOrderId);

    @EntityGraph(attributePaths = {"purchaseOrder", "supplier", "items"})
    @Query("select r from GoodsReceipt r where r.id = :id")
    Optional<GoodsReceipt> findDetailedById(UUID id);

    @EntityGraph(attributePaths = {"purchaseOrder", "supplier", "items"})
    @Query("select r from GoodsReceipt r where r.idempotencyKey = :key")
    Optional<GoodsReceipt> findDetailedByIdempotencyKey(String key);

    @EntityGraph(attributePaths = {"purchaseOrder", "supplier", "items"})
    @Query("select r from GoodsReceipt r where r.purchaseOrder.id = :purchaseOrderId order by r.receivedAt desc, r.id desc")
    List<GoodsReceipt> findAllDetailedByPurchaseOrderId(UUID purchaseOrderId);

    @Query("select r from GoodsReceipt r join fetch r.purchaseOrder join fetch r.supplier order by r.receivedAt desc, r.id desc")
    List<GoodsReceipt> findRecent(org.springframework.data.domain.Pageable pageable);

    @Query(value = "select nextval('goods_receipt_number_seq')", nativeQuery = true)
    long nextReceiptSequence();
}
