import type { Database } from '../../src/services/database/types';
import { createBusiness } from '../../src/services/business/businessService';
import { createCategory } from '../../src/services/categories/categoryService';
import { createProduct } from '../../src/services/products/productService';
import { uuid } from '../../src/utils/ids';
import type { Product, UnitType } from '../../src/types';

export async function seedBusiness(db: Database, name = 'Mi Papelería') {
  return createBusiness(db, { name, owner: 'Ana', phone: '5512345678', address: 'Calle 1 #2, CDMX' });
}

export async function seedProduct(
  db: Database,
  businessId: string,
  overrides: Partial<{
    name: string;
    barcode: string;
    internal_code: string;
    cost_price: number;
    sale_price: number;
    stock: number;
    min_stock: number;
    unit: UnitType;
    category_id: string | null;
  }> = {},
): Promise<Product> {
  return createProduct(db, businessId, {
    name: overrides.name ?? `Producto ${uuid().slice(0, 6)}`,
    barcode: overrides.barcode,
    internal_code: overrides.internal_code,
    cost_price: overrides.cost_price ?? 1000,
    sale_price: overrides.sale_price ?? 1500,
    stock: overrides.stock ?? 10,
    min_stock: overrides.min_stock ?? 2,
    unit: overrides.unit ?? 'piece',
    category_id: overrides.category_id ?? null,
  });
}

export { createCategory };
