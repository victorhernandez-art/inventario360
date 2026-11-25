import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { seedBusiness, seedProduct, createCategory } from './helpers/fixtures';
import {
  countProducts,
  createProduct,
  findByCode,
  getProduct,
  getProductCodes,
  listProducts,
  setProductStatus,
  updatePrices,
  updateProduct,
} from '../src/services/products/productService';
import { listCategories, createCategory as mkCat, setCategoryStatus, updateCategory } from '../src/services/categories/categoryService';
import { listMovements } from '../src/services/inventory/inventoryService';
import { buildOwnQr } from '../src/utils/ids';

describe('categorías', () => {
  it('crea, edita, evita duplicados y desactiva', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const cat = await mkCat(db, biz.id, { name: 'Papelería' });
    await expect(mkCat(db, biz.id, { name: 'papelería' })).rejects.toThrow(/Ya existe/);
    const edited = await updateCategory(db, biz.id, cat.id, { name: 'Útiles escolares', description: 'x' });
    expect(edited.name).toBe('Útiles escolares');
    await seedProduct(db, biz.id, { category_id: cat.id });
    expect((await listCategories(db, biz.id))[0].product_count).toBe(1);
    await setCategoryStatus(db, biz.id, cat.id, 'inactive');
    expect(await listCategories(db, biz.id)).toHaveLength(0);
    expect(await listCategories(db, biz.id, { includeInactive: true })).toHaveLength(1);
    await expect(mkCat(db, biz.id, { name: 'Útiles escolares' })).rejects.toThrow(/inactiva/);
  });
});

describe('productos', () => {
  it('crea un producto con existencia inicial y movimiento', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p = await seedProduct(db, biz.id, { name: 'Lápiz', stock: 12, barcode: '7501234567890', internal_code: 'LAP-01' });
    expect(p.stock).toBe(12);
    expect(p.own_qr_code).toBe(buildOwnQr(biz.id, p.id));
    const movs = await listMovements(db, biz.id, { productId: p.id });
    expect(movs).toHaveLength(1);
    expect(movs[0]).toMatchObject({ movement_type: 'initial_stock', previous_stock: 0, resulting_stock: 12 });
    const codes = await getProductCodes(db, biz.id, p.id);
    expect(codes.map((c) => c.code).sort()).toEqual(['7501234567890', 'LAP-01']);
    expect(codes.find((c) => c.code === '7501234567890')?.code_type).toBe('EAN13');
  });

  it('permite productos sin código de barras y con varios códigos', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const sinCodigo = await seedProduct(db, biz.id, { name: 'Dulce suelto' });
    expect(sinCodigo.barcode).toBeNull();
    const multi = await createProduct(db, biz.id, {
      name: 'Refresco',
      barcode: '7501000111111',
      extra_codes: ['7501000222222', 'REF600'],
      cost_price: 1000,
      sale_price: 1800,
      unit: 'piece',
    });
    expect(await getProductCodes(db, biz.id, multi.id)).toHaveLength(3);
    const found = await findByCode(db, biz.id, 'REF600');
    expect(found.kind === 'found' && found.product.id).toBe(multi.id);
  });

  it('evita códigos duplicados dentro del negocio pero permite repetirlos entre negocios', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'A');
    const b = await seedBusiness(db, 'B');
    await seedProduct(db, a.id, { name: 'Uno', barcode: '123456' });
    await expect(seedProduct(db, a.id, { name: 'Dos', barcode: '123456' })).rejects.toThrow(/ya está asignado/);
    await expect(seedProduct(db, a.id, { name: 'Tres', internal_code: '123456' })).rejects.toThrow(/ya está asignado/);
    await expect(seedProduct(db, a.id, { name: 'Cuatro', barcode: '999', internal_code: '999' })).rejects.toThrow(/repetido/);
    const other = await seedProduct(db, b.id, { name: 'Otro negocio', barcode: '123456' });
    expect(other.business_id).toBe(b.id);
    // la búsqueda por código nunca cruza de negocio
    const inA = await findByCode(db, a.id, '123456');
    const inB = await findByCode(db, b.id, '123456');
    expect(inA.kind === 'found' && inA.product.name).toBe('Uno');
    expect(inB.kind === 'found' && inB.product.name).toBe('Otro negocio');
  });

  it('edita producto sin tocar la existencia y actualiza precios', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const cat = await createCategory(db, biz.id, { name: 'Varios' });
    const p = await seedProduct(db, biz.id, { name: 'Pluma', barcode: '111', stock: 7 });
    const edited = await updateProduct(db, biz.id, p.id, {
      name: 'Pluma azul',
      cost_price: 500,
      sale_price: 900,
      min_stock: 3,
      unit: 'piece',
      barcode: '222',
      category_id: cat.id,
    });
    expect(edited).toMatchObject({ name: 'Pluma azul', stock: 7, barcode: '222', category_id: cat.id });
    expect((await findByCode(db, biz.id, '111')).kind).toBe('not_found');
    expect((await findByCode(db, biz.id, '222')).kind).toBe('found');
    const priced = await updatePrices(db, biz.id, p.id, { sale_price: 1000 });
    expect(priced.sale_price).toBe(1000);
    expect(priced.cost_price).toBe(500);
    expect(await listMovements(db, biz.id, { productId: p.id })).toHaveLength(1);
  });

  it('busca por nombre, código, categoría y filtros de stock', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const cat = await createCategory(db, biz.id, { name: 'Bebidas' });
    await seedProduct(db, biz.id, { name: 'Agua mineral', barcode: '750100', stock: 10, min_stock: 3, category_id: cat.id });
    await seedProduct(db, biz.id, { name: 'Jugo de naranja', stock: 2, min_stock: 5, internal_code: 'JUG' });
    await seedProduct(db, biz.id, { name: 'Galletas', stock: 0, min_stock: 1 });
    expect((await listProducts(db, biz.id, { search: 'agua' })).map((p) => p.name)).toEqual(['Agua mineral']);
    expect((await listProducts(db, biz.id, { search: '7501' })).map((p) => p.name)).toEqual(['Agua mineral']);
    expect((await listProducts(db, biz.id, { search: 'jug' })).map((p) => p.name)).toEqual(['Jugo de naranja']);
    expect((await listProducts(db, biz.id, { categoryId: cat.id })).map((p) => p.name)).toEqual(['Agua mineral']);
    expect((await listProducts(db, biz.id, { stock: 'low' })).map((p) => p.name)).toEqual(['Jugo de naranja']);
    expect((await listProducts(db, biz.id, { stock: 'out' })).map((p) => p.name)).toEqual(['Galletas']);
    expect(await countProducts(db, biz.id)).toBe(3);
    expect((await listProducts(db, biz.id, { search: '100%' })).length).toBe(0);
  });

  it('desactiva el producto, libera sus códigos y valida al reactivar', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const p1 = await seedProduct(db, biz.id, { name: 'Viejo', barcode: '555' });
    await setProductStatus(db, biz.id, p1.id, 'inactive');
    expect(await listProducts(db, biz.id)).toHaveLength(0);
    expect(await listProducts(db, biz.id, { status: 'all' })).toHaveLength(1);
    expect((await findByCode(db, biz.id, '555')).kind).toBe('not_found');
    const p2 = await seedProduct(db, biz.id, { name: 'Nuevo', barcode: '555' });
    await expect(setProductStatus(db, biz.id, p1.id, 'active')).rejects.toThrow(/ya está asignado/);
    await setProductStatus(db, biz.id, p2.id, 'inactive');
    await setProductStatus(db, biz.id, p1.id, 'active');
    expect((await getProduct(db, biz.id, p1.id)).status).toBe('active');
  });

  it('el QR propio es estable y exclusivo de su negocio', async () => {
    const db = await createTestDb();
    const a = await seedBusiness(db, 'A');
    const b = await seedBusiness(db, 'B');
    const p = await seedProduct(db, a.id, { name: 'Sin código' });
    const qr = p.own_qr_code;
    await updatePrices(db, a.id, p.id, { sale_price: 9999 });
    expect((await getProduct(db, a.id, p.id)).own_qr_code).toBe(qr);
    expect(qr).not.toMatch(/9999/);
    expect((await findByCode(db, a.id, qr)).kind).toBe('found');
    expect((await findByCode(db, b.id, qr)).kind).toBe('other_business');
  });

  it('valida datos de entrada', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const base = { name: 'X', cost_price: 1, sale_price: 1, unit: 'piece' as const };
    await expect(createProduct(db, biz.id, { ...base, name: '' })).rejects.toThrow(/obligatorio/);
    await expect(createProduct(db, biz.id, { ...base, sale_price: -5 })).rejects.toThrow(/importe válido/);
    await expect(createProduct(db, biz.id, { ...base, sale_price: 1.5 })).rejects.toThrow(/importe válido/);
    await expect(createProduct(db, biz.id, { ...base, stock: 1.5 })).rejects.toThrow(/entero/);
    const kg = await createProduct(db, biz.id, { ...base, unit: 'kg', stock: 2.5 });
    expect(kg.stock).toBe(2.5);
  });
});
