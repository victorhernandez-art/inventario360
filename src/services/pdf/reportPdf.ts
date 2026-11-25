import { jsPDF } from 'jspdf';
import { APP_NAME, APP_BRAND } from '../../appInfo';
import { cellText, type ReportDocument } from '../reports/reportDocument';

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;
const BLUE: [number, number, number] = [21, 88, 214];

/** PDF tamaño carta/A4 con encabezado, indicadores y tablas con salto de página automático. */
export function renderReportPdf(report: ReportDocument): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = M;

  const footer = () => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`${APP_NAME} - ${APP_BRAND}`, M, PAGE_H - 8);
      doc.text(`Página ${i} de ${pages}`, PAGE_W - M, PAGE_H - 8, { align: 'right' });
    }
  };

  const ensure = (needed: number) => {
    if (y + needed > PAGE_H - 16) {
      doc.addPage();
      y = M;
    }
  };

  doc.setFillColor(...BLUE);
  doc.rect(0, 0, PAGE_W, 24, 'F');
  doc.setTextColor(255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(report.title, M, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(report.businessName, M, 18);
  y = 32;
  doc.setTextColor(60);
  doc.setFontSize(9);
  if (report.periodLabel) {
    doc.text(`Periodo: ${report.periodLabel}`, M, y);
    y += 5;
  }
  doc.text(`Generado: ${report.generatedAt}`, M, y);
  y += 9;

  for (const section of report.sections) {
    ensure(16);
    doc.setTextColor(...BLUE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(section.heading, M, y);
    y += 6;

    if (section.note) {
      doc.setTextColor(120);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      for (const line of doc.splitTextToSize(section.note, PAGE_W - M * 2) as string[]) {
        ensure(5);
        doc.text(line, M, y);
        y += 4;
      }
      y += 1;
    }

    doc.setTextColor(30);
    for (const k of section.kpis ?? []) {
      ensure(7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(k.label, M, y);
      doc.setFont('helvetica', 'bold');
      doc.text(cellText(k.value, report.currency), PAGE_W - M, y, { align: 'right' });
      doc.setDrawColor(225);
      doc.line(M, y + 1.8, PAGE_W - M, y + 1.8);
      y += 7;
    }

    const table = section.table;
    if (table) {
      const colCount = table.headers.length;
      const usable = PAGE_W - M * 2;
      const firstW = colCount === 1 ? usable : usable * (colCount > 3 ? 0.34 : 0.45);
      const otherW = colCount > 1 ? (usable - firstW) / (colCount - 1) : 0;
      const colX = (i: number) => M + (i === 0 ? 0 : firstW + otherW * (i - 1));
      const colW = (i: number) => (i === 0 ? firstW : otherW);
      const drawCell = (text: string, i: number, bold: boolean) => {
        const align = table.align?.[i] ?? 'l';
        const lines = (doc.splitTextToSize(text, colW(i) - 2) as string[]).slice(0, 2);
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        lines.forEach((l, li) => {
          if (align === 'r') doc.text(l, colX(i) + colW(i) - 1, y + li * 3.8, { align: 'right' });
          else doc.text(l, colX(i) + 1, y + li * 3.8);
        });
        return lines.length;
      };

      ensure(12);
      doc.setFillColor(238, 243, 252);
      doc.rect(M, y - 4.5, usable, 7, 'F');
      doc.setFontSize(8.5);
      doc.setTextColor(40);
      table.headers.forEach((h, i) => drawCell(h, i, true));
      y += 6;

      if (table.rows.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(120);
        doc.text('Sin registros.', M + 1, y);
        y += 6;
      }
      for (const row of table.rows) {
        ensure(10);
        doc.setFontSize(8.5);
        doc.setTextColor(30);
        let maxLines = 1;
        row.forEach((cell, i) => {
          maxLines = Math.max(maxLines, drawCell(cellText(cell, report.currency), i, false));
        });
        doc.setDrawColor(232);
        doc.line(M, y + maxLines * 3.8 - 1.5, PAGE_W - M, y + maxLines * 3.8 - 1.5);
        y += maxLines * 3.8 + 1.5;
      }
    }
    y += 6;
  }

  footer();
  return new Uint8Array(doc.output('arraybuffer'));
}
