import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { createTestDb } from './helpers/testDb';
import { MemoryFileStore } from './helpers/memoryFileStore';
import { seedBusiness, seedProduct } from './helpers/fixtures';
import { cancelSale, confirmSale, getSaleWithDetails } from '../src/services/sales/saleService';
import { getProduct } from '../src/services/products/productService';
import { salesByPaymentMethod, salesSummary } from '../src/services/reports/reportService';
import { createBackup, restoreBackup } from '../src/services/backup/backupService';
import {
  allocatePayments,
  createCustomer,
  creditPeriodSummary,
  getCustomerStatement,
  getCustomerWithBalance,
  listCustomers,
  listDepartments,
  receivables,
  registerCustomerPayment,
  setCustomerStatus,
  voidCustomerPayment,
} from '../src/services/customers/customerService';
import { uuid } from '../src/utils/ids';

const wide = { from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' };

async function setup() {
  const db = await createTestDb();
  const biz = await seedBusiness(db);
  const product = await seedProduct(db, biz.id, { name: 'Chicharrón', stock: 20, sale_price: 1000, cost_price: 600 });
  const customer = await createCustomer(db, biz.id, { name: 'Doña Mary', phone: '5511112222' });
  const sell = (qty: number, payments: Array<{ method: 'cash'; amount: number }> = [], customerId = customer.id) =>
    confirmSale(db, biz.id, { clientRequestId: uuid(), items: [{ productId: product.id, quantity: qty }], payments, credit: { customerId } });
  return { db, biz, product, customer, sell };
}

describe('ventas a crédito', () => {
  it('registra una venta totalmente a crédito: descuenta inventario y genera deuda', async () => {
    const { db, biz, product, customer, sell } = await setup();
    const res = await sell(3);
    expect(res.sale.total).toBe(3000);
    expect(res.payments).toHaveLength(0);
    expect(res.credit).toMatchObject({ customer_name: 'Doña Mary', amount: 3000 });
    expect((await getProduct(db, biz.id, product.id)).stock).toBe(17);
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(3000);
    // La venta cuenta como venta, pero no como dinero cobrado.
    expect((await salesSummary(db, biz.id, wide)).total).toBe(3000);
    expect(await salesByPaymentMethod(db, biz.id, wide)).toHaveLength(0);
  });

  it('acepta un pago inicial y deja el resto a crédito', async () => {
    const { db, biz, customer, sell } = await setup();
    const res = await sell(5, [{ method: 'cash', amount: 2000 }]);
    expect(res.credit?.amount).toBe(3000);
    expect(res.sale.payment_method).toBe('cash');
    expect(res.sale.change_amount).toBe(0);
    expect(await salesByPaymentMethod(db, biz.id, wide)).toMatchObject([{ method: 'cash', amount: 2000 }]);
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(3000);
  });

  it('rechaza pago inicial que cubre todo el total y clientes inexistentes o de otro negocio', async () => {
    const { db, sell } = await setup();
    await expect(sell(1, [{ method: 'cash', amount: 1000 }])).rejects.toThrow(/cubre todo/);
    await expect(sell(1, [], uuid())).rejects.toThrow(/cliente/);
    const other = await seedBusiness(db, 'Otro negocio');
    const foreign = await createCustomer(db, other.id, { name: 'Ajeno' });
    await expect(sell(1, [], foreign.id)).rejects.toThrow();
  });
});

describe('abonos', () => {
  it('descuenta abonos hasta dejar el saldo en cero, sin permitir pasarse', async () => {
    const { db, biz, customer, sell } = await setup();
    await sell(3); // 3000
    await sell(2); // 2000
    const c = await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1500, method: 'cash' });
    expect(c.amount).toBe(1500);
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(3500);
    await expect(registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 3501, method: 'cash' })).rejects.toThrow(/mayor/);
    await expect(registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 0, method: 'cash' })).rejects.toThrow();
    await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 3500, method: 'transfer' });
    const after = await getCustomerWithBalance(db, biz.id, customer.id);
    expect(after.balance).toBe(0);
    await expect(registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 100, method: 'cash' })).rejects.toThrow(/no tiene saldo/);
    expect((await receivables(db, biz.id)).total).toBe(0);
  });

  it('reparte los abonos a las compras más antiguas primero', async () => {
    const { db, biz, customer, sell } = await setup();
    const first = await sell(3); // 3000
    const second = await sell(2); // 2000
    await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 3500, method: 'cash' });
    const st = await getCustomerStatement(db, biz.id, customer.id);
    expect(st.entries.map((e) => [e.saleId, e.paid, e.remaining])).toEqual([
      [first.sale.id, 3000, 0],
      [second.sale.id, 500, 1500],
    ]);
    expect(st.entries[0].items).toMatchObject([{ name: 'Chicharrón', quantity: 3, unitPrice: 1000, total: 3000 }]);
    expect(st.customer.balance).toBe(1500);
  });

  it('evita duplicar un abono por doble pulsación', async () => {
    const { db, biz, customer, sell } = await setup();
    await sell(3);
    const req = uuid();
    const a = await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1000, method: 'cash', clientRequestId: req });
    const b = await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1000, method: 'cash', clientRequestId: req });
    expect(b.id).toBe(a.id);
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(2000);
  });

  it('anular un abono devuelve la deuda; los importes no se pueden editar ni borrar', async () => {
    const { db, biz, customer, sell } = await setup();
    await sell(3);
    const p = await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1000, method: 'cash' });
    await expect(db.run('UPDATE customer_payments SET amount = 1 WHERE id = ?', [p.id])).rejects.toThrow();
    await expect(db.run('DELETE FROM customer_payments WHERE id = ?', [p.id])).rejects.toThrow();
    await expect(voidCustomerPayment(db, biz.id, p.id, 'x')).rejects.toThrow();
    await voidCustomerPayment(db, biz.id, p.id, 'Me equivoqué de cliente');
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(3000);
    await expect(voidCustomerPayment(db, biz.id, p.id, 'otra vez')).rejects.toThrow(/anulado/);
  });

  it('cancelar una venta a crédito reduce la deuda y regresa el inventario', async () => {
    const { db, biz, product, customer, sell } = await setup();
    const s1 = await sell(3);
    await sell(2);
    await cancelSale(db, biz.id, s1.sale.id, 'Cliente se arrepintió');
    expect((await getCustomerWithBalance(db, biz.id, customer.id)).balance).toBe(2000);
    expect((await getProduct(db, biz.id, product.id)).stock).toBe(18);
    expect((await getSaleWithDetails(db, biz.id, s1.sale.id)).credit?.amount).toBe(3000);
  });

  it('si se abonó y luego se cancela la compra queda saldo a favor, no deuda negativa', async () => {
    const { db, biz, customer, sell } = await setup();
    const s = await sell(3);
    await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 2000, method: 'cash' });
    await cancelSale(db, biz.id, s.sale.id, 'Devolución total');
    const st = await getCustomerStatement(db, biz.id, customer.id);
    expect(st.customer.balance).toBe(0);
    expect(st.creditInFavor).toBe(2000);
  });
});

describe('clientes y reportes', () => {
  it('lista deudores ordenados, busca y no deja desactivar con saldo', async () => {
    const { db, biz, customer, sell } = await setup();
    const other = await createCustomer(db, biz.id, { name: 'Don Beto' });
    await sell(2);
    await sell(5, [], other.id);
    const debtors = await listCustomers(db, biz.id, { onlyDebtors: true });
    expect(debtors.map((c) => [c.name, c.balance])).toEqual([['Don Beto', 5000], ['Doña Mary', 2000]]);
    expect(await listCustomers(db, biz.id, { search: 'beto' })).toHaveLength(1);
    expect((await receivables(db, biz.id)).total).toBe(7000);
    await expect(setCustomerStatus(db, biz.id, customer.id, 'inactive')).rejects.toThrow(/saldo/);
    await expect(createCustomer(db, biz.id, { name: '   ' })).rejects.toThrow();
  });

  it('filtra clientes por dependencia/área y por nombre dentro del área', async () => {
    const { db, biz } = await setup();
    await createCustomer(db, biz.id, { name: 'Ana López', department: 'Primaria Juárez' });
    await createCustomer(db, biz.id, { name: 'Carlos Ruiz', department: 'Primaria Juárez' });
    await createCustomer(db, biz.id, { name: 'Ana Torres', department: 'Palacio Municipal' });
    expect(await listDepartments(db, biz.id)).toEqual(['Palacio Municipal', 'Primaria Juárez']);
    const escuela = await listCustomers(db, biz.id, { department: 'Primaria Juárez' });
    expect(escuela.map((c) => c.name)).toEqual(['Ana López', 'Carlos Ruiz']);
    const anaEscuela = await listCustomers(db, biz.id, { department: 'Primaria Juárez', search: 'ana' });
    expect(anaEscuela.map((c) => c.name)).toEqual(['Ana López']);
    const sinDep = await listCustomers(db, biz.id, { department: '__none__' });
    expect(sinDep.map((c) => c.name)).toEqual(['Doña Mary']);
  });

  it('resume el crédito otorgado y los abonos del periodo', async () => {
    const { db, biz, customer, sell } = await setup();
    await sell(4);
    await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1500, method: 'cash' });
    expect(await creditPeriodSummary(db, biz.id, wide)).toEqual({ creditGiven: 4000, paymentsReceived: 1500 });
  });

  it('allocatePayments reparte PEPS', () => {
    const r = allocatePayments(
      [
        { saleId: 'a', folio: 'V-1', date: '', amount: 100 },
        { saleId: 'b', folio: 'V-2', date: '', amount: 100 },
      ],
      250,
    );
    expect(r.entries.map((e) => e.remaining)).toEqual([0, 0]);
    expect(r.creditInFavor).toBe(50);
  });
});

describe('respaldo con crédito', () => {
  it('restaura clientes, créditos y abonos', async () => {
    const { db, biz, customer, sell } = await setup();
    await sell(4);
    await registerCustomerPayment(db, biz.id, { customerId: customer.id, amount: 1000, method: 'cash' });
    const files = new MemoryFileStore();
    const backup = await createBackup(db, files);
    expect(backup.manifest.tables.customers).toBe(1);
    expect(backup.manifest.tables.credit_sales).toBe(1);
    expect(backup.manifest.tables.customer_payments).toBe(1);

    const fresh = await createTestDb();
    await restoreBackup(fresh, new MemoryFileStore(), backup.bytes);
    expect((await getCustomerWithBalance(fresh, biz.id, customer.id)).balance).toBe(3000);
  });

  it('un respaldo anterior (esquema 1, sin tablas de crédito) sigue restaurándose', async () => {
    const { db, files, biz } = await (async () => {
      const s = await setup();
      return { db: s.db, files: new MemoryFileStore(), biz: s.biz };
    })();
    const backup = await createBackup(db, files);
    const entries = unzipSync(backup.bytes);
    const database = JSON.parse(strFromU8(entries['database.json']));
    delete database.tables.customers;
    delete database.tables.credit_sales;
    delete database.tables.customer_payments;
    const dbBytes = strToU8(JSON.stringify(database));
    const { sha256Hex } = await import('../src/utils/base64');
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.schemaVersion = 1;
    delete manifest.tables.customers;
    delete manifest.tables.credit_sales;
    delete manifest.tables.customer_payments;
    manifest.databaseSha256 = await sha256Hex(dbBytes);
    const old = zipSync({ 'database.json': dbBytes, 'manifest.json': strToU8(JSON.stringify(manifest)) });

    const fresh = await createTestDb();
    await restoreBackup(fresh, new MemoryFileStore(), old);
    expect((await listCustomers(fresh, biz.id)).length).toBe(0);
  });
});
