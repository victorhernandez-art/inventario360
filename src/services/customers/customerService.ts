import type { Database, SqlExecutor } from '../database/types';
import type { Customer, CustomerPayment, DateRange, PaymentMethod, Status, UnitType } from '../../types';
import { AppError, validationError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { optionalText, requireText } from '../../utils/validation';

export interface CustomerInput {
  name: string;
  department?: string;
  phone?: string;
  notes?: string;
}

export interface CustomerWithBalance extends Customer {
  credit_total: number;
  paid_total: number;
  /** Lo que el cliente todavía debe (nunca negativo). */
  balance: number;
}

const BALANCE_SQL = `
  SELECT c.*,
    (SELECT COALESCE(SUM(cs.amount), 0) FROM credit_sales cs
       JOIN sales s ON s.id = cs.sale_id AND s.business_id = cs.business_id
      WHERE cs.customer_id = c.id AND cs.business_id = c.business_id AND s.status = 'completed') AS credit_total,
    (SELECT COALESCE(SUM(p.amount), 0) FROM customer_payments p
      WHERE p.customer_id = c.id AND p.business_id = c.business_id AND p.status = 'active') AS paid_total
  FROM customers c`;

type BalanceRow = Customer & { credit_total: number; paid_total: number };

function withBalance(row: BalanceRow): CustomerWithBalance {
  return { ...row, balance: Math.max(0, row.credit_total - row.paid_total) };
}

function cleanPhone(phone: string | undefined): string | null {
  const text = optionalText(phone, 'El teléfono', 30);
  return text;
}

export async function createCustomer(db: SqlExecutor, businessId: string, input: CustomerInput): Promise<Customer> {
  const name = requireText(input.name, 'El nombre del cliente', 80);
  const department = optionalText(input.department, 'La dependencia o área', 80);
  const at = nowIso();
  const id = uuid();
  await db.run(
    'INSERT INTO customers (id, business_id, name, department, phone, notes, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, businessId, name, department, cleanPhone(input.phone), optionalText(input.notes, 'Las notas', 200), 'active', at, at],
  );
  return getCustomerRow(db, businessId, id);
}

async function getCustomerRow(db: SqlExecutor, businessId: string, id: string): Promise<Customer> {
  const row = await db.get<Customer>('SELECT * FROM customers WHERE id = ? AND business_id = ?', [id, businessId]);
  if (!row) throw new AppError('NOT_FOUND', 'No se encontró el cliente en este negocio.');
  return row;
}

export async function updateCustomer(db: SqlExecutor, businessId: string, id: string, input: CustomerInput): Promise<Customer> {
  await getCustomerRow(db, businessId, id);
  const name = requireText(input.name, 'El nombre del cliente', 80);
  const department = optionalText(input.department, 'La dependencia o área', 80);
  await db.run('UPDATE customers SET name = ?, department = ?, phone = ?, notes = ?, updated_at = ? WHERE id = ? AND business_id = ?', [
    name,
    department,
    cleanPhone(input.phone),
    optionalText(input.notes, 'Las notas', 200),
    nowIso(),
    id,
    businessId,
  ]);
  return getCustomerRow(db, businessId, id);
}

export async function setCustomerStatus(db: SqlExecutor, businessId: string, id: string, status: Status): Promise<void> {
  if (status === 'inactive') {
    const c = await getCustomerWithBalance(db, businessId, id);
    if (c.balance > 0) throw new AppError('INVALID_STATE', 'Este cliente todavía tiene saldo pendiente y no puede desactivarse.');
  }
  await db.run('UPDATE customers SET status = ?, updated_at = ? WHERE id = ? AND business_id = ?', [status, nowIso(), id, businessId]);
}

export async function getCustomerWithBalance(db: SqlExecutor, businessId: string, id: string): Promise<CustomerWithBalance> {
  const row = await db.get<BalanceRow>(`${BALANCE_SQL} WHERE c.id = ? AND c.business_id = ?`, [id, businessId]);
  if (!row) throw new AppError('NOT_FOUND', 'No se encontró el cliente en este negocio.');
  return withBalance(row);
}

export interface CustomerFilters {
  search?: string;
  /** Filtra por dependencia/área exacta, o `'__none__'` para clientes sin dependencia. */
  department?: string;
  onlyDebtors?: boolean;
  includeInactive?: boolean;
}

export async function listDepartments(db: SqlExecutor, businessId: string): Promise<string[]> {
  const rows = await db.all<{ department: string }>(
    `SELECT DISTINCT department FROM customers
     WHERE business_id = ? AND status = 'active' AND department IS NOT NULL AND trim(department) <> ''
     ORDER BY department COLLATE NOCASE`,
    [businessId],
  );
  return rows.map((r) => r.department);
}

export async function listCustomers(db: SqlExecutor, businessId: string, filters: CustomerFilters = {}): Promise<CustomerWithBalance[]> {
  const where = ['c.business_id = ?'];
  const params: Array<string | number> = [businessId];
  if (!filters.includeInactive) where.push("c.status = 'active'");
  const dept = (filters.department ?? '').trim();
  if (dept === '__none__') {
    where.push("(c.department IS NULL OR trim(c.department) = '')");
  } else if (dept) {
    where.push('c.department = ? COLLATE NOCASE');
    params.push(dept);
  }
  const term = (filters.search ?? '').trim();
  if (term) {
    where.push("(c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR c.department LIKE ? ESCAPE '\\')");
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    params.push(like, like, like);
  }
  const rows = await db.all<BalanceRow>(`${BALANCE_SQL} WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`, params);
  const list = rows.map(withBalance);
  const result = filters.onlyDebtors ? list.filter((c) => c.balance > 0) : list;
  // Primero quienes más deben.
  return filters.onlyDebtors ? result.sort((a, b) => b.balance - a.balance) : result;
}

/** Total por cobrar del negocio y cuántos clientes tienen deuda. */
export async function receivables(db: SqlExecutor, businessId: string): Promise<{ total: number; debtors: number }> {
  const list = await listCustomers(db, businessId, { onlyDebtors: true, includeInactive: true });
  return { total: list.reduce((s, c) => s + c.balance, 0), debtors: list.length };
}

export interface CreditEntryItem {
  name: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  total: number;
}

export interface CreditEntry {
  saleId: string;
  folio: string;
  date: string;
  saleTotal: number;
  amount: number;
  paid: number;
  remaining: number;
  items: CreditEntryItem[];
}

export interface CustomerStatement {
  customer: CustomerWithBalance;
  entries: CreditEntry[];
  payments: CustomerPayment[];
  /** Si el cliente abonó más de lo que debe (p. ej. por una venta cancelada). */
  creditInFavor: number;
}

/** Reparte los abonos vigentes a las compras más antiguas primero (PEPS). */
export function allocatePayments(
  credits: Array<{ saleId: string; folio: string; date: string; amount: number; saleTotal?: number; items?: CreditEntryItem[] }>,
  totalPaid: number,
): { entries: CreditEntry[]; creditInFavor: number } {
  let left = totalPaid;
  const entries = credits.map((c) => {
    const paid = Math.min(c.amount, left);
    left -= paid;
    return {
      saleId: c.saleId,
      folio: c.folio,
      date: c.date,
      saleTotal: c.saleTotal ?? c.amount,
      amount: c.amount,
      paid,
      remaining: c.amount - paid,
      items: c.items ?? [],
    };
  });
  return { entries, creditInFavor: left };
}

export async function getCustomerStatement(db: SqlExecutor, businessId: string, customerId: string): Promise<CustomerStatement> {
  const customer = await getCustomerWithBalance(db, businessId, customerId);
  const credits = await db.all<{ saleId: string; folio: string; date: string; saleTotal: number; amount: number }>(
    `SELECT s.id AS saleId, s.folio AS folio, s.sale_date AS date, s.total AS saleTotal, cs.amount AS amount
     FROM credit_sales cs JOIN sales s ON s.id = cs.sale_id AND s.business_id = cs.business_id
     WHERE cs.business_id = ? AND cs.customer_id = ? AND s.status = 'completed'
     ORDER BY s.sale_date, s.rowid`,
    [businessId, customerId],
  );
  const details = await db.all<{
    sale_id: string;
    product_name: string;
    quantity: number;
    unit: UnitType;
    unit_price: number;
    total: number;
  }>(
    `SELECT d.sale_id, d.product_name, d.quantity, d.unit, d.unit_price, d.total
     FROM sale_details d
     JOIN credit_sales cs ON cs.sale_id = d.sale_id AND cs.business_id = d.business_id
     JOIN sales s ON s.id = cs.sale_id AND s.business_id = cs.business_id
     WHERE cs.business_id = ? AND cs.customer_id = ? AND s.status = 'completed'
     ORDER BY d.rowid`,
    [businessId, customerId],
  );
  const bySale = new Map<string, CreditEntryItem[]>();
  for (const d of details) {
    const arr = bySale.get(d.sale_id) ?? [];
    arr.push({ name: d.product_name, quantity: d.quantity, unit: d.unit, unitPrice: d.unit_price, total: d.total });
    bySale.set(d.sale_id, arr);
  }
  const payments = await db.all<CustomerPayment>(
    'SELECT * FROM customer_payments WHERE business_id = ? AND customer_id = ? ORDER BY created_at DESC, rowid DESC',
    [businessId, customerId],
  );
  const { entries, creditInFavor } = allocatePayments(
    credits.map((c) => ({ ...c, items: bySale.get(c.saleId) ?? [] })),
    customer.paid_total,
  );
  return { customer, entries, payments, creditInFavor };
}

export interface PaymentInput {
  customerId: string;
  amount: number;
  method: PaymentMethod;
  notes?: string;
  /** Evita duplicar el abono por una doble pulsación. */
  clientRequestId?: string;
  now?: Date;
}

/** Registra un abono. No puede ser mayor que lo que el cliente debe. */
export async function registerCustomerPayment(db: Database, businessId: string, input: PaymentInput): Promise<CustomerPayment> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw validationError('El abono debe ser mayor a cero.');
  return db.transaction(async (tx) => {
    if (input.clientRequestId) {
      const dup = await tx.get<CustomerPayment>('SELECT * FROM customer_payments WHERE business_id = ? AND client_request_id = ?', [
        businessId,
        input.clientRequestId,
      ]);
      if (dup) return dup;
    }
    const customer = await getCustomerWithBalance(tx, businessId, input.customerId);
    if (customer.balance <= 0) throw new AppError('INVALID_STATE', 'Este cliente no tiene saldo pendiente.');
    if (input.amount > customer.balance) {
      throw validationError('El abono no puede ser mayor al saldo pendiente del cliente.');
    }
    const id = uuid();
    const at = (input.now ?? new Date()).toISOString();
    await tx.run(
      `INSERT INTO customer_payments (id, business_id, customer_id, amount, payment_method, notes, status, client_request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [id, businessId, input.customerId, input.amount, input.method, optionalText(input.notes, 'Las notas', 200), input.clientRequestId ?? null, at],
    );
    return (await tx.get<CustomerPayment>('SELECT * FROM customer_payments WHERE id = ?', [id]))!;
  });
}

/** Anula un abono capturado por error: el saldo del cliente vuelve a aumentar. */
export async function voidCustomerPayment(db: Database, businessId: string, paymentId: string, reason: string): Promise<void> {
  const clean = requireText(reason, 'El motivo de anulación', 200);
  if (clean.length < 3) throw validationError('Describe brevemente el motivo de anulación.');
  await db.transaction(async (tx) => {
    const p = await tx.get<CustomerPayment>('SELECT * FROM customer_payments WHERE id = ? AND business_id = ?', [paymentId, businessId]);
    if (!p) throw new AppError('NOT_FOUND', 'No se encontró el abono.');
    if (p.status === 'void') throw new AppError('INVALID_STATE', 'Este abono ya fue anulado.');
    await tx.run("UPDATE customer_payments SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ? AND business_id = ?", [
      clean,
      nowIso(),
      paymentId,
      businessId,
    ]);
  });
}

export interface CreditPeriodSummary {
  creditGiven: number;
  paymentsReceived: number;
}

/** Crédito otorgado y abonos cobrados dentro de un periodo. */
export async function creditPeriodSummary(db: SqlExecutor, businessId: string, range: DateRange): Promise<CreditPeriodSummary> {
  const given = await db.get<{ n: number }>(
    `SELECT COALESCE(SUM(cs.amount), 0) AS n FROM credit_sales cs
     JOIN sales s ON s.id = cs.sale_id AND s.business_id = cs.business_id
     WHERE cs.business_id = ? AND s.status = 'completed' AND s.sale_date >= ? AND s.sale_date < ?`,
    [businessId, range.from, range.to],
  );
  const paid = await db.get<{ n: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS n FROM customer_payments
     WHERE business_id = ? AND status = 'active' AND created_at >= ? AND created_at < ?`,
    [businessId, range.from, range.to],
  );
  return { creditGiven: given?.n ?? 0, paymentsReceived: paid?.n ?? 0 };
}

