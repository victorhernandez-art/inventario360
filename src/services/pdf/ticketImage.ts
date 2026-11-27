import { base64ToBytes } from '../../utils/base64';
import type { TicketModel } from './ticketPdf';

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

/**
 * Renderiza el ticket como imagen PNG compacta y muy legible en pantallas de celular,
 * ideal para enviarse por WhatsApp y verse directamente en el chat.
 */
export async function renderTicketImage(model: TicketModel, logoDataUrl?: string | null): Promise<Uint8Array> {
  const logoImg = logoDataUrl && model.showLogo ? await loadImg(logoDataUrl) : null;

  const paint = (ctx: CanvasRenderingContext2D, totalHeight: number, measureOnly: boolean): number => {
    if (!measureOnly) {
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
      grad.addColorStop(0, '#1558d6');
      grad.addColorStop(1, '#2b74ff');
      ctx.fillStyle = grad;
      ctx.fillRect(CARD_X, OUTER_PAD, CARD_W, 12);
      ctx.restore();
    }

    let y = OUTER_PAD + 34;

    const drawCentered = (text: string, size: number, color: string, weight: '400' | '600' | '700' | '800' = '400', lh = 1.32) => {
      ctx.font = `${weight} ${size}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const l of wrapText(ctx, text, INNER_W)) {
        if (!measureOnly) ctx.fillText(l, CANVAS_W / 2, y);
        y += Math.round(size * lh);
      }
    };

    const drawRow = (
      left: string,
      right: string,
      size: number,
      leftColor: string,
      rightColor: string,
      leftWeight: '400' | '600' | '700' | '800' = '400',
      rightWeight: '400' | '600' | '700' | '800' = leftWeight,
      lh = 1.45,
    ) => {
      ctx.textBaseline = 'top';
      if (!measureOnly) {
        ctx.font = `${leftWeight} ${size}px ${FONT}`;
        ctx.fillStyle = leftColor;
        ctx.textAlign = 'left';
        ctx.fillText(left, INNER_X, y);

        ctx.font = `${rightWeight} ${size}px ${FONT}`;
        ctx.fillStyle = rightColor;
        ctx.textAlign = 'right';
        ctx.fillText(right, INNER_X + INNER_W, y);
      }
      y += Math.round(size * lh);
    };

    const drawDivider = (dashed = false) => {
      y += 8;
      if (!measureOnly) {
        ctx.save();
        ctx.strokeStyle = '#dde4f0';
        ctx.lineWidth = 2;
        if (dashed) ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(INNER_X, y);
        ctx.lineTo(INNER_X + INNER_W, y);
        ctx.stroke();
        ctx.restore();
      }
      y += 16;
    };

    // Logo
    if (logoImg) {
      const maxW = 132;
      const maxH = 104;
      const scale = Math.min(maxW / logoImg.width, maxH / logoImg.height, 1);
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
      y += h + 16;
    }

    // Encabezado del negocio
    drawCentered(model.businessName, 34, '#0f172a', '800', 1.18);
    y += 4;
    if (model.address) drawCentered(model.address, 21, '#475569', '400', 1.32);
    if (model.phone) drawCentered(`Tel. ${model.phone}`, 22, '#334155', '600', 1.32);

    // Datos bancarios para transferencia debajo del teléfono
    if (model.bank) {
      y += 10;
      const bankLines: Array<{ text: string; bold: boolean; size: number; color: string }> = [
        { text: 'DATOS PARA TRANSFERENCIA', bold: true, size: 15, color: '#1558d6' },
      ];
      if (model.bank.name) bankLines.push({ text: `Banco: ${model.bank.name}`, bold: false, size: 19, color: '#1e293b' });
      if (model.bank.account) bankLines.push({ text: model.bank.account, bold: true, size: 22, color: '#0f172a' });
      if (model.bank.holder) bankLines.push({ text: `Titular: ${model.bank.holder}`, bold: false, size: 19, color: '#334155' });

      const wrapped = bankLines.flatMap((bl) => {
        ctx.font = `${bl.bold ? '800' : '600'} ${bl.size}px ${FONT}`;
        return wrapText(ctx, bl.text, INNER_W - 28).map((t) => ({ ...bl, text: t }));
      });
      const boxH = 22 + wrapped.reduce((s, l) => s + Math.round(l.size * 1.35), 0);
      if (!measureOnly) {
        roundRect(ctx, INNER_X, y, INNER_W, boxH, 14);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = '#dbe4f3';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        let by = y + 12;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (const l of wrapped) {
          ctx.font = `${l.bold ? '800' : '600'} ${l.size}px ${FONT}`;
          ctx.fillStyle = l.color;
          ctx.fillText(l.text, CANVAS_W / 2, by);
          by += Math.round(l.size * 1.35);
        }
      }
      y += boxH + 6;
    }

    y += 10;

    // Caja de Folio y Fecha
    const metaH = 78;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 14);
      ctx.fillStyle = '#f5f8ff';
      ctx.fill();
      ctx.strokeStyle = '#e2e9f7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText('FOLIO', INNER_X + 16, y + 12);
      ctx.textAlign = 'right';
      ctx.fillText('FECHA', INNER_X + INNER_W - 16, y + 12);

      ctx.font = `800 24px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText(model.folio, INNER_X + 16, y + 36);

      ctx.font = `600 20px ${FONT}`;
      ctx.fillStyle = '#1e293b';
      ctx.textAlign = 'right';
      ctx.fillText(model.dateTime, INNER_X + INNER_W - 16, y + 39);
    }
    y += metaH + 10;

    if (model.status === 'cancelled') {
      const boxH = model.cancellationReason ? 82 : 54;
      if (!measureOnly) {
        roundRect(ctx, INNER_X, y, INNER_W, boxH, 14);
        ctx.fillStyle = '#fef2f2';
        ctx.fill();
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = `800 24px ${FONT}`;
        ctx.fillStyle = '#dc2626';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('VENTA CANCELADA', CANVAS_W / 2, y + 12);
        if (model.cancellationReason) {
          ctx.font = `400 18px ${FONT}`;
          ctx.fillStyle = '#991b1b';
          ctx.fillText(`Motivo: ${model.cancellationReason}`, CANVAS_W / 2, y + 46);
        }
      }
      y += boxH + 8;
    }

    drawDivider(true);

    // Encabezado de productos
    drawRow('PRODUCTO', 'IMPORTE', 16, '#94a3b8', '#94a3b8', '700', '700', 1.6);

    // Renglones de productos
    for (const line of model.lines) {
      ctx.font = `700 24px ${FONT}`;
      const nameLines = wrapText(ctx, line.name, INNER_W - 135);
      if (!measureOnly) {
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        nameLines.forEach((nl, idx) => ctx.fillText(nl, INNER_X, y + idx * 30));

        ctx.font = `700 24px ${FONT}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'right';
        ctx.fillText(line.totalText, INNER_X + INNER_W, y);
      }
      y += nameLines.length * 30 + 2;

      if (!measureOnly) {
        ctx.font = `400 20px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'left';
        ctx.fillText(`${line.quantityText} × ${line.unitPriceText}`, INNER_X, y);
      }
      y += 28;

      if (line.discountText) {
        if (!measureOnly) {
          ctx.font = `600 18px ${FONT}`;
          ctx.fillStyle = '#15803d';
          ctx.textAlign = 'left';
          ctx.fillText(line.discountText, INNER_X, y);
        }
        y += 24;
      }
      y += 10;
    }

    drawDivider(false);

    // Subtotal y descuentos
    drawRow('Subtotal', model.subtotalText, 22, '#475569', '#0f172a', '400', '600', 1.5);
    if (model.discountText) {
      drawRow('Descuento', model.discountText, 22, '#15803d', '#15803d', '600', '700', 1.5);
    }
    y += 8;

    // Caja destacada del TOTAL
    const totalBoxH = 80;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, totalBoxH, 16);
      ctx.fillStyle = '#eef4ff';
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.font = `800 25px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText('TOTAL', INNER_X + 18, y + totalBoxH / 2);
      ctx.font = `800 38px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(model.totalText, INNER_X + INNER_W - 18, y + totalBoxH / 2);
    }
    y += totalBoxH + 16;

    // Detalle de pago
    drawRow('Método de pago', model.paymentLabel, 21, '#64748b', '#0f172a', '400', '700', 1.5);
    if (model.receivedText) drawRow('Recibido', model.receivedText, 21, '#64748b', '#0f172a', '400', '600', 1.5);
    if (model.changeText) drawRow('Cambio', model.changeText, 21, '#64748b', '#15803d', '400', '700', 1.5);

    // Bloque de crédito si aplica
    if (model.credit) {
      y += 8;
      const creditH = 122;
      if (!measureOnly) {
        roundRect(ctx, INNER_X, y, INNER_W, creditH, 14);
        ctx.fillStyle = '#fff7ed';
        ctx.fill();
        ctx.strokeStyle = '#fed7aa';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const cx = INNER_X + 16;
        const cr = INNER_X + INNER_W - 16;
        ctx.textBaseline = 'top';
        ctx.font = `600 19px ${FONT}`;
        ctx.fillStyle = '#9a3412';
        ctx.textAlign = 'left';
        ctx.fillText('Cliente', cx, y + 14);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.customerName, cr, y + 14);

        ctx.font = `400 19px ${FONT}`;
        ctx.fillStyle = '#7c2d12';
        ctx.textAlign = 'left';
        ctx.fillText('Pagado ahora', cx, y + 44);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.paidNowText, cr, y + 44);

        ctx.font = `800 24px ${FONT}`;
        ctx.fillStyle = '#c2410c';
        ctx.textAlign = 'left';
        ctx.fillText('QUEDA A DEBER', cx, y + 78);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.owedText, cr, y + 78);
      }
      y += creditH + 6;
    }

    drawDivider(true);

    // Mensaje de cierre
    drawCentered(model.message, 24, '#0f172a', '700', 1.32);
    if (model.disclaimer) {
      y += 4;
      drawCentered(model.disclaimer, 17, '#94a3b8', '400', 1.3);
    }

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

export function ticketImageFileName(folio: string): string {
  return `Ticket-${folio}.png`;
}
