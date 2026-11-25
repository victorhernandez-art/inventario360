-- INVENTARIO 360 - Migración 0003: dependencia o área del cliente para filtrado rápido.

ALTER TABLE customers ADD COLUMN department TEXT;
CREATE INDEX ix_customers_business_department ON customers (business_id, department COLLATE NOCASE);

