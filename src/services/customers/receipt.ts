import type { Business, CustomerPayment } from '../../types';
import { formatDateTime } from '../../utils/dates';
import { formatMoney } from '../../utils/money';
import type { CustomerStatement } from './customerService';

const METHOD: Record<string, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', other: 'Otro' };

export function methodLabel(method: string): string {
  return METHOD[method] ?? method;
}

/** Texto del comprobante de un abono, listo para enviar por WhatsApp. */
export function paymentReceiptText(business: Business, customerName: string, payment: CustomerPayment, balanceAfter: number): string {
  const cur = business.currency;
  return [
    `${business.name} - Comprobante de abono`,
    `Cliente: ${customerName}`,
    `Fecha: ${formatDateTime(payment.created_at)}`,
    `Abono recibido: ${formatMoney(payment.amount, cur)} (${methodLabel(payment.payment_method)})`,
    balanceAfter > 0 ? `Saldo pendiente: ${formatMoney(balanceAfter, cur)}` : 'Saldo pendiente: $0.00 - ¡Cuenta liquidada!',
    'Comprobante informativo.',
  ].join('\n');
}

/** Estado de cuenta del cliente en texto. */
export function statementText(business: Business, st: CustomerStatement): string {
  const cur = business.currency;
  const lines = [`${business.name} - Estado de cuenta`, `Cliente: ${st.customer.name}`, ''];
  const pending = st.entries.filter((e) => e.remaining > 0);
  if (pending.length > 0) {
    lines.push('Compras pendientes:');
    for (const e of pending) {
      lines.push(`• ${e.folio} (${formatDateTime(e.date).split(' ')[0]}): debe ${formatMoney(e.remaining, cur)} de ${formatMoney(e.amount, cur)}`);
    }
    lines.push('');
  }
  const active = st.payments.filter((p) => p.status === 'active').slice(0, 5);
  if (active.length > 0) {
    lines.push('Últimos abonos:');
    for (const p of active) lines.push(`• ${formatDateTime(p.created_at).split(' ')[0]}: ${formatMoney(p.amount, cur)}`);
    lines.push('');
  }
  lines.push(st.customer.balance > 0 ? `TOTAL A PAGAR: ${formatMoney(st.customer.balance, cur)}` : 'Sin saldo pendiente. ¡Gracias!');
  return lines.join('\n');
}

