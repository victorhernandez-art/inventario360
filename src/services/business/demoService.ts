import type { Database } from '../database/types';
import type { Business } from '../../types';
import { AppError } from '../../utils/errors';
import { uuid } from '../../utils/ids';
import { createBusiness, purgeBusiness, type PurgeResult } from '../business/businessService';
import { createCategory } from '../categories/categoryService';
import { createProduct } from '../products/productService';
import { confirmSale } from '../sales/saleService';

export const DEMO_NAME = 'DEMO - Tienda de ejemplo';

interface DemoProduct {
  name: string;
  category: string;
  barcode?: string;
  cost: number;
  price: number;
  stock: number;
  min: number;
  unit?: 'piece' | 'kg' | 'pack';
}

const DEMO_PRODUCTS: DemoProduct[] = [
  { name: 'Cuaderno profesional 100 hojas', category: 'Papelería', barcode: '7501000000011', cost: 2800, price: 4500, stock: 24, min: 6 },
  { name: 'Pluma azul', category: 'Papelería', barcode: '7501000000028', cost: 400, price: 900, stock: 60, min: 12 },
  { name: 'Lápiz HB (paquete 12)', category: 'Papelería', cost: 1800, price: 3200, stock: 3, min: 5, unit: 'pack' },
  { name: 'Refresco 600 ml', category: 'Bebidas', barcode: '7501000000035', cost: 1100, price: 1800, stock: 36, min: 12 },
  { name: 'Agua natural 1 L', category: 'Bebidas', barcode: '7501000000042', cost: 700, price: 1200, stock: 0, min: 10 },
  { name: 'Galletas surtidas', category: 'Abarrotes', cost: 1500, price: 2600, stock: 18, min: 5 },
  { name: 'Frijol a granel', category: 'Abarrotes', cost: 2200, price: 3500, stock: 12.5, min: 3, unit: 'kg' },
];

/** Crea un negocio de demostración con datos reales en SQLite, claramente marcado como DEMO. */
export async function createDemoBusiness(db: Database): Promise<Business> {
  const business = await createBusiness(
    db,
    { name: DEMO_NAME, owner: 'Usuario de demostración', phone: '5500000000', address: 'Dirección de ejemplo #123' },
    { isDemo: true },
  );
  const categories = new Map<string, string>();
  for (const name of new Set(DEMO_PRODUCTS.map((p) => p.category))) {
    categories.set(name, (await createCategory(db, business.id, { name })).id);
  }
  const created = [];
  for (const p of DEMO_PRODUCTS) {
    created.push(
      await createProduct(db, business.id, {
        name: p.name,
        category_id: categories.get(p.category),
        barcode: p.barcode,
        cost_price: p.cost,
        sale_price: p.price,
        stock: p.stock,
        min_stock: p.min,
        unit: p.unit ?? 'piece',
      }),
    );
  }
  const sales: Array<[number, number]> = [[0, 2], [1, 3], [3, 4]];
  for (const [index, quantity] of sales) {
    await confirmSale(db, business.id, {
      clientRequestId: uuid(),
      items: [{ productId: created[index].id, quantity }],
      payments: [{ method: 'cash', amount: 100000 }],
    });
  }
  return business;
}

/** Elimina únicamente el negocio DEMO indicado y todos sus datos. */
export async function deleteDemoBusiness(db: Database, businessId: string): Promise<PurgeResult> {
  const row = await db.get<{ is_demo: number }>('SELECT is_demo FROM businesses WHERE id = ?', [businessId]);
  if (!row || row.is_demo !== 1) throw new AppError('INVALID_STATE', 'Solo se pueden eliminar negocios DEMO con este procedimiento.');
  return purgeBusiness(db, businessId);
}
