import type { SqlExecutor } from '../database/types';
import type { DateRange, PaymentMethod, UnitType } from '../../types';
import { startOfDay, addDays } from '../../utils/dates';

export interface SalesSummary {
  salesCount: number;
  total: number;
  subtotal: number;
  discounts: number;
  cost: number;
  grossProfit: number;
}

export async function salesSummary(db: SqlExecutor, businessId: string, range: DateRange): Promise<SalesSummary> {
  const sales = await db.get<{ n: number; total: number; subtotal: number; discount: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(subtotal), 0) AS subtotal, COALESCE(SUM(discount), 0) AS discount
     FROM sales WHERE business_id = ? AND status = 'completed' AND sale_date >= ? AND sale_date < ?`,
    [businessId, range.from, range.to],
  );
  // El costo usa el costo histórico guardado en cada renglón vendido.
  const cost = await db.get<{ cost: number }>(
    `SELECT COALESCE(SUM(d.cost_total), 0) AS cost
     FROM sale_details d JOIN sales s ON s.id = d.sale_id AND s.business_id = d.business_id
     WHERE s.business_id = ? AND s.status = 'completed' AND s.sale_date >= ? AND s.sale_date < ?`,
    [businessId, range.from, range.to],
  );
  const total = sales?.total ?? 0;
  const costTotal = cost?.cost ?? 0;
  return {
    salesCount: sales?.n ?? 0,
    total,
    subtotal: sales?.subtotal ?? 0,
    discounts: sales?.discount ?? 0,
    cost: costTotal,
    grossProfit: total - costTotal,
  };
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  amount: number;
  count: number;
}

export async function salesByPaymentMethod(db: SqlExecutor, businessId: string, range: DateRange): Promise<PaymentBreakdownRow[]> {
  return db.all<PaymentBreakdownRow>(
    `SELECT p.payment_method AS method, COALESCE(SUM(p.amount), 0) AS amount, COUNT(DISTINCT p.sale_id) AS count
     FROM sale_payments p JOIN sales s ON s.id = p.sale_id AND s.business_id = p.business_id
     WHERE s.business_id = ? AND s.status = 'completed' AND s.sale_date >= ? AND s.sale_date < ?
     GROUP BY p.payment_method ORDER BY amount DESC`,
    [businessId, range.from, range.to],
  );
}

export interface ProductSalesRow {
  product_id: string;
  name: string;
  unit: UnitType;
  quantity: number;
  revenue: number;
  profit: number;
}

export async function productSales(
  db: SqlExecutor,
  businessId: string,
  range: DateRange,
  order: 'most' | 'least',
  limit = 20,
): Promise<ProductSalesRow[]> {
  // "Menos vendidos" incluye productos activos sin ventas en el periodo.
  return db.all<ProductSalesRow>(
    `SELECT p.id AS product_id, p.name AS name, p.unit AS unit,
       COALESCE(SUM(d.quantity), 0) AS quantity,
       COALESCE(SUM(d.total), 0) AS revenue,
       COALESCE(SUM(d.total - d.cost_total), 0) AS profit
     FROM products p
     LEFT JOIN (
       SELECT d.* FROM sale_details d JOIN sales s ON s.id = d.sale_id AND s.business_id = d.business_id
       WHERE s.business_id = ? AND s.status = 'completed' AND s.sale_date >= ? AND s.sale_date < ?
     ) d ON d.product_id = p.id AND d.business_id = p.business_id
     WHERE p.business_id = ? AND p.status = 'active'
     GROUP BY p.id
     ${order === 'most' ? 'HAVING quantity > 0' : ''}
     ORDER BY quantity ${order === 'most' ? 'DESC' : 'ASC'}, p.name COLLATE NOCASE
     LIMIT ?`,
    [businessId, range.from, range.to, businessId, limit],
  );
}

export interface InventoryValuation {
  productCount: number;
  totalUnits: number;
  costValue: number;
  saleValue: number;
}

export async function inventoryValuation(db: SqlExecutor, businessId: string): Promise<InventoryValuation> {
  const row = await db.get<{ n: number; units: number; cost: number; sale: number }>(
    `SELECT COUNT(*) AS n,
       COALESCE(SUM(CASE WHEN stock > 0 THEN stock ELSE 0 END), 0) AS units,
       COALESCE(SUM(CASE WHEN stock > 0 THEN CAST(ROUND(stock * cost_price) AS INTEGER) ELSE 0 END), 0) AS cost,
       COALESCE(SUM(CASE WHEN stock > 0 THEN CAST(ROUND(stock * sale_price) AS INTEGER) ELSE 0 END), 0) AS sale
     FROM products WHERE business_id = ? AND status = 'active'`,
    [businessId],
  );
  return {
    productCount: row?.n ?? 0,
    totalUnits: row?.units ?? 0,
    costValue: row?.cost ?? 0,
    saleValue: row?.sale ?? 0,
  };
}

export interface CategoryStockRow {
  category: string;
  products: number;
  units: number;
  costValue: number;
}

export async function stockByCategory(db: SqlExecutor, businessId: string): Promise<CategoryStockRow[]> {
  return db.all<CategoryStockRow>(
    `SELECT COALESCE(c.name, 'Sin categoría') AS category, COUNT(*) AS products,
       COALESCE(SUM(CASE WHEN p.stock > 0 THEN p.stock ELSE 0 END), 0) AS units,
       COALESCE(SUM(CASE WHEN p.stock > 0 THEN CAST(ROUND(p.stock * p.cost_price) AS INTEGER) ELSE 0 END), 0) AS costValue
     FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.business_id = p.business_id
     WHERE p.business_id = ? AND p.status = 'active'
     GROUP BY c.id ORDER BY category COLLATE NOCASE`,
    [businessId],
  );
}

export interface ExistenceRow {
  name: string;
  category: string | null;
  unit: UnitType;
  stock: number;
  min_stock: number;
  cost_price: number;
  sale_price: number;
}

export async function currentStockReport(db: SqlExecutor, businessId: string): Promise<ExistenceRow[]> {
  return db.all<ExistenceRow>(
    `SELECT p.name, c.name AS category, p.unit, p.stock, p.min_stock, p.cost_price, p.sale_price
     FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.business_id = p.business_id
     WHERE p.business_id = ? AND p.status = 'active' ORDER BY p.name COLLATE NOCASE`,
    [businessId],
  );
}

export interface DashboardStats {
  salesToday: number;
  revenueToday: number;
  grossProfitToday: number;
  productCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalSales: number;
}

export async function dashboardStats(db: SqlExecutor, businessId: string, now: Date = new Date()): Promise<DashboardStats> {
  const today = startOfDay(now);
  const range: DateRange = { from: today.toISOString(), to: addDays(today, 1).toISOString() };
  const summary = await salesSummary(db, businessId, range);
  const counts = await db.get<{ products: number; low: number; out: number }>(
    `SELECT COUNT(*) AS products,
       COALESCE(SUM(CASE WHEN stock > 0 AND stock <= min_stock THEN 1 ELSE 0 END), 0) AS low,
       COALESCE(SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END), 0) AS out
     FROM products WHERE business_id = ? AND status = 'active'`,
    [businessId],
  );
  const total = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales WHERE business_id = ? AND status = 'completed'", [businessId]);
  return {
    salesToday: summary.salesCount,
    revenueToday: summary.total,
    grossProfitToday: summary.grossProfit,
    productCount: counts?.products ?? 0,
    lowStockCount: counts?.low ?? 0,
    outOfStockCount: counts?.out ?? 0,
    totalSales: total?.n ?? 0,
  };
}

export interface DailyPoint {
  day: string;
  total: number;
  count: number;
}

/** Ventas agrupadas por día local del dispositivo. */
export async function salesByDay(db: SqlExecutor, businessId: string, range: DateRange): Promise<DailyPoint[]> {
  const rows = await db.all<{ sale_date: string; total: number }>(
    "SELECT sale_date, total FROM sales WHERE business_id = ? AND status = 'completed' AND sale_date >= ? AND sale_date < ? ORDER BY sale_date",
    [businessId, range.from, range.to],
  );
  const map = new Map<string, DailyPoint>();
  const pad = (n: number) => String(n).padStart(2, '0');
  for (let d = new Date(range.from); d < new Date(range.to); d = addDays(d, 1)) {
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    map.set(key, { day: key, total: 0, count: 0 });
  }
  for (const r of rows) {
    const d = new Date(r.sale_date);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const point = map.get(key) ?? { day: key, total: 0, count: 0 };
    point.total += r.total;
    point.count += 1;
    map.set(key, point);
  }
  return [...map.values()];
}
