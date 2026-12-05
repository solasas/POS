-- Simplification: purchasing (suppliers, purchase orders, goods receipts) is no longer part of the app.
-- Its tables are left in place untouched so the history they hold is not destroyed.

-- ---- SKU is removed: products are identified by name and barcode -------------------------------
DROP INDEX IF EXISTS uq_products_sku_upper;
ALTER TABLE products DROP COLUMN sku;
ALTER TABLE sale_items DROP COLUMN product_sku;

-- ---- deliveries are now recorded as a "RECEIVED" stock adjustment ------------------------------
ALTER TABLE inventory_transactions DROP CONSTRAINT chk_inventory_tx_reason_code;
ALTER TABLE inventory_transactions ADD CONSTRAINT chk_inventory_tx_reason_code CHECK (
    reason_code IS NULL OR reason_code IN ('DAMAGED', 'EXPIRED', 'LOST', 'FOUND', 'RECEIVED', 'COUNT_CORRECTION', 'OTHER'));

-- ---- stock never goes below zero ----------------------------------------------------------------
-- Bring any negative balance back to zero through the ledger, so stock still equals the sum of its
-- movements, and attribute it to the last person who moved that product's stock.
INSERT INTO inventory_transactions (product_id, movement_type, quantity_change, stock_before, stock_after,
                                    reason, reason_code, actor_id)
SELECT p.id, 'ADJUSTMENT', -p.stock_quantity, p.stock_quantity, 0,
       'Reset to 0: stock can no longer go below zero', 'COUNT_CORRECTION',
       COALESCE((SELECT t.actor_id FROM inventory_transactions t
                 WHERE t.product_id = p.id ORDER BY t.created_at DESC LIMIT 1),
                (SELECT u.id FROM users u ORDER BY u.created_at LIMIT 1))
FROM products p
WHERE p.stock_quantity < 0;

UPDATE products SET stock_quantity = 0 WHERE stock_quantity < 0;

ALTER TABLE products ADD CONSTRAINT chk_products_stock_quantity_non_negative CHECK (stock_quantity >= 0);
