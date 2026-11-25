import { base64ToBytes } from '../../utils/base64';
import type { TicketModel } from './ticketPdf';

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
      // Si una sola palabra excede el ancho, la partimos por caracteres.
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
 * Renderiza el ticket como imagen PNG de alta resolución con diseño moderno,
 * ideal para enviarse por WhatsApp y verse directamente en el chat.
 */
export async function renderTicketImage(model: TicketModel, logoDataUrl?: string | null): Promise<Uint8Array> {
  const logoImg = logoDataUrl && model.showLogo ? await loadImg(logoDataUrl) : null;

  const paint = (ctx: CanvasRenderingContext2D, totalHeight: number, measureOnly: boolean): number => {
    if (!measureOnly) {
      // Fondo suave para enmarcar la tarjeta en WhatsApp
      ctx.fillStyle = '#edf2fa';
      ctx.fillRect(0, 0, CANVAS_W, totalHeight);

      // Sombra y tarjeta blanca redondeada
      ctx.save();
      ctx.shadowColor = 'rgba(15, 35, 80, 0.12)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 26);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // Franja superior azul redondeada
      ctx.save();
      roundRect(ctx, CARD_X, OUTER_PAD, CARD_W, totalHeight - OUTER_PAD * 2, 26);
      ctx.clip();
      const grad = ctx.createLinearGradient(CARD_X, OUTER_PAD, CARD_X + CARD_W, OUTER_PAD + 14);
      grad.addColorStop(0, '#1558d6');
      grad.addColorStop(1, '#2b74ff');
      ctx.fillStyle = grad;
      ctx.fillRect(CARD_X, OUTER_PAD, CARD_W, 14);
      ctx.restore();
    }

    let y = OUTER_PAD + 44;

    const drawCentered = (text: string, size: number, color: string, weight: '400' | '600' | '700' | '800' = '400', lh = 1.35) => {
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
      y += 10;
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
      y += 18;
    };

    // Logo
    if (logoImg) {
      const maxW = 140;
      const maxH = 110;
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
      y += h + 18;
    }

    // Encabezado del negocio
    drawCentered(model.businessName, 32, '#0f172a', '800', 1.2);
    y += 4;
    if (model.address) drawCentered(model.address, 20, '#64748b', '400', 1.35);
    if (model.phone) drawCentered(`Tel. ${model.phone}`, 20, '#64748b', '600', 1.35);
    y += 12;

    // Caja de Folio y Fecha
    const metaH = 74;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, metaH, 16);
      ctx.fillStyle = '#f5f8ff';
      ctx.fill();
      ctx.strokeStyle = '#e2e9f7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.font = `600 16px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText('FOLIO', INNER_X + 18, y + 14);
      ctx.textAlign = 'right';
      ctx.fillText('FECHA', INNER_X + INNER_W - 18, y + 14);

      ctx.font = `800 22px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText(model.folio, INNER_X + 18, y + 38);

      ctx.font = `600 20px ${FONT}`;
      ctx.fillStyle = '#1e293b';
      ctx.textAlign = 'right';
      ctx.fillText(model.dateTime, INNER_X + INNER_W - 18, y + 40);
    }
    y += metaH + 14;

    if (model.status === 'cancelled') {
      const boxH = model.cancellationReason ? 78 : 52;
      if (!measureOnly) {
        roundRect(ctx, INNER_X, y, INNER_W, boxH, 14);
        ctx.fillStyle = '#fef2f2';
        ctx.fill();
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = `800 22px ${FONT}`;
        ctx.fillStyle = '#dc2626';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('VENTA CANCELADA', CANVAS_W / 2, y + 13);
        if (model.cancellationReason) {
          ctx.font = `400 17px ${FONT}`;
          ctx.fillStyle = '#991b1b';
          ctx.fillText(`Motivo: ${model.cancellationReason}`, CANVAS_W / 2, y + 44);
        }
      }
      y += boxH + 10;
    }

    drawDivider(true);

    // Encabezado de productos
    drawRow('PRODUCTO', 'IMPORTE', 15, '#94a3b8', '#94a3b8', '700', '700', 1.6);

    // Renglones de productos
    for (const line of model.lines) {
      ctx.font = `700 22px ${FONT}`;
      const nameLines = wrapText(ctx, line.name, INNER_W - 150);
      if (!measureOnly) {
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        nameLines.forEach((nl, idx) => ctx.fillText(nl, INNER_X, y + idx * 28));

        ctx.font = `700 22px ${FONT}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'right';
        ctx.fillText(line.totalText, INNER_X + INNER_W, y);
      }
      y += nameLines.length * 28 + 2;

      if (!measureOnly) {
        ctx.font = `400 19px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'left';
        ctx.fillText(`${line.quantityText} × ${line.unitPriceText}`, INNER_X, y);
      }
      y += 26;

      if (line.discountText) {
        if (!measureOnly) {
          ctx.font = `600 17px ${FONT}`;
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
    drawRow('Subtotal', model.subtotalText, 21, '#475569', '#0f172a', '400', '600', 1.55);
    if (model.discountText) {
      drawRow('Descuento', model.discountText, 21, '#15803d', '#15803d', '600', '700', 1.55);
    }
    y += 8;

    // Caja destacada del TOTAL
    const totalBoxH = 74;
    if (!measureOnly) {
      roundRect(ctx, INNER_X, y, INNER_W, totalBoxH, 16);
      ctx.fillStyle = '#eef4ff';
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.font = `800 24px ${FONT}`;
      ctx.fillStyle = '#1558d6';
      ctx.textAlign = 'left';
      ctx.fillText('TOTAL', INNER_X + 20, y + totalBoxH / 2);
      ctx.font = `800 34px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(model.totalText, INNER_X + INNER_W - 20, y + totalBoxH / 2);
    }
    y += totalBoxH + 18;

    // Detalle de pago
    drawRow('Método de pago', model.paymentLabel, 20, '#64748b', '#0f172a', '400', '600', 1.5);
    if (model.receivedText) drawRow('Recibido', model.receivedText, 20, '#64748b', '#0f172a', '400', '600', 1.5);
    if (model.changeText) drawRow('Cambio', model.changeText, 20, '#64748b', '#15803d', '400', '700', 1.5);

    // Bloque de crédito si aplica
    if (model.credit) {
      y += 8;
      const creditH = 114;
      if (!measureOnly) {
        roundRect(ctx, INNER_X, y, INNER_W, creditH, 14);
        ctx.fillStyle = '#fff7ed';
        ctx.fill();
        ctx.strokeStyle = '#fed7aa';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const cx = INNER_X + 18;
        const cr = INNER_X + INNER_W - 18;
        ctx.textBaseline = 'top';
        ctx.font = `600 18px ${FONT}`;
        ctx.fillStyle = '#9a3412';
        ctx.textAlign = 'left';
        ctx.fillText('Cliente', cx, y + 14);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.customerName, cr, y + 14);

        ctx.font = `400 18px ${FONT}`;
        ctx.fillStyle = '#7c2d12';
        ctx.textAlign = 'left';
        ctx.fillText('Pagado ahora', cx, y + 42);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.paidNowText, cr, y + 42);

        ctx.font = `800 22px ${FONT}`;
        ctx.fillStyle = '#c2410c';
        ctx.textAlign = 'left';
        ctx.fillText('QUEDA A DEBER', cx, y + 74);
        ctx.textAlign = 'right';
        ctx.fillText(model.credit.owedText, cr, y + 74);
      }
      y += creditH + 6;
    }

    drawDivider(true);

    // Mensaje de cierre
    drawCentered(model.message, 23, '#0f172a', '700', 1.35);
    if (model.disclaimer) {
      y += 4;
      drawCentered(model.disclaimer, 16, '#94a3b8', '400', 1.3);
    }

    return y + 32 + OUTER_PAD;
  };

  // Pasada 1: medir altura exacta
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');
  const height = Math.max(420, Math.ceil(paint(mctx, 100, true)));

  // Pasada 2: dibujar ticket final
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

