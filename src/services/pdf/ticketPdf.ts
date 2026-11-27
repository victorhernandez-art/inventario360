import { jsPDF } from 'jspdf';
import type { Business, SaleWithDetails } from '../../types';
import type { BusinessSettings } from '../settings/settingsService';
import { formatDateTime } from '../../utils/dates';
import { formatMoney, formatQty, UNIT_SHORT } from '../../utils/money';
import { PAYMENT_LABELS } from '../sales/saleService';

export interface TicketLine {
  name: string;
  quantityText: string;
  unitPriceText: string;
  totalText: string;
  discountText: string | null;
}

/** Contenido del comprobante, independiente del formato de salida (pantalla o PDF). */
export interface TicketModel {
  businessName: string;
  phone: string | null;
  address: string | null;
  bank: { name: string | null; account: string | null; holder: string | null } | null;
  showLogo: boolean;
  folio: string;
  dateTime: string;
  status: 'completed' | 'cancelled';
  cancellationReason: string | null;
  lines: TicketLine[];
  subtotalText: string;
  discountText: string | null;
  totalText: string;
  paymentLabel: string;
  receivedText: string | null;
  changeText: string | null;
  /** Venta a crédito: cliente, lo pagado al momento y lo que queda a deber. */
  credit: { customerName: string; paidNowText: string; owedText: string } | null;
  message: string;
  disclaimer: string;
}

export const TICKET_DISCLAIMER = 'Comprobante informativo.';

export function buildTicketModel(business: Business, settings: BusinessSettings, data: SaleWithDetails): TicketModel {
  const { sale, details } = data;
  const cur = business.currency;
  const isCash = data.payments.some((p) => p.payment_method === 'cash');
  const hasBank = !!(business.bank_name || business.bank_account || business.bank_holder);
  return {
    businessName: business.name,
    phone: settings.ticket_show_phone ? business.phone : null,
    address: settings.ticket_show_address ? business.address : null,
    bank: hasBank
      ? { name: business.bank_name, account: business.bank_account, holder: business.bank_holder }
      : null,
    showLogo: settings.ticket_show_logo && !!business.logo_path,
    folio: sale.folio,
    dateTime: formatDateTime(sale.sale_date),
    status: sale.status,
    cancellationReason: sale.cancellation_reason,
    lines: details.map((d) => ({
      name: d.product_name,
      quantityText: `${formatQty(d.quantity)} ${UNIT_SHORT[d.unit] ?? ''}`.trim(),
      unitPriceText: formatMoney(d.unit_price, cur),
      totalText: formatMoney(d.subtotal, cur),
      discountText: d.discount > 0 ? `Descuento: -${formatMoney(d.discount, cur)}` : null,
    })),
    subtotalText: formatMoney(sale.subtotal, cur),
    discountText: sale.discount > 0 ? `-${formatMoney(sale.discount, cur)}` : null,
    totalText: formatMoney(sale.total, cur),
    paymentLabel: data.credit
      ? data.payments.length === 0
        ? 'A crédito'
        : `${PAYMENT_LABELS[sale.payment_method]} + crédito`
      : PAYMENT_LABELS[sale.payment_method],
    receivedText: isCash && !data.credit ? formatMoney(sale.amount_received, cur) : null,
    changeText: isCash && !data.credit ? formatMoney(sale.change_amount, cur) : null,
    credit: data.credit
      ? {
          customerName: data.credit.customer_name,
          paidNowText: formatMoney(sale.total - data.credit.amount, cur),
          owedText: formatMoney(data.credit.amount, cur),
        }
      : null,
    message: settings.ticket_message,
    disclaimer: TICKET_DISCLAIMER,
  };
}

const W = 80;
const M = 4;
const CW = W - M * 2;

/** Genera el PDF del ticket en formato angosto (80 mm) con altura calculada. */
export function renderTicketPdf(model: TicketModel, logoDataUrl?: string | null): Uint8Array {
  const draw = (doc: jsPDF): number => {
    let y = M;
    const center = (text: string, size: number, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      for (const line of doc.splitTextToSize(text, CW) as string[]) {
        doc.text(line, W / 2, y + size * 0.35, { align: 'center' });
        y += size * 0.45;
      }
    };
    const row = (left: string, right: string, size = 8, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.text(left, M, y + size * 0.35);
      doc.text(right, W - M, y + size * 0.35, { align: 'right' });
      y += size * 0.45;
    };
    const rule = () => {
      doc.setDrawColor(150);
      doc.setLineDashPattern([0.6, 0.6], 0);
      doc.line(M, y + 1, W - M, y + 1);
      doc.setLineDashPattern([], 0);
      y += 3;
    };

    if (logoDataUrl && model.showLogo) {
      try {
        const props = doc.getImageProperties(logoDataUrl);
        const scale = Math.min(CW / props.width, 16 / props.height);
        const w = props.width * scale;
        const h = props.height * scale;
        doc.addImage(logoDataUrl, props.fileType, (W - w) / 2, y, w, h);
        y += h + 2;
      } catch {
        // Si el logotipo no se puede dibujar, el ticket se genera sin él.
      }
    }
    center(model.businessName, 12, true);
    if (model.address) center(model.address, 8);
    if (model.phone) center(`Tel. ${model.phone}`, 8);
    if (model.bank) {
      y += 1;
      center('Datos para transferencia', 7.5, true);
      if (model.bank.name) center(`Banco: ${model.bank.name}`, 7.5);
      if (model.bank.account) center(`Cuenta/Tarjeta: ${model.bank.account}`, 8, true);
      if (model.bank.holder) center(`Titular: ${model.bank.holder}`, 7.5);
    }
    y += 1;
    rule();
    row('Folio:', model.folio, 9, true);
    row('Fecha:', model.dateTime, 8);
    if (model.status === 'cancelled') {
      y += 1;
      center('VENTA CANCELADA', 11, true);
      if (model.cancellationReason) center(`Motivo: ${model.cancellationReason}`, 7);
    }
    rule();
    for (const line of model.lines) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      for (const l of doc.splitTextToSize(line.name, CW) as string[]) {
        doc.text(l, M, y + 2.8);
        y += 3.6;
      }
      row(`${line.quantityText} x ${line.unitPriceText}`, line.totalText, 8);
      if (line.discountText) row(line.discountText, '', 7);
      y += 1;
    }
    rule();
    row('Subtotal', model.subtotalText, 8);
    if (model.discountText) row('Descuento', model.discountText, 8);
    row('TOTAL', model.totalText, 11, true);
    y += 1;
    row('Método de pago', model.paymentLabel, 8);
    if (model.receivedText) row('Recibido', model.receivedText, 8);
    if (model.changeText) row('Cambio', model.changeText, 8);
    if (model.credit) {
      row('Cliente', model.credit.customerName, 8);
      row('Pagado ahora', model.credit.paidNowText, 8);
      row('QUEDA A DEBER', model.credit.owedText, 9, true);
    }
    y += 2;
    rule();
    center(model.message, 9, true);
    y += 1;
    center(model.disclaimer, 6.5);
    return y + M;
  };

  // Primera pasada para medir la altura necesaria, segunda para generar el documento final.
  const measure = new jsPDF({ unit: 'mm', format: [W, 400] });
  const height = Math.max(60, Math.ceil(draw(measure)));
  const doc = new jsPDF({ unit: 'mm', format: [W, height] });
  draw(doc);
  return new Uint8Array(doc.output('arraybuffer'));
}

export function ticketFileName(folio: string): string {
  return `Ticket-${folio}.pdf`;
}

export function ticketShareText(model: TicketModel, businessName: string): string {
  return `${businessName} - Comprobante ${model.folio}\nTotal: ${model.totalText}${model.credit ? `\nA crédito (${model.credit.customerName}): debe ${model.credit.owedText}` : ''}\n${model.message}`;
}
