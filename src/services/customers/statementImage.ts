import type { Business, CustomerPayment } from '../../types';
import { base64ToBytes } from '../../utils/base64';
import { formatDate, formatDateTime } from '../../utils/dates';
import { formatMoney, formatQty, UNIT_SHORT } from '../../utils/money';
import type { CustomerStatement } from './customerService';
import { methodLabel } from './receipt';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const CANVAS_W = 580;
const OUTER_PAD = 14;
const CARD_X = OUTER_PAD;
const CARD_W = CANVAS_W - OUTER_PAD * 2;
const INNER_X = CARD_X + 24;
const INNER_W = CARD_W - 48;

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
    } else {
      if (line) lines.push(line);
      if (ctx.measureText(w).width > maxWidth) {
        let chunk = '';
        for (const ch of w) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      } else {
        line = w;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCardFrame(ctx: CanvasRenderingContext2D, totalHeight: number, accentFrom: string, accentTo: string) {
  ctx.fillStyle = '#edf2fa';
  ctx.fillRect(0, 0, CANVAS_W, totalHeight);

  ctx.save();
  ctx.shadowColor = 'rgba(15, 35, 80, 0.12)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 22);
  ctx.clip();
  const grad = ctx.createLinearGradient(CARD_X, OUTER_PAD, CARD_X + CARD_W, OUTER_PAD + 12);
  grad.addColorStop(0, accentFrom);
  grad.addColorStop(1, accentTo);
  ctx.fillStyle = grad;
  ctx.fillRect(CARD_X, OUTER_PAD, CARD_W, 12);
  ctx.restore();
}

function createHelpers(ctx: CanvasRenderingContext2D, measureOnly: boolean) {
  const centered = (y: number, text: string, size: number, color: string, weight: '400' | '600' | '700' | '800' = '400', lh = 1.32): number => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let cy = y;
    for (const l of wrapText(ctx, text, INNER_W)) {
      if (!measureOnly) ctx.fillText(l, CANVAS_W / 2, cy);
      cy += Math.round(size * lh);
    }
    return cy;
  };

  const row = (
    y: number,
    left: string,
    right: string,
    size: number,
    leftColor: string,
    rightColor: string,
    leftWeight: '400' | '600' | '700' | '800' = '400',
    rightWeight: '400' | '600' | '700' | '800' = leftWeight,
    lh = 1.45,
  ): number => {
    if (!measureOnly) {
      ctx.textBaseline = 'top';
      ctx.font = `${leftWeight} ${size}px ${FONT}`;
      ctx.fillStyle = leftColor;
      ctx.textAlign = 'left';
      ctx.fillText(left, INNER_X, y);

      ctx.font = `${rightWeight} ${size}px ${FONT}`;
      ctx.fillStyle = rightColor;
      ctx.textAlign = 'right';
      ctx.fillText(right, INNER_X + INNER_W, y);
    }
    return y + Math.round(size * lh);
  };

  const divider = (y: number, dashed = false): number => {
    const dy = y + 8;
    if (!measureOnly) {
      ctx.save();
      ctx.strokeStyle = '#dde4f0';
      ctx.lineWidth = 2;
      if (dashed) ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(INNER_X, dy);
      ctx.lineTo(INNER_X + INNER_W, dy);
      ctx.stroke();
      ctx.restore();
    }
    return dy + 16;
  };

  const drawLogo = (y: number, logoImg: HTMLImageElement | null): number => {
    if (!logoImg) return y;
    const scale = Math.min(124 / logoImg.width, 96 / logoImg.height, 1);
    const w = Math.round(logoImg.width * scale);
    const h = Math.round(logoImg.height * scale);
    const lx = Math.round((CANVAS_W - w) / 2);
    if (!measureOnly) {
      ctx.save();
      roundRect(ctx, lx, y, w, h, 16);
      ctx.clip();
      ctx.drawImage(logoImg, lx, y, w, h);
      ctx.restore();
    }
    return y + h + 14;
  };

  const drawBankBox = (y: number, business: Business): number => {
    if (!business.bank_name && !business.bank_account && !business.bank_holder) return y;
    const bankLines: Array<{ text: string; bold: boolean; size: number; color: string }> = [
      { text: 'DATOS PARA TRANSFERENCIA', bold: true, size: 15, color: '#1558d6' },
    ];
    if (business.bank_name) bankLines.push({ text: `Banco: ${business.bank_name}`, bold: false, size: 19, color: '#1e293b' });
    if (business.bank_account) bankLines.push({ text: business.bank_account, bold: true, size: 22, color: '#0f172a' });
    if (business.bank_holder) bankLines.push({ text: `Titular: ${business.bank_holder}`, bold: false, size: 19, color: '#334155' });

    const wrapped = bankLines.flatMap((bl) => {
      ctx.font = `${bl.bold ? '800' : '600'} ${bl.size}px ${FONT}`;
      return wrapText(ctx, bl.text, INNER_W - 28).map((t) => ({ ...bl, text: t }));
    });
    const boxH = 22 + wrapped.reduce((s, l) => s + Math.round(l.size * 1.35), 0);
    const top = y + 8;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, top, INNER_W, boxH, 14);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#dbe4f3';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      let by = top + 12;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const l of wrapped) {
        ctx.font = `${l.bold ? '800' : '600'} ${l.size}px ${FONT}`;
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, CANVAS_W / 2, by);
        by += Math.round(l.size * 1.35);
      }
    }
    return top + boxH + 6;
  };

  return { centered, row, divider, drawLogo, drawBankBox };
}

/**
 * Renderiza el Estado de Cuenta del cliente como imagen PNG compacta y muy legible,
 * con detalle de productos comprados a crédito, historial de abonos y saldo pendiente.
 */
export async function renderStatementImage(
  business: Business,
  st: CustomerStatement,
  logoDataUrl?: string | null,
): Promise<Uint8Array> {
  const logoImg = logoDataUrl ? await loadImg(logoDataUrl) : null;
  const cur = business.currency;
  const money = (cents: number) => formatMoney(cents, cur);
  const activePayments = st.payments.filter((p) => p.status === 'active');
  const pendingEntries = st.entries.filter((e) => e.remaining > 0);
  const entriesToShow = pendingEntries.length > 0 ? pendingEntries : st.entries.slice(-10);

  const paint = (ctx: CanvasRenderingContext2D, totalHeight: number, measureOnly: boolean): number => {
    if (!measureOnly) drawCardFrame(ctx, totalHeight, '#1558d6', '#2b74ff');
    const { centered, row, divider, drawLogo, drawBankBox } = createHelpers(ctx, measureOnly);

    let y = OUTER_PAD + 34;
    y = drawLogo(y, logoImg);
    y = centered(y, business.name, 34, '#0f172a', '800', 1.18);
    if (business.phone) y = centered(y + 4, `Tel. ${business.phone}`, 21, '#334155', '600', 1.32);
    y = drawBankBox(y, business);
    y += 12;

    // Caja de título y datos del cliente
    const subParts = [st.customer.department, st.customer.phone ? `Tel. ${st.customer.phone}` : null].filter(Boolean);
    const metaH = subParts.length > 0 ? 106 : 80;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 14);
      ctx.fillStyle = '#f5f8ff';
      ctx.fill();
      ctx.strokeStyle = '#e2e9f7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText('ESTADO DE CUENTA', INNER_X + 16, y + 12);
      ctx.font = `600 17px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(formatDate(new Date().toISOString()), INNER_X + INNER_W - 16, y + 12);

      ctx.font = `800 25px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(st.customer.name, INNER_X + 16, y + 38);

      if (subParts.length > 0) {
        ctx.font = `400 19px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.fillText(subParts.join(' · '), INNER_X + 16, y + 72);
      }
    }
    y += metaH + 10;

    // Compras a crédito y sus productos
    y = divider(y, true);
    y = row(
      y,
      pendingEntries.length > 0 ? 'COMPRAS PENDIENTES' : 'COMPRAS A CRÉDITO',
      'IMPORTE',
      16,
      '#94a3b8',
      '#94a3b8',
      '700',
      '700',
      1.6,
    );

    if (entriesToShow.length === 0) {
      y = centered(y + 4, 'Sin compras a crédito registradas.', 20, '#64748b', '400', 1.4);
    } else {
      for (const e of entriesToShow) {
        const statusText = e.remaining > 0 ? `Debe ${money(e.remaining)}` : 'Pagada';
        const statusColor = e.remaining > 0 ? '#c2410c' : '#15803d';
        y = row(y, `${e.folio} · ${formatDate(e.date)}`, statusText, 20, '#1558d6', statusColor, '700', '700', 1.45);

        for (const item of e.items) {
          ctx.font = `600 22px ${FONT}`;
          const nameLines = wrapText(ctx, item.name, INNER_W - 130);
          if (!measureOnly) {
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            nameLines.forEach((nl, idx) => ctx.fillText(nl, INNER_X + 8, y + idx * 27));

            ctx.font = `700 22px ${FONT}`;
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'right';
            ctx.fillText(money(item.total), INNER_X + INNER_W, y);
          }
          y += nameLines.length * 27 + 2;

          if (!measureOnly) {
            ctx.font = `400 18px ${FONT}`;
            ctx.fillStyle = '#64748b';
            ctx.textAlign = 'left';
            const u = UNIT_SHORT[item.unit] ?? '';
            ctx.fillText(`${formatQty(item.quantity)} ${u} × ${money(item.unitPrice)}`.trim(), INNER_X + 8, y);
          }
          y += 25;
        }

        const initialPaid = e.saleTotal - e.amount;
        if (initialPaid > 0) {
          y = row(y, '  Pago inicial al comprar', `-${money(initialPaid)}`, 18, '#15803d', '#15803d', '400', '600', 1.4);
        }
        y += 10;
      }
    }

    // Historial de abonos
    y = divider(y, true);
    y = row(y, 'ABONOS REALIZADOS', 'MONTO', 16, '#94a3b8', '#94a3b8', '700', '700', 1.6);

    if (activePayments.length === 0) {
      y = centered(y + 4, 'Todavía no hay abonos registrados.', 19, '#64748b', '400', 1.4);
    } else {
      for (const p of activePayments) {
        const label = `${formatDate(p.created_at)} · ${methodLabel(p.payment_method)}`;
        y = row(y, label, `-${money(p.amount)}`, 20, '#334155', '#15803d', '400', '700', 1.5);
        if (p.notes) {
          if (!measureOnly) {
            ctx.font = `400 17px ${FONT}`;
            ctx.fillStyle = '#64748b';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(`  ${p.notes}`, INNER_X, y - 4);
          }
          y += 22;
        }
      }
    }

    y = divider(y, false);

    // Resumen de saldos
    y = row(y, 'Total a crédito', money(st.customer.credit_total), 21, '#475569', '#0f172a', '400', '600', 1.5);
    y = row(y, 'Total abonado', `-${money(st.customer.paid_total)}`, 21, '#15803d', '#15803d', '600', '700', 1.5);
    y += 10;

    // Caja destacada de saldo pendiente
    const owed = st.customer.balance > 0;
    const boxH = 82;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, boxH, 16);
      ctx.fillStyle = owed ? '#fff7ed' : '#ecfdf5';
      ctx.fill();
      ctx.strokeStyle = owed ? '#fed7aa' : '#a7f3d0';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillStyle = owed ? '#c2410c' : '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText(owed ? 'SALDO PENDIENTE' : 'CUENTA LIQUIDADA', INNER_X + 18, y + boxH / 2);
      ctx.font = `800 36px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(st.customer.balance), INNER_X + INNER_W - 18, y + boxH / 2);
    }
    y += boxH + 14;

    y = divider(y, true);
    y = centered(y, owed ? '¡Gracias por tu preferencia!' : '¡Gracias por liquidar tu cuenta!', 23, '#0f172a', '700', 1.32);
    y = centered(y + 4, 'Comprobante informativo.', 17, '#94a3b8', '400', 1.3);

    return y + 26 + OUTER_PAD;
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');
  const height = Math.max(440, Math.ceil(paint(mctx, 100, true)));

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');
  paint(ctx, height, false);

  return base64ToBytes(canvas.toDataURL('image/png'));
}

/**
 * Renderiza el Comprobante de Abono como imagen PNG compacta y legible para WhatsApp.
 */
export async function renderPaymentReceiptImage(
  business: Business,
  customerName: string,
  department: string | null,
  payment: CustomerPayment,
  balanceAfter: number,
  logoDataUrl?: string | null,
): Promise<Uint8Array> {
  const logoImg = logoDataUrl ? await loadImg(logoDataUrl) : null;
  const cur = business.currency;
  const money = (cents: number) => formatMoney(cents, cur);

  const paint = (ctx: CanvasRenderingContext2D, totalHeight: number, measureOnly: boolean): number => {
    if (!measureOnly) drawCardFrame(ctx, totalHeight, '#129a4b', '#22c55e');
    const { centered, row, divider, drawLogo } = createHelpers(ctx, measureOnly);

    let y = OUTER_PAD + 34;
    y = drawLogo(y, logoImg);
    y = centered(y, business.name, 34, '#0f172a', '800', 1.18);
    if (business.phone) y = centered(y + 4, `Tel. ${business.phone}`, 21, '#334155', '600', 1.32);
    y += 14;

    const metaH = department ? 106 : 80;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 14);
      ctx.fillStyle = '#f0fdf4';
      ctx.fill();
      ctx.strokeStyle = '#bbf7d0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillStyle = '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText('COMPROBANTE DE ABONO', INNER_X + 16, y + 12);
      ctx.font = `600 17px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(formatDateTime(payment.created_at), INNER_X + INNER_W - 16, y + 12);

      ctx.font = `800 25px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(customerName, INNER_X + 16, y + 38);

      if (department) {
        ctx.font = `400 19px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.fillText(department, INNER_X + 16, y + 72);
      }
    }
    y += metaH + 16;

    const payH = 82;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, payH, 16);
      ctx.fillStyle = '#ecfdf5';
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillStyle = '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText('ABONO RECIBIDO', INNER_X + 18, y + payH / 2);
      ctx.font = `800 36px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(payment.amount), INNER_X + INNER_W - 18, y + payH / 2);
    }
    y += payH + 16;

    y = row(y, 'Forma de pago', methodLabel(payment.payment_method), 21, '#64748b', '#0f172a', '400', '700', 1.5);
    if (payment.notes) y = row(y, 'Nota', payment.notes, 20, '#64748b', '#334155', '400', '400', 1.5);
    y += 10;

    const owed = balanceAfter > 0;
    const balH = 76;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, balH, 16);
      ctx.fillStyle = owed ? '#fff7ed' : '#f0fdf4';
      ctx.fill();
      ctx.strokeStyle = owed ? '#fed7aa' : '#bbf7d0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.font = `700 21px ${FONT}`;
      ctx.fillStyle = owed ? '#c2410c' : '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText(owed ? 'SALDO PENDIENTE' : '¡CUENTA LIQUIDADA!', INNER_X + 18, y + balH / 2);
      ctx.font = `800 32px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(balanceAfter), INNER_X + INNER_W - 18, y + balH / 2);
    }
    y += balH + 14;

    y = divider(y, true);
    y = centered(y, '¡Gracias por tu abono!', 23, '#0f172a', '700', 1.32);
    y = centered(y + 4, 'Comprobante informativo.', 17, '#94a3b8', '400', 1.3);

    return y + 26 + OUTER_PAD;
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');
  const height = Math.max(400, Math.ceil(paint(mctx, 100, true)));

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');
  paint(ctx, height, false);

  return base64ToBytes(canvas.toDataURL('image/png'));
}
