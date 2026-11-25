import type { PaymentMethod, UnitType } from '../../types';
import { validationError } from '../../utils/errors';
import { lineAmount, roundQty, unitAllowsDecimals } from '../../utils/money';

export interface CartLine {
  productId: string;
  name: string;
  unit: UnitType;
  quantity: number;
  /** Precio unitario en centavos. */
  unitPrice: number;
  /** Descuento del renglón en centavos. */
  discount: number;
}

export interface CartLineTotals extends CartLine {
  subtotal: number;
  total: number;
}

export interface CartTotals {
  lines: CartLineTotals[];
  subtotal: number;
  lineDiscounts: number;
  generalDiscount: number;
  discount: number;
  total: number;
}

/** Calcula importes del carrito con enteros (centavos); valida cantidades y descuentos. */
export function computeCart(lines: CartLine[], generalDiscount = 0): CartTotals {
  if (!Number.isInteger(generalDiscount) || generalDiscount < 0) {
    throw validationError('El descuento general no puede ser negativo.');
  }
  let subtotal = 0;
  let lineDiscounts = 0;
  let afterLines = 0;
  const out: CartLineTotals[] = lines.map((line) => {
    const quantity = roundQty(line.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw validationError(`La cantidad de "${line.name}" debe ser mayor a cero.`);
    if (!unitAllowsDecimals(line.unit) && !Number.isInteger(quantity)) {
      throw validationError(`"${line.name}" solo se vende en unidades completas.`);
    }
    if (!Number.isInteger(line.discount) || line.discount < 0) {
      throw validationError(`El descuento de "${line.name}" no puede ser negativo.`);
    }
    const lineSubtotal = lineAmount(quantity, line.unitPrice);
    if (line.discount > lineSubtotal) {
      throw validationError(`El descuento de "${line.name}" no puede ser mayor a su importe.`);
    }
    const total = lineSubtotal - line.discount;
    subtotal += lineSubtotal;
    lineDiscounts += line.discount;
    afterLines += total;
    return { ...line, quantity, subtotal: lineSubtotal, total };
  });
  if (generalDiscount > afterLines) {
    throw validationError('El descuento general no puede ser mayor al importe de la venta.');
  }
  return {
    lines: out,
    subtotal,
    lineDiscounts,
    generalDiscount,
    discount: lineDiscounts + generalDiscount,
    total: afterLines - generalDiscount,
  };
}

export interface PaymentInput {
  method: PaymentMethod;
  /** Importe entregado por el cliente en centavos. */
  amount: number;
}

export interface PaymentBreakdown {
  /** Pagos aplicados a la venta (en efectivo, el importe neto sin el cambio). */
  applied: Array<{ method: PaymentMethod; amount: number }>;
  amountReceived: number;
  change: number;
  method: PaymentMethod | 'mixed';
}

export function computePayments(total: number, payments: PaymentInput[]): PaymentBreakdown {
  if (payments.length === 0) throw validationError('Selecciona un método de pago.');
  for (const p of payments) {
    if (!Number.isInteger(p.amount) || p.amount < 0) throw validationError('El importe del pago no es válido.');
  }
  const nonCash = payments.filter((p) => p.method !== 'cash');
  const cash = payments.filter((p) => p.method === 'cash');
  const nonCashSum = nonCash.reduce((s, p) => s + p.amount, 0);
  if (nonCashSum > total) {
    throw validationError('El pago con transferencia, tarjeta u otro método no puede exceder el total.');
  }
  const cashDue = total - nonCashSum;
  const cashReceived = cash.reduce((s, p) => s + p.amount, 0);
  if (cash.length === 0 && cashDue > 0) throw validationError('Los pagos no cubren el total de la venta.');
  if (cash.length > 0 && cashReceived < cashDue) {
    throw validationError('El importe recibido no cubre el total de la venta.');
  }
  if (cash.length > 0 && cashDue === 0 && cashReceived > 0) {
    throw validationError('El pago en efectivo no es necesario: otros métodos ya cubren el total.');
  }
  const applied = [...nonCash.map((p) => ({ method: p.method, amount: p.amount }))];
  if (cash.length > 0) applied.push({ method: 'cash', amount: cashDue });
  const methods = new Set(applied.map((p) => p.method));
  return {
    applied,
    amountReceived: nonCashSum + cashReceived,
    change: cash.length > 0 ? cashReceived - cashDue : 0,
    method: methods.size === 1 ? applied[0].method : 'mixed',
  };
}

export interface CreditBreakdown extends PaymentBreakdown {
  /** Importe que queda a crédito (siempre mayor a cero). */
  creditAmount: number;
}

/**
 * Venta a crédito: los pagos recibidos ahora (pago inicial, opcional) se aplican tal cual
 * y el resto queda como deuda del cliente. No hay cambio.
 */
export function computeCreditPayments(total: number, payments: PaymentInput[]): CreditBreakdown {
  for (const p of payments) {
    if (!Number.isInteger(p.amount) || p.amount < 0) throw validationError('El importe del pago no es válido.');
  }
  const applied = payments.filter((p) => p.amount > 0).map((p) => ({ method: p.method, amount: p.amount }));
  const paidNow = applied.reduce((s, p) => s + p.amount, 0);
  if (paidNow >= total) {
    throw validationError('El pago inicial cubre todo el total: registra la venta como pago normal, no a crédito.');
  }
  const methods = new Set(applied.map((p) => p.method));
  return {
    applied,
    amountReceived: paidNow,
    change: 0,
    method: methods.size === 0 ? 'other' : methods.size === 1 ? applied[0].method : 'mixed',
    creditAmount: total - paidNow,
  };
}
