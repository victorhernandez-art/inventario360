import type { Database, SqlExecutor } from '../database/types';
import type { CodeType, Product, ProductBarcode, ProductFilters, ProductInput, Status, UnitType } from '../../types';
import { AppError, validationError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { buildOwnQr, parseOwnQr, uuid } from '../../utils/ids';
import { roundQty, unitAllowsDecimals } from '../../utils/money';
import { guessCodeType, normalizeCode } from '../../utils/codes';
import { optionalText, requireNonNegativeInt, requireNonNegativeQty, requireText } from '../../utils/validation';
import { applyMovement } from '../inventory/inventoryService';

const UNITS: UnitType[] = ['piece', 'pack', 'box', 'kg', 'liter', 'meter'];

export type ProductCodeInput = { barcode_type?: CodeType };

interface DesiredCode {
  code: string;
  type: CodeType;
}

const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id AND c.business_id = p.business_id`;

export async function getProduct(db: SqlExecutor, businessId: string, id: string): Promise<Product> {
  const row = await db.get<Product>(`${PRODUCT_SELECT} WHERE p.id = ? AND p.business_id = ?`, [id, businessId]);
  if (!row) throw new AppError('NOT_FOUND', 'No se encontró el producto en este negocio.');
  return row;
}

export async function getProductCodes(db: SqlExecutor, businessId: string, productId: string): Promise<ProductBarcode[]> {
  return db.all<ProductBarcode>(
    'SELECT * FROM product_barcodes WHERE business_id = ? AND product_id = ? ORDER BY created_at, code',
    [businessId, productId],
  );
}

function validateCommon(input: ProductInput) {
  if (!UNITS.includes(input.unit)) throw validationError('Selecciona una unidad de medida válida.');
  const name = requireText(input.name, 'El nombre del producto', 120);
  const description = optionalText(input.description, 'La descripción', 500);
  const cost = requireNonNegativeInt(input.cost_price, 'El precio de compra');
  const price = requireNonNegativeInt(input.sale_price, 'El precio de venta');
  const minStock = requireNonNegativeQty(input.min_stock ?? 0, 'El stock mínimo');
  if (!unitAllowsDecimals(input.unit) && !Number.isInteger(minStock)) {
    throw validationError('El stock mínimo debe ser un número entero para esta unidad.');
  }
  return { name, description, cost, price, minStock };
}

function collectCodes(input: ProductInput & ProductCodeInput): { codes: DesiredCode[]; barcode: string | null; internal: string | null } {
  const barcode = normalizeCode(input.barcode) || null;
  const internal = normalizeCode(input.internal_code) || null;
  const codes: DesiredCode[] = [];
  if (barcode) codes.push({ code: barcode, type: input.barcode_type ?? guessCodeType(barcode) });
  if (internal) codes.push({ code: internal, type: 'INTERNAL' });
  for (const extra of input.extra_codes ?? []) {
    const code = normalizeCode(extra);
    if (code) codes.push({ code, type: guessCodeType(code) });
  }
  const seen = new Set<string>();
  for (const c of codes) {
    if (c.code.length > 64) throw validationError('Los códigos no pueden tener más de 64 caracteres.');
    if (seen.has(c.code)) throw validationError(`El código "${c.code}" está repetido en el mismo producto.`);
    seen.add(c.code);
  }
  return { codes, barcode, internal };
}

async function assertCodesFree(tx: SqlExecutor, businessId: string, codes: DesiredCode[], exceptProductId: string): Promise<void> {
  for (const { code } of codes) {
    const owner = await tx.get<{ name: string }>(
      `SELECT p.name FROM product_barcodes b
       JOIN products p ON p.id = b.product_id AND p.business_id = b.business_id
       WHERE b.business_id = ? AND b.code = ? AND b.status = 'active' AND b.product_id <> ?`,
      [businessId, code, exceptProductId],
    );
    if (owner) {
      throw new AppError('DUPLICATE', `El código "${code}" ya está asignado al producto "${owner.name}".`);
    }
  }
}

async function assertCategory(tx: SqlExecutor, businessId: string, categoryId: string | null | undefined): Promise<string | null> {
  if (!categoryId) return null;
  const row = await tx.get<{ id: string }>('SELECT id FROM categories WHERE id = ? AND business_id = ?', [categoryId, businessId]);
  if (!row) throw new AppError('BUSINESS_MISMATCH', 'La categoría seleccionada no pertenece a este negocio.');
  return categoryId;
}

async function syncCodes(
  tx: SqlExecutor,
  businessId: string,
  productId: string,
  desired: DesiredCode[],
  status: Status,
): Promise<void> {
  const existing = await tx.all<{ id: string; code: string }>(
    'SELECT id, code FROM product_barcodes WHERE business_id = ? AND product_id = ?',
    [businessId, productId],
  );
  const wanted = new Set(desired.map((d) => d.code));
  for (const row of existing) {
    if (!wanted.has(row.code)) await tx.run('DELETE FROM product_barcodes WHERE id = ? AND business_id = ?', [row.id, businessId]);
  }
  const have = new Set(existing.map((e) => e.code));
  for (const d of desired) {
    if (have.has(d.code)) continue;
    await tx.run(
      'INSERT INTO product_barcodes (id, business_id, product_id, code, code_type, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuid(), businessId, productId, d.code, d.type, status, nowIso()],
    );
  }
}

export async function createProduct(db: Database, businessId: string, input: ProductInput & ProductCodeInput): Promise<Product> {
  const base = validateCommon(input);
  const stock = requireNonNegativeQty(input.stock ?? 0, 'La existencia inicial');
  if (!unitAllowsDecimals(input.unit) && !Number.isInteger(stock)) {
    throw validationError('La existencia inicial debe ser un número entero para esta unidad.');
  }
  const { codes, barcode, internal } = collectCodes(input);

  return db.transaction(async (tx) => {
    const business = await tx.get<{ id: string; status: Status }>('SELECT id, status FROM businesses WHERE id = ?', [businessId]);
    if (!business) throw new AppError('NOT_FOUND', 'No se encontró el negocio.');
    const categoryId = await assertCategory(tx, businessId, input.category_id);
    const id = uuid();
    await assertCodesFree(tx, businessId, codes, id);
    const now = nowIso();
    await tx.run(
      `INSERT INTO products
        (id, business_id, category_id, name, description, barcode, internal_code, own_qr_code, cost_price, sale_price,
         stock, min_stock, unit, image_path, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'active', ?, ?)`,
      [id, businessId, categoryId, base.name, base.description, barcode, internal, buildOwnQr(businessId, id), base.cost, base.price, base.minStock, input.unit, input.image_path ?? null, now, now],
    );
    await syncCodes(tx, businessId, id, codes, 'active');
    if (stock > 0) {
      await applyMovement(tx, {
        businessId,
        productId: id,
        type: 'initial_stock',
        delta: stock,
        notes: 'Inventario inicial',
        at: now,
      });
    }
    return getProduct(tx, businessId, id);
  });
}

export type ProductUpdateInput = Omit<ProductInput, 'stock'> & ProductCodeInput;

/** Edita datos del producto. La existencia solo cambia mediante movimientos de inventario. */
export async function updateProduct(
  db: Database,
  businessId: string,
  id: string,
  input: ProductUpdateInput,
): Promise<Product> {
  const base = validateCommon(input as ProductInput);
  const { codes, barcode, internal } = collectCodes(input as ProductInput & ProductCodeInput);
  return db.transaction(async (tx) => {
    const current = await getProduct(tx, businessId, id);
    const categoryId = await assertCategory(tx, businessId, input.category_id);
    if (current.status === 'active') await assertCodesFree(tx, businessId, codes, id);
    const image = input.image_path === undefined ? current.image_path : input.image_path;
    await tx.run(
      `UPDATE products SET category_id = ?, name = ?, description = ?, barcode = ?, internal_code = ?, cost_price = ?,
         sale_price = ?, min_stock = ?, unit = ?, image_path = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      [categoryId, base.name, base.description, barcode, internal, base.cost, base.price, base.minStock, input.unit, image, nowIso(), id, businessId],
    );
    await syncCodes(tx, businessId, id, codes, current.status);
    return getProduct(tx, businessId, id);
  });
}

export async function updatePrices(
  db: SqlExecutor,
  businessId: string,
  id: string,
  prices: { cost_price?: number; sale_price?: number },
): Promise<Product> {
  const current = await getProduct(db, businessId, id);
  const cost = requireNonNegativeInt(prices.cost_price ?? current.cost_price, 'El precio de compra');
  const sale = requireNonNegativeInt(prices.sale_price ?? current.sale_price, 'El precio de venta');
  await db.run('UPDATE products SET cost_price = ?, sale_price = ?, updated_at = ? WHERE id = ? AND business_id = ?', [
    cost,
    sale,
    nowIso(),
    id,
    businessId,
  ]);
  return getProduct(db, businessId, id);
}

/** Desactivar libera los códigos del producto; al reactivar se valida que no estén en uso. */
export async function setProductStatus(db: Database, businessId: string, id: string, status: Status): Promise<void> {
  await db.transaction(async (tx) => {
    await getProduct(tx, businessId, id);
    if (status === 'active') {
      const codes = await getProductCodes(tx, businessId, id);
      await assertCodesFree(tx, businessId, codes.map((c) => ({ code: c.code, type: c.code_type })), id);
      const internal = await tx.get<{ internal_code: string | null }>(
        'SELECT internal_code FROM products WHERE id = ? AND business_id = ?',
        [id, businessId],
      );
      if (internal?.internal_code) {
        const clash = await tx.get<{ id: string }>(
          "SELECT id FROM products WHERE business_id = ? AND internal_code = ? AND status = 'active' AND id <> ?",
          [businessId, internal.internal_code, id],
        );
        if (clash) throw new AppError('DUPLICATE', 'El código interno de este producto ya lo usa otro producto activo.');
      }
    }
    await tx.run('UPDATE products SET status = ?, updated_at = ? WHERE id = ? AND business_id = ?', [status, nowIso(), id, businessId]);
    await tx.run('UPDATE product_barcodes SET status = ? WHERE product_id = ? AND business_id = ?', [status, id, businessId]);
  });
}

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

function buildFilterSql(businessId: string, f: ProductFilters): { where: string; params: Array<string | number> } {
  const where = ['p.business_id = ?'];
  const params: Array<string | number> = [businessId];
  const status = f.status ?? 'active';
  if (status !== 'all') {
    where.push('p.status = ?');
    params.push(status);
  }
  if (f.categoryId) {
    where.push('p.category_id = ?');
    params.push(f.categoryId);
  }
  if (f.stock === 'low') where.push('p.stock > 0 AND p.stock <= p.min_stock');
  if (f.stock === 'out') where.push('p.stock <= 0');
  const term = (f.search ?? '').trim();
  if (term) {
    const like = likePattern(term);
    where.push(
      `(p.name LIKE ? ESCAPE '\\' OR p.internal_code LIKE ? ESCAPE '\\' OR p.barcode LIKE ? ESCAPE '\\' OR
        EXISTS (SELECT 1 FROM product_barcodes b WHERE b.business_id = p.business_id AND b.product_id = p.id AND b.code LIKE ? ESCAPE '\\'))`,
    );
    params.push(like, like, like, like);
  }
  return { where: where.join(' AND '), params };
}

export async function listProducts(db: SqlExecutor, businessId: string, filters: ProductFilters = {}): Promise<Product[]> {
  const { where, params } = buildFilterSql(businessId, filters);
  return db.all<Product>(
    `${PRODUCT_SELECT} WHERE ${where} ORDER BY p.name COLLATE NOCASE LIMIT ? OFFSET ?`,
    [...params, filters.limit ?? 500, filters.offset ?? 0],
  );
}

export async function countProducts(db: SqlExecutor, businessId: string, filters: ProductFilters = {}): Promise<number> {
  const { where, params } = buildFilterSql(businessId, filters);
  const row = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM products p WHERE ${where}`, params);
  return row?.n ?? 0;
}

export type CodeLookup =
  | { kind: 'found'; product: Product }
  | { kind: 'not_found'; code: string }
  | { kind: 'other_business'; code: string };

/** Busca un código (barras, interno o QR propio) únicamente dentro del negocio indicado. */
export async function findByCode(db: SqlExecutor, businessId: string, rawCode: string): Promise<CodeLookup> {
  const code = normalizeCode(rawCode);
  if (!code) return { kind: 'not_found', code };

  const qr = parseOwnQr(code);
  if (qr) {
    if (qr.businessId !== businessId) return { kind: 'other_business', code };
    const row = await db.get<Product>(`${PRODUCT_SELECT} WHERE p.id = ? AND p.business_id = ?`, [qr.productId, businessId]);
    return row ? { kind: 'found', product: row } : { kind: 'not_found', code };
  }

  const row = await db.get<Product>(
    `${PRODUCT_SELECT}
     JOIN product_barcodes b ON b.product_id = p.id AND b.business_id = p.business_id
     WHERE p.business_id = ? AND b.code = ? AND b.status = 'active'`,
    [businessId, code],
  );
  return row ? { kind: 'found', product: row } : { kind: 'not_found', code };
}

export function productStockLevel(p: Pick<Product, 'stock' | 'min_stock'>): 'out' | 'low' | 'ok' {
  if (roundQty(p.stock) <= 0) return 'out';
  if (p.min_stock > 0 && p.stock <= p.min_stock) return 'low';
  return 'ok';
}
