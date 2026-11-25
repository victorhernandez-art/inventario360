import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { seedBusiness, seedProduct } from './helpers/fixtures';
import {
  adjustStock,
  applyMovement,
  getStockAlerts,
  listMovements,
  registerMovement,
} from '../src/services/inventory/inventoryService';
import { getProduct } from '../src/services/products/productService';
import { saveBusinessSettings } from '../src/services/settings/settingsService';

describe('inventario', () => {
  it('registra entradas y salidas con existencia anterior y resultante', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { stock: 10 });
    const e = await registerMovement(db, biz.id, { productId: p.id, type: 'purchase_in', quantity: 5, notes: 'Compra a proveedor' });
    expect(e).toMatchObject({ previous_stock: 10, resulting_stock: 15, quantity: 5 });
    const s = await registerMovement(db, biz.id, { productId: p.id, type: 'manual_out', quantity: 3 });
    expect(s).toMatchObject({ previous_stock: 15, resulting_stock: 12, quantity: -3 });
    const r = await registerMovement(db, biz.id, { productId: p.id, type: 'return_in', quantity: 1 });
    expect(r.resulting_stock).toBe(13);
    expect((await getProduct(db, biz.id, p.id)).stock).toBe(13);
    const history = await listMovements(db, biz.id, { productId: p.id });
    expect(history.map((m) => m.movement_type)).toEqual(['return_in', 'manual_out', 'purchase_in', 'initial_stock']);
  });

  it('impide stock negativo por defecto y lo permite si se configura', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { stock: 2 });
    await expect(registerMovement(db, biz.id, { productId: p.id, type: 'manual_out', quantity: 3 })).rejects.toThrow(/insuficiente/);
    expect((await getProduct(db, biz.id, p.id)).stock).toBe(2);
    await saveBusinessSettings(db, biz.id, { allow_negative_stock: true });
    const m = await registerMovement(db, biz.id, { productId: p.id, type: 'manual_out', quantity: 3 });
    expect(m.resulting_stock).toBe(-1);
  });

  it('ajusta por conteo físico generando ajuste positivo o negativo', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { stock: 10 });
    const down = await adjustStock(db, biz.id, p.id, 7, 'Merma');
    expect(down).toMatchObject({ movement_type: 'adjustment_out', quantity: -3, resulting_stock: 7 });
    const up = await adjustStock(db, biz.id, p.id, 9);
    expect(up).toMatchObject({ movement_type: 'adjustment_in', quantity: 2, resulting_stock: 9 });
    await expect(adjustStock(db, biz.id, p.id, 9)).rejects.toThrow(/igual/);
  });

  it('valida cantidades según la unidad de medida', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const pza = await seedProduct(db, biz.id, { stock: 1 });
    const kg = await seedProduct(db, biz.id, { stock: 1, unit: 'kg' });
    await expect(registerMovement(db, biz.id, { productId: pza.id, type: 'manual_in', quantity: 1.5 })).rejects.toThrow(/enteras|entera/);
    await expect(registerMovement(db, biz.id, { productId: pza.id, type: 'manual_in', quantity: 0 })).rejects.toThrow(/mayor a cero/);
    const m = await registerMovement(db, biz.id, { productId: kg.id, type: 'manual_in', quantity: 0.25 });
    expect(m.resulting_stock).toBe(1.25);
  });

  it('calcula alertas de stock bajo, agotado, próximo a agotarse y sin movimiento', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    await seedProduct(db, biz.id, { name: 'Normal', stock: 50, min_stock: 5 });
    await seedProduct(db, biz.id, { name: 'Bajo', stock: 3, min_stock: 5 });
    await seedProduct(db, biz.id, { name: 'Agotado', stock: 0, min_stock: 5 });
    await seedProduct(db, biz.id, { name: 'Cerca', stock: 7, min_stock: 5 });
    const alerts = await getStockAlerts(db, biz.id);
    expect(alerts.low.map((p) => p.name)).toEqual(['Bajo']);
    expect(alerts.out.map((p) => p.name)).toEqual(['Agotado']);
    expect(alerts.near.map((p) => p.name)).toEqual(['Cerca']);
    expect(alerts.noMovement).toHaveLength(0);
    const future = await getStockAlerts(db, biz.id, new Date(Date.now() + 60 * 86_400_000));
    expect(future.noMovement.length).toBe(4);
  });

  it('filtra el historial por periodo', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { stock: 4 });
    const now = Date.now();
    const yes = await listMovements(db, biz.id, {
      productId: p.id,
      range: { from: new Date(now - 3600_000).toISOString(), to: new Date(now + 3600_000).toISOString() },
    });
    expect(yes).toHaveLength(1);
    const no = await listMovements(db, biz.id, {
      productId: p.id,
      range: { from: '2001-01-01T00:00:00.000Z', to: '2001-01-02T00:00:00.000Z' },
    });
    expect(no).toHaveLength(0);
  });

  it('la base de datos impide cambiar existencias sin movimiento y alterar el historial', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { stock: 4 });
    await expect(db.run('UPDATE products SET stock = 99 WHERE id = ?', [p.id])).rejects.toThrow(/sin un movimiento/);
    await expect(db.run('UPDATE inventory_movements SET quantity = 50 WHERE product_id = ?', [p.id])).rejects.toThrow(/no se puede modificar/);
    await expect(db.run('DELETE FROM inventory_movements WHERE product_id = ?', [p.id])).rejects.toThrow(/no se puede eliminar/);
    expect((await getProduct(db, biz.id, p.id)).stock).toBe(4);
  });

  it('revierte la transacción completa si un movimiento falla', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const a = await seedProduct(db, biz.id, { stock: 5 });
    const b = await seedProduct(db, biz.id, { stock: 1 });
    await expect(
      db.transaction(async (tx) => {
        await applyMovement(tx, { businessId: biz.id, productId: a.id, type: 'manual_out', delta: -2 });
        await applyMovement(tx, { businessId: biz.id, productId: b.id, type: 'manual_out', delta: -5 });
      }),
    ).rejects.toThrow(/insuficiente/);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(5);
    expect(await listMovements(db, biz.id, { productId: a.id })).toHaveLength(1);
  });
});
