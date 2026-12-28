-- Deleting a product or category hides it everywhere in the app. The row itself stays because past
-- sales and the append-only stock ledger refer to it.
ALTER TABLE products ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE categories ADD COLUMN deleted_at TIMESTAMPTZ;

-- a deleted product can never be sellable
ALTER TABLE products ADD CONSTRAINT chk_products_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active);

-- barcodes and category names can be used again once their previous owner is deleted
ALTER TABLE products DROP CONSTRAINT uq_products_barcode;
CREATE UNIQUE INDEX uq_products_barcode_live ON products (barcode) WHERE deleted_at IS NULL;
DROP INDEX uq_categories_name_lower;
CREATE UNIQUE INDEX uq_categories_name_lower_live ON categories (lower(name)) WHERE deleted_at IS NULL;
