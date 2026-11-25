-- INVENTARIO 360 - Migración 0001: esquema inicial
-- Reglas: UUID como llave primaria, importes en centavos (INTEGER), cantidades REAL,
-- llaves foráneas compuestas (id, business_id) para impedir mezclar negocios.

CREATE TABLE businesses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  owner TEXT,
  phone TEXT,
  address TEXT,
  logo_path TEXT,
  currency TEXT NOT NULL DEFAULT 'MXN',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  last_folio INTEGER NOT NULL DEFAULT 0 CHECK (last_folio >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses (id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX ux_categories_id_business ON categories (id, business_id);
CREATE UNIQUE INDEX ux_categories_business_name ON categories (business_id, name COLLATE NOCASE);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses (id),
  category_id TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  barcode TEXT,
  internal_code TEXT,
  own_qr_code TEXT NOT NULL,
  cost_price INTEGER NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  sale_price INTEGER NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  unit TEXT NOT NULL DEFAULT 'piece' CHECK (unit IN ('piece', 'pack', 'box', 'kg', 'liter', 'meter')),
  image_path TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (category_id, business_id) REFERENCES categories (id, business_id)
);

CREATE UNIQUE INDEX ux_products_id_business ON products (id, business_id);
CREATE UNIQUE INDEX ux_products_business_qr ON products (business_id, own_qr_code);
CREATE UNIQUE INDEX ux_products_active_internal_code ON products (business_id, internal_code)
  WHERE internal_code IS NOT NULL AND status = 'active';
CREATE INDEX ix_products_business_status ON products (business_id, status);
CREATE INDEX ix_products_business_name ON products (business_id, name COLLATE NOCASE);
CREATE INDEX ix_products_business_category ON products (business_id, category_id);

CREATE TABLE product_barcodes (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  code TEXT NOT NULL CHECK (length(trim(code)) > 0),
  code_type TEXT NOT NULL DEFAULT 'OTHER'
    CHECK (code_type IN ('EAN13', 'EAN8', 'UPCA', 'UPCE', 'CODE128', 'CODE39', 'QR', 'INTERNAL', 'OTHER')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (product_id, business_id) REFERENCES products (id, business_id)
);

CREATE UNIQUE INDEX ux_barcodes_active_code ON product_barcodes (business_id, code) WHERE status = 'active';
CREATE INDEX ix_barcodes_product ON product_barcodes (business_id, product_id);

-- Estructura preparada para variantes (talla, color, modelo) en una versión posterior.
CREATE TABLE product_variants (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT,
  attributes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (product_id, business_id) REFERENCES products (id, business_id)
);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses (id),
  folio TEXT NOT NULL,
  client_request_id TEXT,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'transfer', 'card', 'other', 'mixed')),
  amount_received INTEGER NOT NULL DEFAULT 0 CHECK (amount_received >= 0),
  change_amount INTEGER NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
  cancellation_reason TEXT,
  cancelled_at TEXT,
  notes TEXT,
  sale_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX ux_sales_id_business ON sales (id, business_id);
CREATE UNIQUE INDEX ux_sales_business_folio ON sales (business_id, folio);
CREATE UNIQUE INDEX ux_sales_business_request ON sales (business_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX ix_sales_business_date ON sales (business_id, sale_date);
CREATE INDEX ix_sales_business_status ON sales (business_id, status, sale_date);

CREATE TABLE sale_details (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT,
  unit TEXT NOT NULL DEFAULT 'piece',
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  cost_total INTEGER NOT NULL DEFAULT 0 CHECK (cost_total >= 0),
  FOREIGN KEY (sale_id, business_id) REFERENCES sales (id, business_id),
  FOREIGN KEY (product_id, business_id) REFERENCES products (id, business_id)
);

CREATE INDEX ix_sale_details_sale ON sale_details (business_id, sale_id);
CREATE INDEX ix_sale_details_product ON sale_details (business_id, product_id);

CREATE TABLE sale_payments (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'transfer', 'card', 'other')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (sale_id, business_id) REFERENCES sales (id, business_id)
);

CREATE INDEX ix_sale_payments_sale ON sale_payments (business_id, sale_id);

CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'initial_stock', 'purchase_in', 'manual_in', 'manual_out', 'sale_out',
    'return_in', 'adjustment_in', 'adjustment_out', 'sale_cancel_reversal')),
  quantity REAL NOT NULL CHECK (quantity <> 0),
  previous_stock REAL NOT NULL,
  resulting_stock REAL NOT NULL,
  reference_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (product_id, business_id) REFERENCES products (id, business_id)
);

CREATE INDEX ix_movements_product ON inventory_movements (business_id, product_id, created_at);
CREATE INDEX ix_movements_business_date ON inventory_movements (business_id, created_at);
CREATE INDEX ix_movements_reference ON inventory_movements (reference_id);

CREATE TABLE app_settings (
  id TEXT PRIMARY KEY,
  business_id TEXT REFERENCES businesses (id),
  setting_key TEXT NOT NULL,
  setting_value TEXT,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX ux_settings_scope_key ON app_settings (COALESCE(business_id, ''), setting_key);

CREATE TABLE maintenance_flags (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- El historial de inventario es inmutable: solo puede borrarse en mantenimiento controlado
-- (eliminación de negocio DEMO o restauración de respaldo).
CREATE TRIGGER trg_movements_no_update
BEFORE UPDATE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'El historial de inventario no se puede modificar');
END;

CREATE TRIGGER trg_movements_no_delete
BEFORE DELETE ON inventory_movements
WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE key = 'allow_history_delete' AND value = '1')
BEGIN
  SELECT RAISE(ABORT, 'El historial de inventario no se puede eliminar');
END;

-- Ninguna existencia cambia sin su movimiento correspondiente (el movimiento se inserta primero).
CREATE TRIGGER trg_products_stock_requires_movement
BEFORE UPDATE OF stock ON products
WHEN NEW.stock IS NOT OLD.stock AND NOT EXISTS (
  SELECT 1 FROM (
    SELECT previous_stock, resulting_stock FROM inventory_movements
    WHERE product_id = NEW.id AND business_id = NEW.business_id
    ORDER BY rowid DESC LIMIT 1
  ) WHERE previous_stock = OLD.stock AND resulting_stock = NEW.stock
)
BEGIN
  SELECT RAISE(ABORT, 'La existencia no puede cambiar sin un movimiento de inventario');
END;

-- Las ventas conservan sus importes originales; solo cambia el estado al cancelarse.
CREATE TRIGGER trg_sales_immutable_amounts
BEFORE UPDATE OF business_id, folio, subtotal, discount, total, payment_method, amount_received, change_amount, sale_date ON sales
BEGIN
  SELECT RAISE(ABORT, 'Los importes de una venta no se pueden modificar');
END;

CREATE TRIGGER trg_sales_no_delete
BEFORE DELETE ON sales
WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE key = 'allow_history_delete' AND value = '1')
BEGIN
  SELECT RAISE(ABORT, 'Las ventas no se pueden eliminar; utiliza la cancelación');
END;

CREATE TRIGGER trg_sale_details_no_update
BEFORE UPDATE ON sale_details
BEGIN
  SELECT RAISE(ABORT, 'El detalle de una venta no se puede modificar');
END;

CREATE TRIGGER trg_sale_details_no_delete
BEFORE DELETE ON sale_details
WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE key = 'allow_history_delete' AND value = '1')
BEGIN
  SELECT RAISE(ABORT, 'El detalle de una venta no se puede eliminar');
END;
