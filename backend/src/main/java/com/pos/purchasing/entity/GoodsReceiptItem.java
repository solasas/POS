package com.pos.purchasing.entity;

import java.math.BigDecimal;
import java.util.UUID;

import com.pos.catalog.entity.Product;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * What happened to one order line in one delivery. {@code delivered = accepted + rejected} always;
 * only accepted goods enter sellable stock.
 */
@Entity
@Table(name = "goods_receipt_items")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class GoodsReceiptItem {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(columnDefinition = "uuid", updatable = false, nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "goods_receipt_id", nullable = false, updatable = false)
    private GoodsReceipt goodsReceipt;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "purchase_order_item_id", nullable = false, updatable = false)
    private PurchaseOrderItem purchaseOrderItem;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "product_id", nullable = false, updatable = false)
    private Product product;

    @Column(name = "product_name", nullable = false, updatable = false)
    private String productName;

    @Column(name = "product_sku", nullable = false, updatable = false, length = 64)
    private String productSku;

    @Column(name = "ordered_quantity", nullable = false, updatable = false, precision = 12, scale = 3)
    private BigDecimal orderedQuantity;

    @Column(name = "previously_received_quantity", nullable = false, updatable = false, precision = 12, scale = 3)
    private BigDecimal previouslyReceivedQuantity;

    @Column(name = "delivered_quantity", nullable = false, updatable = false, precision = 12, scale = 3)
    private BigDecimal deliveredQuantity;

    @Column(name = "accepted_quantity", nullable = false, updatable = false, precision = 12, scale = 3)
    private BigDecimal acceptedQuantity;

    @Column(name = "rejected_quantity", nullable = false, updatable = false, precision = 12, scale = 3)
    private BigDecimal rejectedQuantity;

    @Column(name = "unit_cost", nullable = false, updatable = false, precision = 12, scale = 2)
    private BigDecimal unitCost;

    @Column(name = "discrepancy_reason", length = 500, updatable = false)
    private String discrepancyReason;
}
