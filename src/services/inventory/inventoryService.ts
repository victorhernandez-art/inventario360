import type { Database, SqlExecutor } from '../database/types';
import type { DateRange, InventoryMovement, MovementType, Product, UnitType } from '../../types';
import { AppError, validationError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { roundQty, unitAllowsDecimals } from '../../utils/money';
import { optionalText, requirePositiveQty } from '../../utils/validation';
import { getBusinessSettings } from '../settings/settingsService';

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  initial_stock: 'Inventario inicial',
  purchase_in: 'Entrada por compra',
  manual_in: 'Entrada manual',
  manual_out: 'Salida manual',
  sale_out: 'Salida por venta',
  return_in: 'Devolución',
  adjustment_in: 'Ajuste positivo',
  adjustment_out: 'Ajuste negativo',
  sale_cancel_reversal: 'Reversión por cancelación de venta',
};

export type ManualMovementType = Extract<MovementType, 'purchase_in' | 'manual_in' | 'manual_out' | 'return_in'>;

export const MANUAL_MOVEMENT_OPTIONS: Array<{ type: ManualMovementType; label: string }> = [
  { type: 'purchase_in', label: MOVEMENT_LABELS.purchase_in },
  { type: 'manual_in', label: MOVEMENT_LABELS.manual_in },
  { type: 'manual_out', label: MOVEMENT_LABELS.manual_out },
  { type: 'return_in', label: MOVEMENT_LABELS.return_in },
];

const OUTGOING: MovementType[] = ['manual_out', 'sale_out', 'adjustment_out'];

export interface ApplyMovementInput {
  businessId: string;
  productId: string;
  type: MovementType;
  /** Cantidad con signo: positiva suma existencias, negativa las resta. */
  delta: number;
  referenceId?: string | null;
  notes?: string | null;
  allowNegative?: boolean;
  at?: string;
}

/**
 * Único punto del sistema que modifica la existencia. Registra el movimiento y actualiza el producto.
 * Debe ejecutarse dentro de una transacción.
 */
export async function applyMovement(tx: SqlExecutor, input: ApplyMovementInput): Promise<InventoryMovement> {
  const product = await tx.get<Pick<Product, 'id' | 'stock' | 'name' | 'unit'>>(
    'SELECT id, stock, name, unit FROM products WHERE id = ? AND business_id = ?',
    [input.productId, input.businessId],
  );
  if (!product) throw new AppError('NOT_FOUND', 'El producto no existe en este negocio.');

  const delta = roundQty(input.delta);
  if (delta === 0) throw validationError('La cantidad del movimiento no puede ser cero.');
  if (OUTGOING.includes(input.type) !== delta < 0 && input.type !== 'initial_stock') {
    throw new AppError('INVALID_STATE', 'El tipo de movimiento no coincide con la cantidad.');
  }

  const previous = roundQty(product.stock);
  const resulting = roundQty(previous + delta);
  if (resulting < 0 && !input.allowNegative) {
    throw new AppError(
      'INSUFFICIENT_STOCK',
      `Existencia insuficiente de "${product.name}". Disponible: ${previous}.`,
    );
  }

  const id = uuid();
  const at = input.at ?? nowIso();
  await tx.run(
    `INSERT INTO inventory_movements
       (id, business_id, product_id, movement_type, quantity, previous_stock, resulting_stock, reference_id, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.businessId, input.productId, input.type, delta, previous, resulting, input.referenceId ?? null, input.notes ?? null, at],
  );
  await tx.run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ? AND business_id = ?', [
    resulting,
    at,
    input.productId,
    input.businessId,
  ]);
  return {
    id,
    business_id: input.businessId,
    product_id: input.productId,
    movement_type: input.type,
    quantity: delta,
    previous_stock: previous,
    resulting_stock: resulting,
    reference_id: input.referenceId ?? null,
    notes: input.notes ?? null,
    created_at: at,
  };
}

function checkQuantityForUnit(quantity: number, unit: UnitType): void {
  if (!unitAllowsDecimals(unit) && !Number.isInteger(quantity)) {
    throw validationError('Este producto se maneja en unidades completas; captura una cantidad entera.');
  }
}

export interface ManualMovementInput {
  productId: string;
  type: ManualMovementType;
  quantity: number;
  notes?: string;
}

export async function registerMovement(
  db: Database,
  businessId: string,
  input: ManualMovementInput,
): Promise<InventoryMovement> {
  const quantity = requirePositiveQty(input.quantity, 'La cantidad');
  const notes = optionalText(input.notes, 'Las observaciones', 200);
  return db.transaction(async (tx) => {
    const product = await tx.get<{ unit: UnitType }>('SELECT unit FROM products WHERE id = ? AND business_id = ?', [
      input.productId,
      businessId,
    ]);
    if (!product) throw new AppError('NOT_FOUND', 'El producto no existe en este negocio.');
    checkQuantityForUnit(quantity, product.unit);
    const settings = await getBusinessSettings(tx, businessId);
    const delta = OUTGOING.includes(input.type) ? -quantity : quantity;
    return applyMovement(tx, {
      businessId,
      productId: input.productId,
      type: input.type,
      delta,
      notes,
      allowNegative: settings.allow_negative_stock,
    });
  });
}

/** Ajuste por conteo físico: calcula la diferencia contra la existencia actual. */
export async function adjustStock(
  db: Database,
  businessId: string,
  productId: string,
  countedStock: number,
  notes?: string,
): Promise<InventoryMovement> {
  if (!Number.isFinite(countedStock) || countedStock < 0) throw validationError('La existencia contada no es válida.');
  const counted = roundQty(countedStock);
  const cleanNotes = optionalText(notes, 'Las observaciones', 200);
  return db.transaction(async (tx) => {
    const product = await tx.get<{ stock: number; unit: UnitType }>(
      'SELECT stock, unit FROM products WHERE id = ? AND business_id = ?',
      [productId, businessId],
    );
    if (!product) throw new AppError('NOT_FOUND', 'El producto no existe en este negocio.');
    checkQuantityForUnit(counted, product.unit);
    const delta = roundQty(counted - product.stock);
    if (delta === 0) throw validationError('La existencia contada es igual a la existencia actual.');
    return applyMovement(tx, {
      businessId,
      productId,
      type: delta > 0 ? 'adjustment_in' : 'adjustment_out',
      delta,
      notes: cleanNotes ?? 'Ajuste por conteo físico',
      allowNegative: false,
    });
  });
}

export interface MovementFilters {
  productId?: string;
  range?: DateRange;
  type?: MovementType;
  limit?: number;
  offset?: number;
}

export async function listMovements(
  db: SqlExecutor,
  businessId: string,
  filters: MovementFilters = {},
): Promise<InventoryMovement[]> {
  const where = ['m.business_id = ?'];
  const params: Array<string | number> = [businessId];
  if (filters.productId) {
    where.push('m.product_id = ?');
    params.push(filters.productId);
  }
  if (filters.type) {
    where.push('m.movement_type = ?');
    params.push(filters.type);
  }
  if (filters.range) {
    where.push('m.created_at >= ? AND m.created_at < ?');
    params.push(filters.range.from, filters.range.to);
  }
  params.push(filters.limit ?? 200, filters.offset ?? 0);
  return db.all<InventoryMovement>(
    `SELECT m.*, p.name AS product_name
     FROM inventory_movements m
     JOIN products p ON p.id = m.product_id AND p.business_id = m.business_id
     WHERE ${where.join(' AND ')}
     ORDER BY m.created_at DESC, m.rowid DESC
     LIMIT ? OFFSET ?`,
    params,
  );
}

const PRODUCT_ALERT_COLUMNS = 'p.id, p.name, p.stock, p.min_stock, p.unit, p.image_path, p.sale_price, p.cost_price';

export interface AlertProduct {
  id: string;
  name: string;
  stock: number;
  min_stock: number;
  unit: UnitType;
  image_path: string | null;
  sale_price: number;
  cost_price: number;
  last_movement_at?: string | null;
}

export async function lowStockProducts(db: SqlExecutor, businessId: string, limit = 200): Promise<AlertProduct[]> {
  return db.all<AlertProduct>(
    `SELECT ${PRODUCT_ALERT_COLUMNS} FROM products p
     WHERE p.business_id = ? AND p.status = 'active' AND p.stock > 0 AND p.stock <= p.min_stock
     ORDER BY (p.stock * 1.0 / p.min_stock) ASC, p.name COLLATE NOCASE LIMIT ?`,
    [businessId, limit],
  );
}

export async function outOfStockProducts(db: SqlExecutor, businessId: string, limit = 200): Promise<AlertProduct[]> {
  return db.all<AlertProduct>(
    `SELECT ${PRODUCT_ALERT_COLUMNS} FROM products p
     WHERE p.business_id = ? AND p.status = 'active' AND p.stock <= 0
     ORDER BY p.name COLLATE NOCASE LIMIT ?`,
    [businessId, limit],
  );
}

/** Próximos a agotarse: por encima del mínimo pero a menos de 1.5 veces el mínimo. */
export async function nearDepletionProducts(db: SqlExecutor, businessId: string, limit = 200): Promise<AlertProduct[]> {
  return db.all<AlertProduct>(
    `SELECT ${PRODUCT_ALERT_COLUMNS} FROM products p
     WHERE p.business_id = ? AND p.status = 'active' AND p.min_stock > 0
       AND p.stock > p.min_stock AND p.stock <= p.min_stock * 1.5
     ORDER BY p.stock ASC, p.name COLLATE NOCASE LIMIT ?`,
    [businessId, limit],
  );
}

/** Productos activos sin ningún movimiento de inventario en los últimos `days` días. */
export async function noMovementProducts(
  db: SqlExecutor,
  businessId: string,
  days: number,
  now: Date = new Date(),
  limit = 200,
): Promise<AlertProduct[]> {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  return db.all<AlertProduct>(
    `SELECT ${PRODUCT_ALERT_COLUMNS},
       (SELECT MAX(m.created_at) FROM inventory_movements m WHERE m.product_id = p.id AND m.business_id = p.business_id) AS last_movement_at
     FROM products p
     WHERE p.business_id = ? AND p.status = 'active'
       AND COALESCE((SELECT MAX(m.created_at) FROM inventory_movements m WHERE m.product_id = p.id AND m.business_id = p.business_id), p.created_at) < ?
     ORDER BY last_movement_at ASC, p.name COLLATE NOCASE LIMIT ?`,
    [businessId, cutoff, limit],
  );
}

export interface StockAlerts {
  low: AlertProduct[];
  out: AlertProduct[];
  near: AlertProduct[];
  noMovement: AlertProduct[];
}

export async function getStockAlerts(db: SqlExecutor, businessId: string, now: Date = new Date()): Promise<StockAlerts> {
  const settings = await getBusinessSettings(db, businessId);
  const [low, out, near, noMovement] = await Promise.all([
    lowStockProducts(db, businessId),
    outOfStockProducts(db, businessId),
    nearDepletionProducts(db, businessId),
    noMovementProducts(db, businessId, settings.no_movement_days, now),
  ]);
  return { low, out, near, noMovement };
}
