import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { seedBusiness, seedProduct } from './helpers/fixtures';
import { confirmSale } from '../src/services/sales/saleService';
import { getBusiness } from '../src/services/business/businessService';
import { getBusinessSettings, saveBusinessSettings } from '../src/services/settings/settingsService';
import { buildTicketModel, renderTicketPdf, ticketFileName } from '../src/services/pdf/ticketPdf';
import { renderReportPdf } from '../src/services/pdf/reportPdf';
import { buildReport, reportToCsv } from '../src/services/reports/reportDocument';
import { createDemoBusiness, deleteDemoBusiness } from '../src/services/business/demoService';
import { listBusinesses } from '../src/services/business/businessService';
import { listProducts } from '../src/services/products/productService';
import { dashboardStats, inventoryValuation, stockByCategory } from '../src/services/reports/reportService';
import { rangeFor } from '../src/utils/dates';
import { toCsv } from '../src/utils/csv';
import { uuid } from '../src/utils/ids';

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

async function saleSetup() {
  const db = await createTestDb();
  const biz = await seedBusiness(db, 'Mi Papelería');
  const p1 = await seedProduct(db, biz.id, { name: 'Cuaderno profesional', cost_price: 2800, sale_price: 4500, stock: 10 });
  const p2 = await seedProduct(db, biz.id, { name: 'Pluma azul', cost_price: 400, sale_price: 900, stock: 10 });
  const sale = await confirmSale(db, biz.id, {
    clientRequestId: uuid(),
    items: [{ productId: p1.id, quantity: 2, discount: 500 }, { productId: p2.id, quantity: 3 }],
    payments: [{ method: 'cash', amount: 20000 }],
  });
  return { db, biz, p1, p2, sale };
}

describe('comprobantes', () => {
  it('construye el ticket con negocio, folio, productos, totales y pago', async () => {
    const { db, biz, sale } = await saleSetup();
    const business = await getBusiness(db, biz.id);
    const settings = await getBusinessSettings(db, biz.id);
    const model = buildTicketModel(business, settings, sale);
    expect(model.businessName).toBe('Mi Papelería');
    expect(model.folio).toBe('V-000001');
    expect(model.phone).toBe('5512345678');
    expect(model.lines).toHaveLength(2);
    expect(model.lines[0]).toMatchObject({ name: 'Cuaderno profesional', unitPriceText: '$45.00', totalText: '$90.00' });
    expect(model.lines[0].discountText).toContain('$5.00');
    // subtotal 9000+2700=11700, descuento 500, total 11200
    expect(model.subtotalText).toBe('$117.00');
    expect(model.totalText).toBe('$112.00');
    expect(model.paymentLabel).toBe('Efectivo');
    expect(model.receivedText).toBe('$200.00');
    expect(model.changeText).toBe('$88.00');
    expect(model.disclaimer).toBe('Comprobante informativo.');
    expect(model.disclaimer).not.toMatch(/factura fiscal/i);
  });

  it('genera un PDF válido con el contenido del ticket', async () => {
    const { db, biz, sale } = await saleSetup();
    await saveBusinessSettings(db, biz.id, { ticket_message: 'Vuelve pronto' });
    const model = buildTicketModel(await getBusiness(db, biz.id), await getBusinessSettings(db, biz.id), sale);
    const pdf = renderTicketPdf(model);
    expect(pdfText(pdf.slice(0, 5))).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1500);
    const text = pdfText(pdf);
    for (const s of ['Mi Papeler', 'V-000001', 'Cuaderno profesional', '112.00', 'Vuelve pronto', 'Comprobante informativo']) {
      expect(text).toContain(s);
    }
    expect(text).not.toMatch(/factura fiscal/i);
    expect(ticketFileName(sale.sale.folio)).toBe('Ticket-V-000001.pdf');
  });

  it('marca el ticket de una venta cancelada', async () => {
    const { db, biz, sale } = await saleSetup();
    const { cancelSale } = await import('../src/services/sales/saleService');
    const cancelled = await cancelSale(db, biz.id, sale.sale.id, 'Error de captura');
    const model = buildTicketModel(await getBusiness(db, biz.id), await getBusinessSettings(db, biz.id), cancelled);
    expect(model.status).toBe('cancelled');
    expect(pdfText(renderTicketPdf(model))).toContain('VENTA CANCELADA');
  });
});

describe('reportes', () => {
  it('calcula indicadores de ventas, ganancia bruta con costo histórico y método de pago', async () => {
    const { db, biz } = await saleSetup();
    const business = await getBusiness(db, biz.id);
    const report = await buildReport(db, business, 'sales', rangeFor('today'));
    const summary = report.sections[0].kpis!;
    const byLabel = Object.fromEntries(summary.map((k) => [k.label, k.value]));
    expect(byLabel['Número de ventas']).toBe(1);
    expect(byLabel['Total vendido']).toEqual({ cents: 11200 });
    expect(byLabel['Descuentos otorgados']).toEqual({ cents: 500 });
    // costo: 2*2800 + 3*400 = 6800 ; ganancia 11200 - 6800
    expect(byLabel['Costo estimado de mercancía vendida']).toEqual({ cents: 6800 });
    expect(byLabel['Ganancia bruta estimada']).toEqual({ cents: 4400 });
    expect(report.sections[0].note).toMatch(/bruta estimada/);
    expect(report.sections[1].table!.rows).toEqual([['Efectivo', 1, { cents: 11200 }]]);
  });

  it('exporta CSV compatible con Excel y PDF', async () => {
    const { db, biz } = await saleSetup();
    const report = await buildReport(db, await getBusiness(db, biz.id), 'sales', rangeFor('today'));
    const csv = reportToCsv(report);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('Total vendido,112.00');
    expect(csv).toContain('\r\n');
    expect(csv).toContain('Cuaderno profesional');
    const pdf = renderReportPdf(report);
    expect(pdfText(pdf.slice(0, 5))).toBe('%PDF-');
    expect(pdfText(pdf)).toContain('Reporte de ventas');
  });

  it('escapa comas, comillas y fórmulas en el CSV', () => {
    const csv = toCsv([['a,b', 'dice "hola"', '=SUM(A1)', 12]]);
    expect(csv).toContain('"a,b","dice ""hola""",\'=SUM(A1),12');
  });

  it('reporta valor del inventario y existencias por categoría', async () => {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    await seedProduct(db, biz.id, { name: 'A', cost_price: 1000, sale_price: 1500, stock: 4 });
    await seedProduct(db, biz.id, { name: 'B', cost_price: 250, sale_price: 400, stock: 2.5, unit: 'kg' });
    await seedProduct(db, biz.id, { name: 'C', stock: 0 });
    const v = await inventoryValuation(db, biz.id);
    expect(v).toMatchObject({ productCount: 3, totalUnits: 6.5, costValue: 4000 + 625, saleValue: 6000 + 1000 });
    expect((await stockByCategory(db, biz.id))[0]).toMatchObject({ category: 'Sin categoría', products: 3 });
  });

  it('el tablero consulta datos reales del día', async () => {
    const { db, biz } = await saleSetup();
    const stats = await dashboardStats(db, biz.id);
    expect(stats).toMatchObject({ salesToday: 1, revenueToday: 11200, grossProfitToday: 4400, productCount: 2, totalSales: 1 });
    const empty = await seedBusiness(db, 'Vacío');
    expect(await dashboardStats(db, empty.id)).toMatchObject({ salesToday: 0, revenueToday: 0, productCount: 0 });
  });
});

describe('negocio DEMO', () => {
  it('se crea marcado como DEMO y se elimina sin afectar negocios reales', async () => {
    const db = await createTestDb();
    const real = await seedBusiness(db, 'Real');
    const realProduct = await seedProduct(db, real.id, { name: 'Real', stock: 5 });
    const demo = await createDemoBusiness(db);
    expect(demo.name).toMatch(/^DEMO/);
    expect(demo.is_demo).toBe(1);
    expect((await listProducts(db, demo.id)).length).toBeGreaterThan(5);
    expect((await dashboardStats(db, demo.id)).totalSales).toBe(3);

    await expect(deleteDemoBusiness(db, real.id)).rejects.toThrow(/DEMO/);
    await deleteDemoBusiness(db, demo.id);
    const left = await listBusinesses(db);
    expect(left.map((b) => b.name)).toEqual(['Real']);
    expect((await listProducts(db, real.id)).map((p) => p.id)).toEqual([realProduct.id]);
    const orphan = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM inventory_movements WHERE business_id = ?', [demo.id]);
    expect(orphan?.n).toBe(0);
    // las protecciones siguen activas después del mantenimiento
    await expect(db.run('DELETE FROM inventory_movements')).rejects.toThrow(/no se puede eliminar/);
  });
});
