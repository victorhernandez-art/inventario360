import type { SqlExecutor } from '../database/types';
import type { Business, DateRange } from '../../types';
import { formatDate, formatDateTime } from '../../utils/dates';
import { centsToDecimal, toCsv } from '../../utils/csv';
import { formatMoney, formatQty, UNIT_SHORT } from '../../utils/money';
import { PAYMENT_LABELS } from '../sales/saleService';
import {
  currentStockReport,
  inventoryValuation,
  productSales,
  salesByPaymentMethod,
  salesSummary,
  stockByCategory,
} from './reportService';
import { getBusinessSettings } from '../settings/settingsService';
import { creditPeriodSummary, receivables } from '../customers/customerService';
import { lowStockProducts, noMovementProducts, outOfStockProducts } from '../inventory/inventoryService';

export type ReportKind = 'sales' | 'products' | 'inventory';

export const REPORT_LABELS: Record<ReportKind, string> = {
  sales: 'Reporte de ventas',
  products: 'Reporte de productos',
  inventory: 'Reporte de inventario',
};

/** Una celda puede ser texto, número o un importe en centavos. */
export type Cell = string | number | { cents: number };

export interface ReportSection {
  heading: string;
  note?: string;
  kpis?: Array<{ label: string; value: Cell }>;
  table?: { headers: string[]; rows: Cell[][]; align?: Array<'l' | 'r'> };
}

export interface ReportDocument {
  kind: ReportKind;
  title: string;
  businessName: string;
  currency: string;
  periodLabel: string | null;
  generatedAt: string;
  sections: ReportSection[];
}

export const GROSS_PROFIT_NOTE =
  'La ganancia es bruta estimada (ventas menos costo histórico de la mercancía vendida). No es utilidad neta contable.';

export function cellText(cell: Cell, currency: string): string {
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number') return formatQty(cell);
  return formatMoney(cell.cents, currency);
}

export function cellCsv(cell: Cell): string | number {
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number') return cell;
  return centsToDecimal(cell.cents);
}

export async function buildReport(
  db: SqlExecutor,
  business: Business,
  kind: ReportKind,
  range: DateRange,
  now: Date = new Date(),
): Promise<ReportDocument> {
  const id = business.id;
  const periodLabel = `${formatDate(range.from)} al ${formatDate(new Date(new Date(range.to).getTime() - 1).toISOString())}`;
  const sections: ReportSection[] = [];

  if (kind === 'sales') {
    const s = await salesSummary(db, id, range);
    sections.push({
      heading: 'Resumen de ventas',
      note: GROSS_PROFIT_NOTE,
      kpis: [
        { label: 'Número de ventas', value: s.salesCount },
        { label: 'Total vendido', value: { cents: s.total } },
        { label: 'Descuentos otorgados', value: { cents: s.discounts } },
        { label: 'Costo estimado de mercancía vendida', value: { cents: s.cost } },
        { label: 'Ganancia bruta estimada', value: { cents: s.grossProfit } },
      ],
    });
    const byMethod = await salesByPaymentMethod(db, id, range);
    sections.push({
      heading: 'Ventas por método de pago',
      table: {
        headers: ['Método', 'Ventas', 'Importe'],
        rows: byMethod.map((m) => [PAYMENT_LABELS[m.method], m.count, { cents: m.amount }]),
        align: ['l', 'r', 'r'],
      },
    });
    const credit = await creditPeriodSummary(db, id, range);
    const owed = await receivables(db, id);
    sections.push({
      heading: 'Crédito y abonos',
      note: 'Las ventas a crédito cuentan como ventas, pero el dinero entra cuando el cliente abona. Lo que se debe es el saldo actual, sin importar el periodo.',
      kpis: [
        { label: 'Crédito otorgado en el periodo', value: { cents: credit.creditGiven } },
        { label: 'Abonos cobrados en el periodo', value: { cents: credit.paymentsReceived } },
        { label: 'Por cobrar a clientes (hoy)', value: { cents: owed.total } },
      ],
    });
    const top = await productSales(db, id, range, 'most', 10);
    sections.push({
      heading: 'Productos más vendidos',
      table: {
        headers: ['Producto', 'Cantidad', 'Ventas', 'Ganancia bruta est.'],
        rows: top.map((r) => [r.name, `${formatQty(r.quantity)} ${UNIT_SHORT[r.unit]}`, { cents: r.revenue }, { cents: r.profit }]),
        align: ['l', 'r', 'r', 'r'],
      },
    });
  }

  if (kind === 'products') {
    const settings = await getBusinessSettings(db, id);
    const most = await productSales(db, id, range, 'most', 15);
    const least = await productSales(db, id, range, 'least', 15);
    sections.push({
      heading: 'Más vendidos',
      table: {
        headers: ['Producto', 'Cantidad', 'Ventas'],
        rows: most.map((r) => [r.name, `${formatQty(r.quantity)} ${UNIT_SHORT[r.unit]}`, { cents: r.revenue }]),
        align: ['l', 'r', 'r'],
      },
    });
    sections.push({
      heading: 'Menos vendidos',
      table: {
        headers: ['Producto', 'Cantidad', 'Ventas'],
        rows: least.map((r) => [r.name, `${formatQty(r.quantity)} ${UNIT_SHORT[r.unit]}`, { cents: r.revenue }]),
        align: ['l', 'r', 'r'],
      },
    });
    const stale = await noMovementProducts(db, id, settings.no_movement_days, now);
    sections.push({
      heading: `Sin movimiento (${settings.no_movement_days} días o más)`,
      table: {
        headers: ['Producto', 'Existencia', 'Último movimiento'],
        rows: stale.map((p) => [p.name, `${formatQty(p.stock)} ${UNIT_SHORT[p.unit]}`, p.last_movement_at ? formatDateTime(p.last_movement_at) : 'Sin movimientos']),
        align: ['l', 'r', 'l'],
      },
    });
    const low = await lowStockProducts(db, id);
    sections.push({
      heading: 'Stock bajo',
      table: {
        headers: ['Producto', 'Existencia', 'Mínimo'],
        rows: low.map((p) => [p.name, `${formatQty(p.stock)} ${UNIT_SHORT[p.unit]}`, formatQty(p.min_stock)]),
        align: ['l', 'r', 'r'],
      },
    });
    const out = await outOfStockProducts(db, id);
    sections.push({
      heading: 'Agotados',
      table: { headers: ['Producto', 'Mínimo'], rows: out.map((p) => [p.name, formatQty(p.min_stock)]), align: ['l', 'r'] },
    });
  }

  if (kind === 'inventory') {
    const v = await inventoryValuation(db, id);
    sections.push({
      heading: 'Valor del inventario',
      kpis: [
        { label: 'Productos activos', value: v.productCount },
        { label: 'Unidades en existencia', value: v.totalUnits },
        { label: 'Valor a precio de compra', value: { cents: v.costValue } },
        { label: 'Valor a precio de venta', value: { cents: v.saleValue } },
      ],
    });
    const cats = await stockByCategory(db, id);
    sections.push({
      heading: 'Existencias por categoría',
      table: {
        headers: ['Categoría', 'Productos', 'Unidades', 'Valor (compra)'],
        rows: cats.map((c) => [c.category, c.products, c.units, { cents: c.costValue }]),
        align: ['l', 'r', 'r', 'r'],
      },
    });
    const stock = await currentStockReport(db, id);
    sections.push({
      heading: 'Existencias actuales',
      table: {
        headers: ['Producto', 'Categoría', 'Existencia', 'P. compra', 'P. venta'],
        rows: stock.map((p) => [p.name, p.category ?? 'Sin categoría', `${formatQty(p.stock)} ${UNIT_SHORT[p.unit]}`, { cents: p.cost_price }, { cents: p.sale_price }]),
        align: ['l', 'l', 'r', 'r', 'r'],
      },
    });
  }

  return {
    kind,
    title: REPORT_LABELS[kind],
    businessName: business.name,
    currency: business.currency,
    periodLabel: kind === 'inventory' ? null : periodLabel,
    generatedAt: formatDateTime(now.toISOString()),
    sections,
  };
}

/** CSV para Excel: importes como decimales simples, UTF-8 con BOM. */
export function reportToCsv(doc: ReportDocument): string {
  const rows: Array<Array<string | number>> = [
    [doc.title],
    ['Negocio', doc.businessName],
    ...(doc.periodLabel ? [['Periodo', doc.periodLabel] as Array<string | number>] : []),
    ['Generado', doc.generatedAt],
    [],
  ];
  for (const section of doc.sections) {
    rows.push([section.heading]);
    if (section.note) rows.push([section.note]);
    for (const k of section.kpis ?? []) rows.push([k.label, cellCsv(k.value)]);
    if (section.table) {
      rows.push(section.table.headers);
      for (const r of section.table.rows) rows.push(r.map(cellCsv));
    }
    rows.push([]);
  }
  return toCsv(rows);
}

export function reportFileName(doc: ReportDocument, ext: 'pdf' | 'csv', date = new Date()): string {
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `${doc.kind}-${stamp}.${ext}`;
}
