-- INVENTARIO 360 - Migración 0004: datos bancarios del negocio para transferencias en comprobantes.

ALTER TABLE businesses ADD COLUMN bank_name TEXT;
ALTER TABLE businesses ADD COLUMN bank_account TEXT;
ALTER TABLE businesses ADD COLUMN bank_holder TEXT;

