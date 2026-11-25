import type { Database, SqlExecutor } from '../database/types';
import type {
  DateRange,
  PaymentMethod,
  Product,
  Sale,
  SaleDetail,
  SalePayment,
  SaleCredit,
  SaleStatus,
  SaleWithDetails,
} from '../../types';
import { AppError, validationError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { lineAmount } from '../../utils/money';
import { optionalText, requireText } from '../../utils/validation';
import { applyMovement } from '../inventory/inventoryService';
import { getBusinessSettings } from '../settings/settingsService';
import { computeCart, computeCreditPayments, computePayments, type PaymentInput } from './cart';

export interface SaleItemInput {
  productId: string;
  quantity: number;
  /** Descuento del renglón en centavos. */
  discount?: number;
}

export interface ConfirmSaleInput {
  /** Identificador único por intento de venta; evita duplicados por doble pulsación. */
  clientRequestId: string;
  items: SaleItemInput[];
  generalDiscount?: number;
  /** Con credit, payments es el pago inicial (opcional) y el resto queda como deuda del cliente. */
  payments: PaymentInput[];
  credit?: { customerId: string };
  notes?: string;
  now?: Date;
}

export interface ConfirmSaleResult extends SaleWithDetails {
  duplicate: boolean;
}

export function formatFolio(n: number): string {
  return `V-${String(n).padStart(6, '0')}`;
}

export async function getSaleWithDetails(db: SqlExecutor, businessId: string, saleId: string): Promise<SaleWithDetails> {
  const sale = await db.get<Sale>('SELECT * FROM sales WHERE id = ? AND business_id = ?', [saleId, businessId]);
  if (!sale) throw new AppError('NOT_FOUND', 'No se encontró la venta en este negocio.');
  const details = await db.all<SaleDetail>(
    'SELECT * FROM sale_details WHERE sale_id = ? AND business_id = ? ORDER BY rowid',
    [saleId, businessId],
  );
  const payments = await db.all<SalePayment>(
    'SELECT * FROM sale_payments WHERE sale_id = ? AND business_id = ? ORDER BY rowid',
    [saleId, businessId],
  );
  const credit = await db.get<SaleCredit>(
    `SELECT cs.customer_id AS customer_id, c.name AS customer_name, cs.amount AS amount
     FROM credit_sales cs JOIN customers c ON c.id = cs.customer_id AND c.business_id = cs.business_id
     WHERE cs.sale_id = ? AND cs.business_id = ?`,
    [saleId, businessId],
  );
  return { sale, details, payments, credit: credit ?? null };
}

/**
 * Confirma una venta de forma atómica: valida existencias, descuenta inventario,
 * registra movimientos, detalle y pagos. Si algo falla se revierte todo.
 */
export async function confirmSale(db: Database, businessId: string, input: ConfirmSaleInput): Promise<ConfirmSaleResult> {
  if (!input.clientRequestId) throw validationError('Solicitud de venta inválida.');
  if (input.items.length === 0) throw validationError('Agrega al menos un producto a la venta.');

  return db.transaction(async (tx) => {
    const existing = await tx.get<{ id: string }>(
      'SELECT id FROM sales WHERE business_id = ? AND client_request_id = ?',
      [businessId, input.clientRequestId],
    );
    if (existing) {
      return { ...(await getSaleWithDetails(tx, businessId, existing.id)), duplicate: true };
    }

    const business = await tx.get<{ status: string }>('SELECT status FROM businesses WHERE id = ?', [businessId]);
    if (!business) throw new AppError('NOT_FOUND', 'No se encontró el negocio.');
    if (business.status !== 'active') throw new AppError('INVALID_STATE', 'El negocio está desactivado.');

    const settings = await getBusinessSettings(tx, businessId);

    // Precios y costos siempre se leen de la base de datos, nunca del carrito.
    const products = new Map<string, Product>();
    for (const item of input.items) {
      if (products.has(item.productId)) continue;
      const product = await tx.get<Product>(
        "SELECT * FROM products WHERE id = ? AND business_id = ? AND status = 'active'",
        [item.productId, businessId],
      );
      if (!product) throw new AppError('NOT_FOUND', 'Uno de los productos ya no está disponible en este negocio.');
      products.set(item.productId, product);
    }

    const cart = computeCart(
      input.items.map((item) => {
        const p = products.get(item.productId)!;
        return {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          quantity: item.quantity,
          unitPrice: p.sale_price,
          discount: item.discount ?? 0,
        };
      }),
      input.generalDiscount ?? 0,
    );
    if (cart.total <= 0) throw validationError('El total de la venta debe ser mayor a cero.');
    if (input.credit) {
      const customer = await tx.get<{ status: string }>('SELECT status FROM customers WHERE id = ? AND business_id = ?', [
        input.credit.customerId,
        businessId,
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'No se encontró el cliente en este negocio.');
      if (customer.status !== 'active') throw new AppError('INVALID_STATE', 'El cliente está desactivado.');
    }
    const creditBreakdown = input.credit ? computeCreditPayments(cart.total, input.payments) : null;
    const payment = creditBreakdown ?? computePayments(cart.total, input.payments);

    const at = (input.now ?? new Date()).toISOString();
    const saleId = uuid();
    await tx.run('UPDATE businesses SET last_folio = last_folio + 1 WHERE id = ?', [businessId]);
    const counter = await tx.get<{ last_folio: number }>('SELECT last_folio FROM businesses WHERE id = ?', [businessId]);
    const folio = formatFolio(counter!.last_folio);

    await tx.run(
      `INSERT INTO sales (id, business_id, folio, client_request_id, subtotal, discount, total, payment_method,
         amount_received, change_amount, status, notes, sale_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`,
      [
        saleId, businessId, folio, input.clientRequestId, cart.subtotal, cart.discount, cart.total, payment.method,
        payment.amountReceived, payment.change, optionalText(input.notes, 'Las notas', 200), at, at,
      ],
    );

    for (const line of cart.lines) {
      const product = products.get(line.productId)!;
      await applyMovement(tx, {
        businessId,
        productId: line.productId,
        type: 'sale_out',
        delta: -line.quantity,
        referenceId: saleId,
        notes: `Venta ${folio}`,
        allowNegative: settings.allow_negative_stock,
        at,
      });
      await tx.run(
        `INSERT INTO sale_details (id, business_id, sale_id, product_id, product_name, product_code, unit, quantity,
           unit_cost, unit_price, discount, subtotal, total, cost_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuid(), businessId, saleId, product.id, product.name, product.barcode ?? product.internal_code, product.unit,
          line.quantity, product.cost_price, product.sale_price, line.discount, line.subtotal, line.total,
          lineAmount(line.quantity, product.cost_price),
        ],
      );
    }

    for (const p of payment.applied) {
      await tx.run(
        'INSERT INTO sale_payments (id, business_id, sale_id, payment_method, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [uuid(), businessId, saleId, p.method, p.amount, at],
      );
    }

    if (input.credit && creditBreakdown) {
      await tx.run('INSERT INTO credit_sales (id, business_id, sale_id, customer_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        uuid(),
        businessId,
        saleId,
        input.credit.customerId,
        creditBreakdown.creditAmount,
        at,
      ]);
    }

    return { ...(await getSaleWithDetails(tx, businessId, saleId)), duplicate: false };
  });
}

/** Cancela una venta: conserva el historial y devuelve las existencias con movimientos compensatorios. */
export async function cancelSale(db: Database, businessId: string, saleId: string, reason: string): Promise<SaleWithDetails> {
  const cleanReason = requireText(reason, 'El motivo de cancelación', 200);
  if (cleanReason.length < 3) throw validationError('Describe brevemente el motivo de cancelación.');

  return db.transaction(async (tx) => {
    const { sale, details } = await getSaleWithDetails(tx, businessId, saleId);
    if (sale.status === 'cancelled') throw new AppError('INVALID_STATE', 'Esta venta ya fue cancelada.');
    const at = nowIso();
    await tx.run(
      "UPDATE sales SET status = 'cancelled', cancellation_reason = ?, cancelled_at = ? WHERE id = ? AND business_id = ? AND status = 'completed'",
      [cleanReason, at, saleId, businessId],
    );
    for (const d of details) {
      await applyMovement(tx, {
        businessId,
        productId: d.product_id,
        type: 'sale_cancel_reversal',
        delta: d.quantity,
        referenceId: saleId,
        notes: `Cancelación de ${sale.folio}`,
        allowNegative: true,
        at,
      });
    }
    return getSaleWithDetails(tx, businessId, saleId);
  });
}

export interface SaleFilters {
  folio?: string;
  range?: DateRange;
  status?: SaleStatus | 'all';
  limit?: number;
  offset?: number;
}

export async function listSales(db: SqlExecutor, businessId: string, filters: SaleFilters = {}): Promise<Sale[]> {
  const where = ['business_id = ?'];
  const params: Array<string | number> = [businessId];
  if (filters.status && filters.status !== 'all') {
    where.push('status = ?');
    params.push(filters.status);
  }
  if (filters.range) {
    where.push('sale_date >= ? AND sale_date < ?');
    params.push(filters.range.from, filters.range.to);
  }
  const term = (filters.folio ?? '').trim();
  if (term) {
    where.push("folio LIKE ? ESCAPE '\\'");
    params.push(`%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  }
  params.push(filters.limit ?? 200, filters.offset ?? 0);
  return db.all<Sale>(
    `SELECT * FROM sales WHERE ${where.join(' AND ')} ORDER BY sale_date DESC, rowid DESC LIMIT ? OFFSET ?`,
    params,
  );
}

export const PAYMENT_LABELS: Record<PaymentMethod | 'mixed', string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia bancaria',
  card: 'Tarjeta',
  other: 'Otro',
  mixed: 'Pago mixto',
};
