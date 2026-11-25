import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb';
import { seedBusiness, seedProduct } from './helpers/fixtures';
import { cancelSale, confirmSale, getSaleWithDetails, listSales } from '../src/services/sales/saleService';
import { computeCart, computePayments } from '../src/services/sales/cart';
import { getProduct, updatePrices } from '../src/services/products/productService';
import { listMovements } from '../src/services/inventory/inventoryService';
import { productSales, salesByPaymentMethod, salesSummary } from '../src/services/reports/reportService';
import { uuid } from '../src/utils/ids';
import { parseMoney, lineAmount } from '../src/utils/money';

const wide = { from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' };

describe('cálculos monetarios', () => {
  it('convierte texto a centavos sin punto flotante', () => {
    expect(parseMoney('12.50')).toBe(1250);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('1,250.75')).toBe(125075);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('19.99')).toBe(1999);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('-3')).toBeNull();
    expect(parseMoney('1.234')).toBeNull();
  });

  it('calcula renglones con cantidades decimales', () => {
    expect(lineAmount(0.5, 1999)).toBe(1000);
    expect(lineAmount(3, 1999)).toBe(5997);
    expect(lineAmount(1.25, 8000)).toBe(10000);
  });

  it('calcula subtotal, descuentos y total del carrito', () => {
    const cart = computeCart(
      [
        { productId: 'a', name: 'A', unit: 'piece', quantity: 2, unitPrice: 1050, discount: 100 },
        { productId: 'b', name: 'B', unit: 'kg', quantity: 1.5, unitPrice: 2000, discount: 0 },
      ],
      200,
    );
    expect(cart.subtotal).toBe(2100 + 3000);
    expect(cart.lineDiscounts).toBe(100);
    expect(cart.discount).toBe(300);
    expect(cart.total).toBe(4800);
  });

  it('rechaza descuentos negativos o mayores al importe', () => {
    const line = { productId: 'a', name: 'A', unit: 'piece' as const, quantity: 1, unitPrice: 1000, discount: 0 };
    expect(() => computeCart([{ ...line, discount: -1 }])).toThrow(/negativo/);
    expect(() => computeCart([{ ...line, discount: 1001 }])).toThrow(/mayor/);
    expect(() => computeCart([line], 1001)).toThrow(/mayor/);
    expect(() => computeCart([line], -5)).toThrow(/negativo/);
    expect(() => computeCart([{ ...line, quantity: 0 }])).toThrow(/mayor a cero/);
    expect(() => computeCart([{ ...line, quantity: 1.5 }])).toThrow(/unidades completas/);
  });

  it('calcula cambio y valida pagos', () => {
    expect(computePayments(8500, [{ method: 'cash', amount: 10000 }])).toMatchObject({ change: 1500, amountReceived: 10000, method: 'cash' });
    expect(() => computePayments(8500, [{ method: 'cash', amount: 8000 }])).toThrow(/no cubre/);
    expect(() => computePayments(8500, [{ method: 'card', amount: 9000 }])).toThrow(/exceder/);
    expect(computePayments(8500, [{ method: 'transfer', amount: 8500 }])).toMatchObject({ change: 0, method: 'transfer' });
    const mixed = computePayments(10000, [
      { method: 'card', amount: 4000 },
      { method: 'cash', amount: 7000 },
    ]);
    expect(mixed).toMatchObject({ method: 'mixed', change: 1000, amountReceived: 11000 });
    expect(mixed.applied).toEqual([
      { method: 'card', amount: 4000 },
      { method: 'cash', amount: 6000 },
    ]);
  });
});

describe('ventas', () => {
  async function setup() {
    const db = await createTestDb();
    const biz = await seedBusiness(db);
    const a = await seedProduct(db, biz.id, { name: 'Cuaderno', cost_price: 1000, sale_price: 2000, stock: 10 });
    const b = await seedProduct(db, biz.id, { name: 'Pluma', cost_price: 300, sale_price: 800, stock: 20 });
    return { db, biz, a, b };
  }

  it('registra venta en efectivo con cambio, detalle, pago y movimientos', async () => {
    const { db, biz, a, b } = await setup();
    const res = await confirmSale(db, biz.id, {
      clientRequestId: uuid(),
      items: [
        { productId: a.id, quantity: 2 },
        { productId: b.id, quantity: 3, discount: 400 },
      ],
      generalDiscount: 100,
      payments: [{ method: 'cash', amount: 10000 }],
    });
    // subtotal 4000 + 2400 = 6400; descuento 400 + 100; total 5900
    expect(res.sale).toMatchObject({
      folio: 'V-000001', subtotal: 6400, discount: 500, total: 5900, payment_method: 'cash',
      amount_received: 10000, change_amount: 4100, status: 'completed',
    });
    expect(res.details).toHaveLength(2);
    expect(res.details[0]).toMatchObject({ product_name: 'Cuaderno', unit_cost: 1000, unit_price: 2000, total: 4000, cost_total: 2000 });
    expect(res.payments).toEqual([expect.objectContaining({ payment_method: 'cash', amount: 5900 })]);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(8);
    expect((await getProduct(db, biz.id, b.id)).stock).toBe(17);
    const movs = await listMovements(db, biz.id, { productId: a.id });
    expect(movs[0]).toMatchObject({ movement_type: 'sale_out', quantity: -2, previous_stock: 10, resulting_stock: 8, reference_id: res.sale.id });
  });

  it('soporta transferencia y tarjeta, y genera folios consecutivos', async () => {
    const { db, biz, a } = await setup();
    const t = await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'transfer', amount: 2000 }] });
    const c = await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'card', amount: 2000 }] });
    expect([t.sale.folio, c.sale.folio]).toEqual(['V-000001', 'V-000002']);
    expect(t.sale.payment_method).toBe('transfer');
    expect(c.sale.change_amount).toBe(0);
    const byMethod = await salesByPaymentMethod(db, biz.id, wide);
    expect(byMethod.map((m) => m.method).sort()).toEqual(['card', 'transfer']);
  });

  it('rechaza ventas sin existencias suficientes sin guardar nada', async () => {
    const { db, biz, a, b } = await setup();
    await expect(
      confirmSale(db, biz.id, {
        clientRequestId: uuid(),
        items: [
          { productId: b.id, quantity: 5 },
          { productId: a.id, quantity: 11 },
        ],
        payments: [{ method: 'cash', amount: 999999 }],
      }),
    ).rejects.toThrow(/insuficiente/);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(10);
    expect((await getProduct(db, biz.id, b.id)).stock).toBe(20);
    expect(await listSales(db, biz.id)).toHaveLength(0);
    const counter = await db.get<{ last_folio: number }>('SELECT last_folio FROM businesses WHERE id = ?', [biz.id]);
    expect(counter?.last_folio).toBe(0);
  });

  it('valida existencias acumuladas cuando el mismo producto aparece en varios renglones', async () => {
    const { db, biz, a } = await setup();
    await expect(
      confirmSale(db, biz.id, {
        clientRequestId: uuid(),
        items: [{ productId: a.id, quantity: 6 }, { productId: a.id, quantity: 6 }],
        payments: [{ method: 'cash', amount: 999999 }],
      }),
    ).rejects.toThrow(/insuficiente/);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(10);
  });

  it('evita ventas duplicadas con el mismo identificador de solicitud', async () => {
    const { db, biz, a } = await setup();
    const id = uuid();
    const input = { clientRequestId: id, items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash' as const, amount: 2000 }] };
    const [r1, r2] = await Promise.all([confirmSale(db, biz.id, input), confirmSale(db, biz.id, input)]);
    expect(r1.sale.id).toBe(r2.sale.id);
    expect([r1.duplicate, r2.duplicate].sort()).toEqual([false, true]);
    expect(await listSales(db, biz.id)).toHaveLength(1);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(9);
  });

  it('valida datos de la venta', async () => {
    const { db, biz, a } = await setup();
    const base = { clientRequestId: uuid(), payments: [{ method: 'cash' as const, amount: 99999 }] };
    await expect(confirmSale(db, biz.id, { ...base, items: [] })).rejects.toThrow(/al menos un producto/);
    await expect(confirmSale(db, biz.id, { ...base, clientRequestId: uuid(), items: [{ productId: a.id, quantity: 0 }] })).rejects.toThrow(/mayor a cero/);
    await expect(confirmSale(db, biz.id, { ...base, clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1, discount: 5000 }] })).rejects.toThrow(/mayor/);
    await expect(confirmSale(db, biz.id, { ...base, clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash', amount: 100 }] })).rejects.toThrow(/no cubre/);
    expect(await listSales(db, biz.id)).toHaveLength(0);
  });

  it('conserva precios y costos históricos aunque cambie el producto', async () => {
    const { db, biz, a } = await setup();
    const sale = await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    await updatePrices(db, biz.id, a.id, { cost_price: 1800, sale_price: 5000 });
    const again = await getSaleWithDetails(db, biz.id, sale.sale.id);
    expect(again.details[0]).toMatchObject({ unit_price: 2000, unit_cost: 1000 });
    const summary = await salesSummary(db, biz.id, wide);
    expect(summary).toMatchObject({ total: 2000, cost: 1000, grossProfit: 1000, salesCount: 1 });
  });

  it('cancela la venta, repone inventario, conserva historial y la excluye de reportes', async () => {
    const { db, biz, a, b } = await setup();
    const sale = await confirmSale(db, biz.id, {
      clientRequestId: uuid(),
      items: [{ productId: a.id, quantity: 4 }, { productId: b.id, quantity: 2 }],
      payments: [{ method: 'cash', amount: 20000 }],
    });
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(6);
    await expect(cancelSale(db, biz.id, sale.sale.id, '')).rejects.toThrow(/obligatorio/);
    const cancelled = await cancelSale(db, biz.id, sale.sale.id, 'Cliente se arrepintió');
    expect(cancelled.sale).toMatchObject({ status: 'cancelled', cancellation_reason: 'Cliente se arrepintió' });
    expect(cancelled.details).toHaveLength(2);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(10);
    expect((await getProduct(db, biz.id, b.id)).stock).toBe(20);
    const movs = await listMovements(db, biz.id, { productId: a.id });
    expect(movs.map((m) => m.movement_type)).toEqual(['sale_cancel_reversal', 'sale_out', 'initial_stock']);
    expect((await salesSummary(db, biz.id, wide)).salesCount).toBe(0);
    expect((await listSales(db, biz.id, { status: 'cancelled' }))).toHaveLength(1);
    await expect(cancelSale(db, biz.id, sale.sale.id, 'otra vez')).rejects.toThrow(/ya fue cancelada/);
    expect((await getProduct(db, biz.id, a.id)).stock).toBe(10);
  });

  it('protege las ventas: no se borran ni se alteran sus importes', async () => {
    const { db, biz, a } = await setup();
    const sale = await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    await expect(db.run('DELETE FROM sales WHERE id = ?', [sale.sale.id])).rejects.toThrow(/cancelación/);
    await expect(db.run('UPDATE sales SET total = 1 WHERE id = ?', [sale.sale.id])).rejects.toThrow(/no se pueden modificar/);
    await expect(db.run('UPDATE sale_details SET unit_price = 1 WHERE sale_id = ?', [sale.sale.id])).rejects.toThrow(/no se puede modificar/);
    await expect(db.run('DELETE FROM sale_details WHERE sale_id = ?', [sale.sale.id])).rejects.toThrow(/no se puede eliminar/);
  });

  it('busca por folio y filtra por fecha', async () => {
    const { db, biz, a } = await setup();
    await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 1 }], payments: [{ method: 'cash', amount: 2000 }] });
    expect((await listSales(db, biz.id, { folio: '000002' })).map((s) => s.folio)).toEqual(['V-000002']);
    expect(await listSales(db, biz.id, { range: { from: '2001-01-01T00:00:00.000Z', to: '2001-01-02T00:00:00.000Z' } })).toHaveLength(0);
    expect(await listSales(db, biz.id, { range: wide })).toHaveLength(2);
  });

  it('reporta productos más y menos vendidos', async () => {
    const { db, biz, a, b } = await setup();
    await confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: a.id, quantity: 5 }, { productId: b.id, quantity: 1 }], payments: [{ method: 'cash', amount: 99999 }] });
    const most = await productSales(db, biz.id, wide, 'most');
    expect(most.map((r) => r.name)).toEqual(['Cuaderno', 'Pluma']);
    expect(most[0]).toMatchObject({ quantity: 5, revenue: 10000, profit: 5000 });
    const least = await productSales(db, biz.id, wide, 'least');
    expect(least[0].name).toBe('Pluma');
  });
});
