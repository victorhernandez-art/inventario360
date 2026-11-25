import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { createBusiness } from '../src/services/business/businessService';
import { MIGRATIONS, splitStatements } from '../src/services/database/migrations';

describe('migraciones', () => {
  it('divide sentencias respetando triggers', () => {
    const stmts = splitStatements(MIGRATIONS[0].sql);
    const triggers = stmts.filter((s) => /^CREATE TRIGGER/i.test(s));
    expect(triggers.length).toBe(7);
    expect(stmts.every((s) => !s.includes('\n'))).toBe(true);
  });

  it('crea el esquema y es idempotente', async () => {
    const db = await createTestDb();
    const { runMigrations } = await import('../src/services/database/migrations');
    expect(await runMigrations(db)).toBe(3);
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'");
    const names = tables.map((t) => t.name);
    for (const t of ['businesses', 'categories', 'products', 'product_barcodes', 'sales', 'sale_details', 'sale_payments', 'inventory_movements', 'app_settings', 'customers', 'credit_sales', 'customer_payments', 'schema_migrations']) {
      expect(names).toContain(t);
    }
    const fk = await db.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fk?.foreign_keys).toBe(1);
  });

  it('actualiza una base existente (v1) con datos sin perderlos', async () => {
    const { createDatabase } = await import('../src/services/database/types');
    const { createNodeDriver } = await import('./helpers/testDb');
    const { runMigrations: run } = await import('../src/services/database/migrations');
    const db = createDatabase(createNodeDriver());
    expect(await run(db, [MIGRATIONS[0]])).toBe(1);
    const b = await createBusiness(db, { name: 'Negocio con historial' });
    expect(await run(db)).toBe(3);
    const row = await db.get<{ name: string }>('SELECT name FROM businesses WHERE id = ?', [b.id]);
    expect(row?.name).toBe('Negocio con historial');
    expect((await db.all("SELECT name FROM sqlite_master WHERE name IN ('customers','credit_sales','customer_payments')")).length).toBe(3);
  });
  it('crea un negocio', async () => {
    const db = await createTestDb();
    const b = await createBusiness(db, { name: 'Mi Papelería' });
    expect(b.currency).toBe('MXN');
    expect(b.status).toBe('active');
  });
});
