import type { Business, CustomerPayment } from '../../types';
import { base64ToBytes } from '../../utils/base64';
import { formatDate, formatDateTime } from '../../utils/dates';
import { formatMoney, formatQty, UNIT_SHORT } from '../../utils/money';
import type { CustomerStatement } from './customerService';
import { methodLabel } from './receipt';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const CANVAS_W = 760;
const OUTER_PAD = 28;
const CARD_X = OUTER_PAD;
const CARD_W = CANVAS_W - OUTER_PAD * 2;
const INNER_X = CARD_X + 34;
const INNER_W = CARD_W - 68;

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
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 26);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 26);
  ctx.clip();
  const grad = ctx.createLinearGradient(CARD_X, OUTER_PAD, CARD_X + CARD_W, OUTER_PAD + 14);
  grad.addColorStop(0, accentFrom);
  grad.addColorStop(1, accentTo);
  ctx.fillStyle = grad;
  ctx.fillRect(CARD_X, OUTER_PAD, CARD_W, 14);
  ctx.restore();
}

function createHelpers(ctx: CanvasRenderingContext2D, measureOnly: boolean) {
  const centered = (y: number, text: string, size: number, color: string, weight: '400' | '600' | '700' | '800' = '400', lh = 1.35): number => {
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
    const dy = y + 10;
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
    return dy + 18;
  };

  const drawLogo = (y: number, logoImg: HTMLImageElement | null): number => {
    if (!logoImg) return y;
    const scale = Math.min(130 / logoImg.width, 100 / logoImg.height, 1);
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
    return y + h + 16;
  };

  return { centered, row, divider, drawLogo };
}

/**
 * Renderiza el Estado de Cuenta del cliente como imagen PNG moderna,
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
  // Mostramos las compras con saldo pendiente; si ya liquidó todo, mostramos las compras más recientes.
  const pendingEntries = st.entries.filter((e) => e.remaining > 0);
  const entriesToShow = pendingEntries.length > 0 ? pendingEntries : st.entries.slice(-10);

  const paint = (ctx: CanvasRenderingContext2D, totalHeight: number, measureOnly: boolean): number => {
    if (!measureOnly) drawCardFrame(ctx, totalHeight, '#1558d6', '#2b74ff');
    const { centered, row, divider, drawLogo } = createHelpers(ctx, measureOnly);

    let y = OUTER_PAD + 42;
    y = drawLogo(y, logoImg);
    y = centered(y, business.name, 30, '#0f172a', '800', 1.2);
    if (business.phone) y = centered(y + 2, `Tel. ${business.phone}`, 19, '#64748b', '600', 1.35);
    y += 14;

    // Caja de título y datos del cliente
    const subParts = [st.customer.department, st.customer.phone ? `Tel. ${st.customer.phone}` : null].filter(Boolean);
    const metaH = subParts.length > 0 ? 102 : 78;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 16);
      ctx.fillStyle = '#f5f8ff';
      ctx.fill();
      ctx.strokeStyle = '#e2e9f7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText('ESTADO DE CUENTA', INNER_X + 18, y + 14);
      ctx.font = `600 16px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(formatDate(new Date().toISOString()), INNER_X + INNER_W - 18, y + 14);

      ctx.font = `800 24px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(st.customer.name, INNER_X + 18, y + 38);

      if (subParts.length > 0) {
        ctx.font = `400 18px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.fillText(subParts.join(' · '), INNER_X + 18, y + 70);
      }
    }
    y += metaH + 14;

    // Compras a crédito y sus productos
    y = divider(y, true);
    y = row(
      y,
      pendingEntries.length > 0 ? 'COMPRAS PENDIENTES' : 'COMPRAS A CRÉDITO',
      'IMPORTE',
      15,
      '#94a3b8',
      '#94a3b8',
      '700',
      '700',
      1.6,
    );

    if (entriesToShow.length === 0) {
      y = centered(y + 4, 'Sin compras a crédito registradas.', 19, '#64748b', '400', 1.4);
    } else {
      for (const e of entriesToShow) {
        // Encabezado de la compra (folio + fecha + estado)
        const statusText = e.remaining > 0 ? `Debe ${money(e.remaining)}` : 'Pagada';
        const statusColor = e.remaining > 0 ? '#c2410c' : '#15803d';
        y = row(y, `${e.folio} · ${formatDate(e.date)}`, statusText, 19, '#1558d6', statusColor, '700', '700', 1.45);

        // Productos de esa compra
        for (const item of e.items) {
          ctx.font = `600 20px ${FONT}`;
          const nameLines = wrapText(ctx, item.name, INNER_W - 140);
          if (!measureOnly) {
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            nameLines.forEach((nl, idx) => ctx.fillText(nl, INNER_X + 10, y + idx * 25));

            ctx.font = `600 20px ${FONT}`;
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'right';
            ctx.fillText(money(item.total), INNER_X + INNER_W, y);
          }
          y += nameLines.length * 25 + 2;

          if (!measureOnly) {
            ctx.font = `400 17px ${FONT}`;
            ctx.fillStyle = '#64748b';
            ctx.textAlign = 'left';
            const u = UNIT_SHORT[item.unit] ?? '';
            ctx.fillText(`${formatQty(item.quantity)} ${u} × ${money(item.unitPrice)}`.trim(), INNER_X + 10, y);
          }
          y += 23;
        }

        // Si hubo pago inicial en esa compra, lo indicamos claramente
        const initialPaid = e.saleTotal - e.amount;
        if (initialPaid > 0) {
          y = row(y, '   Pago inicial al comprar', `-${money(initialPaid)}`, 17, '#15803d', '#15803d', '400', '600', 1.4);
        }
        y += 10;
      }
    }

    // Historial de abonos
    y = divider(y, true);
    y = row(y, 'ABONOS REALIZADOS', 'MONTO', 15, '#94a3b8', '#94a3b8', '700', '700', 1.6);

    if (activePayments.length === 0) {
      y = centered(y + 4, 'Todavía no hay abonos registrados.', 18, '#64748b', '400', 1.4);
    } else {
      for (const p of activePayments) {
        const label = `${formatDateTime(p.created_at)} · ${methodLabel(p.payment_method)}`;
        y = row(y, label, `-${money(p.amount)}`, 18, '#334155', '#15803d', '400', '700', 1.5);
        if (p.notes) {
          if (!measureOnly) {
            ctx.font = `400 16px ${FONT}`;
            ctx.fillStyle = '#64748b';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(`   ${p.notes}`, INNER_X, y - 4);
          }
          y += 20;
        }
      }
    }

    y = divider(y, false);

    // Resumen de saldos
    y = row(y, 'Total comprado a crédito', money(st.customer.credit_total), 20, '#475569', '#0f172a', '400', '600', 1.5);
    y = row(y, 'Total abonado', `-${money(st.customer.paid_total)}`, 20, '#15803d', '#15803d', '600', '700', 1.5);
    y += 10;

    // Caja destacada de saldo pendiente
    const owed = st.customer.balance > 0;
    const boxH = 78;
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
      ctx.fillText(owed ? 'SALDO PENDIENTE' : 'CUENTA LIQUIDADA', INNER_X + 20, y + boxH / 2);
      ctx.font = `800 34px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(st.customer.balance), INNER_X + INNER_W - 20, y + boxH / 2);
    }
    y += boxH + 18;

    y = divider(y, true);
    y = centered(y, owed ? '¡Gracias por tu preferencia!' : '¡Gracias por liquidar tu cuenta!', 22, '#0f172a', '700', 1.35);
    y = centered(y + 4, 'Comprobante informativo.', 16, '#94a3b8', '400', 1.3);

    return y + 30 + OUTER_PAD;
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');
  const height = Math.max(460, Math.ceil(paint(mctx, 100, true)));

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');
  paint(ctx, height, false);

  return base64ToBytes(canvas.toDataURL('image/png'));
}

/**
 * Renderiza el Comprobante de Abono como imagen PNG moderna para compartir por WhatsApp.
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

    let y = OUTER_PAD + 42;
    y = drawLogo(y, logoImg);
    y = centered(y, business.name, 30, '#0f172a', '800', 1.2);
    if (business.phone) y = centered(y + 2, `Tel. ${business.phone}`, 19, '#64748b', '600', 1.35);
    y += 14;

    // Caja de título
    const metaH = department ? 100 : 76;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 16);
      ctx.fillStyle = '#f0fdf4';
      ctx.fill();
      ctx.strokeStyle = '#bbf7d0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillStyle = '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText('COMPROBANTE DE ABONO', INNER_X + 18, y + 14);
      ctx.font = `600 16px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(formatDateTime(payment.created_at), INNER_X + INNER_W - 18, y + 14);

      ctx.font = `800 24px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(customerName, INNER_X + 18, y + 38);

      if (department) {
        ctx.font = `400 18px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.fillText(department, INNER_X + 18, y + 68);
      }
    }
    y += metaH + 18;

    // Caja destacada del abono recibido
    const payH = 78;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, payH, 16);
      ctx.fillStyle = '#ecfdf5';
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillStyle = '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText('ABONO RECIBIDO', INNER_X + 20, y + payH / 2);
      ctx.font = `800 34px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(payment.amount), INNER_X + INNER_W - 20, y + payH / 2);
    }
    y += payH + 18;

    y = row(y, 'Forma de pago', methodLabel(payment.payment_method), 20, '#64748b', '#0f172a', '400', '600', 1.5);
    if (payment.notes) y = row(y, 'Nota', payment.notes, 19, '#64748b', '#334155', '400', '400', 1.5);
    y += 10;

    // Saldo restante
    const owed = balanceAfter > 0;
    const balH = 72;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, balH, 16);
      ctx.fillStyle = owed ? '#fff7ed' : '#f0fdf4';
      ctx.fill();
      ctx.strokeStyle = owed ? '#fed7aa' : '#bbf7d0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.font = `700 20px ${FONT}`;
      ctx.fillStyle = owed ? '#c2410c' : '#15803d';
      ctx.textAlign = 'left';
      ctx.fillText(owed ? 'SALDO PENDIENTE' : '¡CUENTA LIQUIDADA!', INNER_X + 20, y + balH / 2);
      ctx.font = `800 28px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(money(balanceAfter), INNER_X + INNER_W - 20, y + balH / 2);
    }
    y += balH + 18;

    y = divider(y, true);
    y = centered(y, '¡Gracias por tu abono!', 22, '#0f172a', '700', 1.35);
    y = centered(y + 4, 'Comprobante informativo.', 16, '#94a3b8', '400', 1.3);

    return y + 30 + OUTER_PAD;
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');
  const height = Math.max(420, Math.ceil(paint(mctx, 100, true)));

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');
  paint(ctx, height, false);

  return base64ToBytes(canvas.toDataURL('image/png'));
}

