-- Milestone 3: suppliers, purchase orders, goods receiving, richer inventory ledger.
-- Additive only: no existing row is modified (the ledger is append-only).

-- ---- suppliers -------------------------------------------------------------------------
CREATE TABLE suppliers (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code           VARCHAR(20)  NOT NULL,
    name           VARCHAR(200) NOT NULL,
    contact_person VARCHAR(120) NOT NULL,
    phone          VARCHAR(25)  NOT NULL,
    email          VARCHAR(254) NOT NULL,
    address        VARCHAR(500) NOT NULL,
    tax_number     VARCHAR(40),
    notes          VARCHAR(1000),
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT uq_suppliers_code UNIQUE (code),
    CONSTRAINT chk_suppliers_code_upper CHECK (code = upper(code)),
    CONSTRAINT chk_suppliers_email_lower CHECK (email = lower(email))
);
CREATE INDEX idx_suppliers_is_active ON suppliers (is_active);
CREATE INDEX idx_suppliers_name_trgm ON suppliers USING gin (lower(name) gin_trgm_ops);

-- ---- purchase orders ---------------------------------------------------------------------
CREATE SEQUENCE purchase_order_number_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE goods_receipt_number_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE purchase_orders (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_number              VARCHAR(40)    NOT NULL,
    supplier_id            UUID           NOT NULL,
    status                 VARCHAR(20)    NOT NULL DEFAULT 'DRAFT',
    order_date             DATE           NOT NULL DEFAULT current_date,
    expected_delivery_date DATE,
    notes                  VARCHAR(1000),
    subtotal               NUMERIC(14, 2) NOT NULL DEFAULT 0,
    discount_total         NUMERIC(14, 2) NOT NULL DEFAULT 0,
    tax_total              NUMERIC(14, 2) NOT NULL DEFAULT 0,
    grand_total            NUMERIC(14, 2) NOT NULL DEFAULT 0,
    created_by             UUID           NOT NULL,
    created_by_name        VARCHAR(255)   NOT NULL,
    approved_by            UUID,
    approved_by_name       VARCHAR(255),
    approved_at            TIMESTAMPTZ,
    cancelled_by           UUID,
    cancelled_by_name      VARCHAR(255),
    cancelled_at           TIMESTAMPTZ,
    cancel_reason          VARCHAR(500),
    created_at             TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ    NOT NULL DEFAULT now(),

    CONSTRAINT uq_purchase_orders_number UNIQUE (po_number),
    CONSTRAINT fk_purchase_orders_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
    CONSTRAINT chk_purchase_orders_status
        CHECK (status IN ('DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
    CONSTRAINT chk_purchase_orders_amounts
        CHECK (subtotal >= 0 AND discount_total >= 0 AND tax_total >= 0 AND grand_total >= 0),
    CONSTRAINT chk_purchase_orders_approval
        CHECK (status IN ('DRAFT', 'CANCELLED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
    CONSTRAINT chk_purchase_orders_cancellation
        CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL))
);
CREATE INDEX idx_purchase_orders_supplier_id ON purchase_orders (supplier_id);
CREATE INDEX idx_purchase_orders_status ON purchase_orders (status);
CREATE INDEX idx_purchase_orders_created_at ON purchase_orders (created_at DESC);

CREATE TABLE purchase_order_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID           NOT NULL,
    line_number       INTEGER        NOT NULL,
    product_id        UUID           NOT NULL,
    product_name      VARCHAR(255)   NOT NULL,
    product_sku       VARCHAR(64)    NOT NULL,
    unit              VARCHAR(16)    NOT NULL,
    ordered_quantity  NUMERIC(12, 3) NOT NULL,
    unit_cost         NUMERIC(12, 2) NOT NULL,
    discount_amount   NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tax_rate          NUMERIC(7, 4)  NOT NULL DEFAULT 0,
    tax_amount        NUMERIC(12, 2) NOT NULL DEFAULT 0,
    line_total        NUMERIC(14, 2) NOT NULL,
    -- cumulative ACCEPTED quantity across all receipts; outstanding = ordered - received
    received_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0,

    CONSTRAINT fk_po_items_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id),
    CONSTRAINT fk_po_items_product FOREIGN KEY (product_id) REFERENCES products (id),
    CONSTRAINT uq_po_items_product UNIQUE (purchase_order_id, product_id),
    CONSTRAINT uq_po_items_line UNIQUE (purchase_order_id, line_number),
    CONSTRAINT chk_po_items_quantity_positive CHECK (ordered_quantity > 0),
    CONSTRAINT chk_po_items_cost_positive CHECK (unit_cost > 0),
    CONSTRAINT chk_po_items_amounts CHECK (discount_amount >= 0 AND tax_amount >= 0 AND line_total >= 0),
    CONSTRAINT chk_po_items_received_range CHECK (received_quantity >= 0 AND received_quantity <= ordered_quantity)
);
CREATE INDEX idx_po_items_po_id ON purchase_order_items (purchase_order_id);
CREATE INDEX idx_po_items_product_id ON purchase_order_items (product_id);

-- ---- goods receipts (immutable) ------------------------------------------------------------
CREATE TABLE goods_receipts (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number       VARCHAR(40)  NOT NULL,
    purchase_order_id    UUID         NOT NULL,
    supplier_id          UUID         NOT NULL,
    received_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    received_by          UUID         NOT NULL,
    received_by_name     VARCHAR(255) NOT NULL,
    delivery_note_number VARCHAR(60),
    notes                VARCHAR(1000),
    status               VARCHAR(16)  NOT NULL DEFAULT 'CONFIRMED',
    idempotency_key      VARCHAR(64),
    request_hash         VARCHAR(64),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT uq_goods_receipts_number UNIQUE (receipt_number),
    CONSTRAINT fk_goods_receipts_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id),
    CONSTRAINT fk_goods_receipts_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
    CONSTRAINT chk_goods_receipts_status CHECK (status IN ('CONFIRMED'))
);
CREATE UNIQUE INDEX uq_goods_receipts_idempotency_key ON goods_receipts (idempotency_key)
    WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_goods_receipts_po_id ON goods_receipts (purchase_order_id);
CREATE INDEX idx_goods_receipts_received_at ON goods_receipts (received_at DESC);

CREATE TABLE goods_receipt_items (
    id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    goods_receipt_id           UUID           NOT NULL,
    purchase_order_item_id     UUID           NOT NULL,
    product_id                 UUID           NOT NULL,
    product_name               VARCHAR(255)   NOT NULL,
    product_sku                VARCHAR(64)    NOT NULL,
    ordered_quantity           NUMERIC(12, 3) NOT NULL,
    previously_received_quantity NUMERIC(12, 3) NOT NULL,
    delivered_quantity         NUMERIC(12, 3) NOT NULL,
    accepted_quantity          NUMERIC(12, 3) NOT NULL,
    rejected_quantity          NUMERIC(12, 3) NOT NULL,
    unit_cost                  NUMERIC(12, 2) NOT NULL,
    discrepancy_reason         VARCHAR(500),

    CONSTRAINT fk_gr_items_receipt FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipts (id),
    CONSTRAINT fk_gr_items_po_item FOREIGN KEY (purchase_order_item_id) REFERENCES purchase_order_items (id),
    CONSTRAINT fk_gr_items_product FOREIGN KEY (product_id) REFERENCES products (id),
    CONSTRAINT uq_gr_items_receipt_po_item UNIQUE (goods_receipt_id, purchase_order_item_id),
    CONSTRAINT chk_gr_items_non_negative
        CHECK (delivered_quantity >= 0 AND accepted_quantity >= 0 AND rejected_quantity >= 0),
    -- nothing delivered may go unaccounted for: every unit is either accepted or rejected
    CONSTRAINT chk_gr_items_balance CHECK (delivered_quantity = accepted_quantity + rejected_quantity),
    CONSTRAINT chk_gr_items_rejection_explained
        CHECK (rejected_quantity = 0 OR (discrepancy_reason IS NOT NULL AND length(trim(discrepancy_reason)) > 0))
);
CREATE INDEX idx_gr_items_receipt_id ON goods_receipt_items (goods_receipt_id);
CREATE INDEX idx_gr_items_product_id ON goods_receipt_items (product_id);

-- ---- ledger integration -------------------------------------------------------------------
ALTER TABLE inventory_transactions
    ALTER COLUMN movement_type TYPE VARCHAR(24),
    ADD COLUMN goods_receipt_id  UUID,
    ADD COLUMN purchase_order_id UUID,
    ADD COLUMN reason_code       VARCHAR(24),
    -- human-readable reference (MV-000123); existing rows are numbered by the identity backfill
    ADD COLUMN movement_no       BIGINT GENERATED ALWAYS AS IDENTITY;

ALTER TABLE inventory_transactions
    ADD CONSTRAINT fk_inventory_tx_goods_receipt FOREIGN KEY (goods_receipt_id) REFERENCES goods_receipts (id),
    ADD CONSTRAINT fk_inventory_tx_purchase_order FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id),
    ADD CONSTRAINT uq_inventory_tx_movement_no UNIQUE (movement_no);

ALTER TABLE inventory_transactions DROP CONSTRAINT chk_inventory_tx_type;
ALTER TABLE inventory_transactions
    ADD CONSTRAINT chk_inventory_tx_type CHECK (movement_type IN ('SALE', 'ADJUSTMENT', 'PURCHASE_RECEIPT')),
    -- a purchase receipt is always a positive movement linked to its receipt and order; nothing else is
    ADD CONSTRAINT chk_inventory_tx_receipt_link CHECK (
        (movement_type = 'PURCHASE_RECEIPT') = (goods_receipt_id IS NOT NULL)),
    ADD CONSTRAINT chk_inventory_tx_receipt_order CHECK (
        movement_type <> 'PURCHASE_RECEIPT' OR purchase_order_id IS NOT NULL),
    ADD CONSTRAINT chk_inventory_tx_receipt_positive CHECK (
        movement_type <> 'PURCHASE_RECEIPT' OR quantity_change > 0),
    ADD CONSTRAINT chk_inventory_tx_reason_code CHECK (
        reason_code IS NULL OR reason_code IN ('DAMAGED', 'EXPIRED', 'LOST', 'FOUND', 'COUNT_CORRECTION', 'OTHER'));

CREATE INDEX idx_inventory_tx_type_created ON inventory_transactions (movement_type, created_at DESC);
CREATE INDEX idx_inventory_tx_created ON inventory_transactions (created_at DESC);
CREATE INDEX idx_inventory_tx_goods_receipt ON inventory_transactions (goods_receipt_id);
CREATE INDEX idx_inventory_tx_purchase_order ON inventory_transactions (purchase_order_id);

-- ---- immutability / state guards -------------------------------------------------------------
CREATE TRIGGER trg_goods_receipts_immutable
    BEFORE UPDATE OR DELETE ON goods_receipts
    FOR EACH ROW EXECUTE FUNCTION forbid_row_change();
CREATE TRIGGER trg_goods_receipt_items_immutable
    BEFORE UPDATE OR DELETE ON goods_receipt_items
    FOR EACH ROW EXECUTE FUNCTION forbid_row_change();
CREATE TRIGGER trg_purchase_orders_no_delete
    BEFORE DELETE ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION forbid_row_change();
CREATE TRIGGER trg_suppliers_no_delete
    BEFORE DELETE ON suppliers
    FOR EACH ROW EXECUTE FUNCTION forbid_row_change();

-- Once an order leaves DRAFT its commercial terms are frozen: the supplier, totals, and every
-- item's product, quantity and cost. Only received_quantity may change (by receiving goods).
CREATE FUNCTION guard_purchase_order_terms() RETURNS trigger AS $$
BEGIN
    IF OLD.status <> 'DRAFT' AND (
           NEW.supplier_id    IS DISTINCT FROM OLD.supplier_id
        OR NEW.subtotal       IS DISTINCT FROM OLD.subtotal
        OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
        OR NEW.tax_total      IS DISTINCT FROM OLD.tax_total
        OR NEW.grand_total    IS DISTINCT FROM OLD.grand_total
        OR NEW.po_number      IS DISTINCT FROM OLD.po_number) THEN
        RAISE EXCEPTION 'purchase order % is no longer a draft; its terms cannot change', OLD.po_number
            USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_purchase_orders_terms
    BEFORE UPDATE ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION guard_purchase_order_terms();

CREATE FUNCTION guard_purchase_order_items() RETURNS trigger AS $$
DECLARE
    parent_status VARCHAR(20);
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT status INTO parent_status FROM purchase_orders WHERE id = OLD.purchase_order_id;
        IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
            RAISE EXCEPTION 'items can only be removed from a draft purchase order'
                USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN OLD;
    END IF;

    SELECT status INTO parent_status FROM purchase_orders WHERE id = NEW.purchase_order_id;

    IF TG_OP = 'INSERT' THEN
        IF parent_status <> 'DRAFT' THEN
            RAISE EXCEPTION 'items can only be added to a draft purchase order'
                USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE: outside DRAFT only received_quantity may change
    IF parent_status <> 'DRAFT' AND (
           NEW.product_id       IS DISTINCT FROM OLD.product_id
        OR NEW.ordered_quantity IS DISTINCT FROM OLD.ordered_quantity
        OR NEW.unit_cost        IS DISTINCT FROM OLD.unit_cost
        OR NEW.discount_amount  IS DISTINCT FROM OLD.discount_amount
        OR NEW.tax_rate         IS DISTINCT FROM OLD.tax_rate
        OR NEW.line_total       IS DISTINCT FROM OLD.line_total
        OR NEW.product_name     IS DISTINCT FROM OLD.product_name
        OR NEW.product_sku      IS DISTINCT FROM OLD.product_sku) THEN
        RAISE EXCEPTION 'order lines are frozen once the purchase order is approved'
            USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_purchase_order_items_guard
    BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items
    FOR EACH ROW EXECUTE FUNCTION guard_purchase_order_items();
