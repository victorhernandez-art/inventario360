import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { seedBusiness, seedProduct, createCategory } from './helpers/fixtures';
import {
  createBusiness,
  getActiveBusinessId,
  listBusinesses,
  purgeBusiness,
  setActiveBusinessId,
  setBusinessStatus,
  updateBusiness,
} from '../src/services/business/businessService';
import { listProducts, getProduct } from '../src/services/products/productService';
import { listCategories } from '../src/services/categories/categoryService';
import { confirmSale } from '../src/services/sales/saleService';
import { salesSummary } from '../src/services/reports/reportService';
import { uuid } from '../src/utils/ids';

describe('negocios', () => {
  it('crea varios negocios, edita y cambia el negocio activo', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'Mi Papelería');
    const b = await seedBusiness(db, 'Boutique Ana');
    expect((await listBusinesses(db)).map((x) => x.name)).toEqual(['Mi Papelería', 'Boutique Ana']);
    await setActiveBusinessId(db, a.id);
    expect(await getActiveBusinessId(db)).toBe(a.id);
    await setActiveBusinessId(db, b.id);
    expect(await getActiveBusinessId(db)).toBe(b.id);
    const updated = await updateBusiness(db, b.id, { name: 'Boutique Ana 2', phone: '555', currency: 'USD' });
    expect(updated.name).toBe('Boutique Ana 2');
    expect(updated.currency).toBe('USD');
  });

  it('valida nombre obligatorio', async () => {
    const db = await createTestDb();
    await expect(createBusiness(db, { name: '   ' })).rejects.toThrow(/obligatorio/);
  });

  it('desactiva negocios pero conserva al menos uno activo', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'A');
    const b = await seedBusiness(db, 'B');
    await setActiveBusinessId(db, a.id);
    await setBusinessStatus(db, a.id, 'inactive');
    expect(await getActiveBusinessId(db)).toBe(b.id);
    await expect(setBusinessStatus(db, b.id, 'inactive')).rejects.toThrow(/al menos un negocio activo/);
    await expect(setActiveBusinessId(db, a.id)).rejects.toThrow(/desactivado/);
  });

  it('separa productos, categorías, ventas y reportes por negocio', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'A');
    const b = await seedBusiness(db, 'B');
    const catA = await createCategory(db, a.id, { name: 'Útiles' });
    const catB = await createCategory(db, b.id, { name: 'Útiles' });
    expect(catA.id).not.toBe(catB.id);

    const pa = await seedProduct(db, a.id, { name: 'Cuaderno', barcode: '7501000000001', category_id: catA.id, stock: 5 });
    const pb = await seedProduct(db, b.id, { name: 'Blusa', barcode: '7501000000001', sale_price: 25000, stock: 5 });

    expect((await listProducts(db, a.id)).map((p) => p.name)).toEqual(['Cuaderno']);
    expect((await listProducts(db, b.id)).map((p) => p.name)).toEqual(['Blusa']);
    expect(await listCategories(db, a.id)).toHaveLength(1);
    await expect(getProduct(db, a.id, pb.id)).rejects.toThrow(/No se encontró/);

    await confirmSale(db, a.id, {
      clientRequestId: uuid(),
      items: [{ productId: pa.id, quantity: 2 }],
      payments: [{ method: 'cash', amount: 5000 }],
    });
    const wide = { from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' };
    expect((await salesSummary(db, a.id, wide)).total).toBe(3000);
    expect((await salesSummary(db, b.id, wide)).total).toBe(0);

    // La venta de A no puede incluir productos de B.
    await expect(
      confirmSale(db, a.id, {
        clientRequestId: uuid(),
        items: [{ productId: pb.id, quantity: 1 }],
        payments: [{ method: 'cash', amount: 99999 }],
      }),
    ).rejects.toThrow(/ya no está disponible/);
    expect((await getProduct(db, b.id, pb.id)).stock).toBe(5);
  });

  it('la base rechaza categorías de otro negocio en un producto (llave foránea compuesta)', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'A');
    const b = await seedBusiness(db, 'B');
    const catB = await createCategory(db, b.id, { name: 'Ropa' });
    await expect(seedProduct(db, a.id, { category_id: catB.id })).rejects.toThrow(/no pertenece a este negocio/);
    const now = new Date().toISOString();
    await expect(
      db.run(
        "INSERT INTO products (id, business_id, category_id, name, own_qr_code, created_at, updated_at) VALUES ('x', ?, ?, 'X', 'q', ?, ?)",
        [a.id, catB.id, now, now],
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('no elimina negocios con historial, pero sí un negocio vacío', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'Con historial');
    const empty = await seedBusiness(db, 'Vacío');
    await seedProduct(db, a.id, { stock: 3 });
    await expect(purgeBusiness(db, a.id)).rejects.toThrow(/no puede eliminarse/);
    await purgeBusiness(db, empty.id);
    expect((await listBusinesses(db)).map((x) => x.name)).toEqual(['Con historial']);
  });
});
