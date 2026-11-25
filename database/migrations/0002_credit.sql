-- INVENTARIO 360 - Migración 0002: clientes, ventas a crédito y abonos.
-- El saldo de un cliente se calcula siempre: créditos de ventas vigentes - abonos vigentes.

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses (id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  phone TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX ux_customers_id_business ON customers (id, business_id);
CREATE INDEX ix_customers_business_name ON customers (business_id, name COLLATE NOCASE);

-- Parte de una venta que quedó a crédito (la venta conserva su total completo).
CREATE TABLE credit_sales (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (sale_id, business_id) REFERENCES sales (id, business_id),
  FOREIGN KEY (customer_id, business_id) REFERENCES customers (id, business_id)
);

CREATE UNIQUE INDEX ux_credit_sales_sale ON credit_sales (sale_id);
CREATE INDEX ix_credit_sales_customer ON credit_sales (business_id, customer_id, created_at);

CREATE TABLE customer_payments (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'transfer', 'card', 'other')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  void_reason TEXT,
  voided_at TEXT,
  client_request_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id, business_id) REFERENCES customers (id, business_id)
);

CREATE UNIQUE INDEX ux_customer_payments_request ON customer_payments (business_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX ix_customer_payments_customer ON customer_payments (business_id, customer_id, created_at);

CREATE TRIGGER trg_credit_sales_immutable
BEFORE UPDATE ON credit_sales
BEGIN
  SELECT RAISE(ABORT, 'El crédito de una venta no se puede modificar');
END;

CREATE TRIGGER trg_credit_sales_no_delete
BEFORE DELETE ON credit_sales
WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE key = 'allow_history_delete' AND value = '1')
BEGIN
  SELECT RAISE(ABORT, 'El crédito de una venta no se puede eliminar');
END;

-- Un abono nunca cambia de importe; solo puede anularse (queda en el historial).
CREATE TRIGGER trg_customer_payments_immutable
BEFORE UPDATE OF business_id, customer_id, amount, payment_method, created_at ON customer_payments
BEGIN
  SELECT RAISE(ABORT, 'Los importes de un abono no se pueden modificar');
END;

CREATE TRIGGER trg_customer_payments_no_delete
BEFORE DELETE ON customer_payments
WHEN NOT EXISTS (SELECT 1 FROM maintenance_flags WHERE key = 'allow_history_delete' AND value = '1')
BEGIN
  SELECT RAISE(ABORT, 'Los abonos no se pueden eliminar; utiliza la anulación');
END;

