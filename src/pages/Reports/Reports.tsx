import { useState } from 'react';
import { FileDown, FileSpreadsheet, Info } from 'lucide-react';
import { strToU8 } from 'fflate';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { buildReport, cellText, reportFileName, reportToCsv, REPORT_LABELS, type ReportKind } from '../../services/reports/reportDocument';
import { salesByDay } from '../../services/reports/reportService';
import { renderReportPdf } from '../../services/pdf/reportPdf';
import { saveToDocuments, shareFile } from '../../services/files/shareService';
import { rangeFor, RANGE_LABELS, toInputDate, type RangeKey } from '../../utils/dates';
import { Banner, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/modals/Modal';

const PERIODS: RangeKey[] = ['today', 'yesterday', 'last7', 'thisMonth', 'lastMonth', 'custom'];

export default function Reports() {
  const { db, toast, reportError } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const [kind, setKind] = useState<ReportKind>('sales');
  const [period, setPeriod] = useState<RangeKey>('last7');
  const [from, setFrom] = useState(toInputDate(new Date()));
  const [to, setTo] = useState(toInputDate(new Date()));
  const [exporting, setExporting] = useState<null | { format: 'pdf' | 'csv' }>(null);

  const invalidRange = period === 'custom' && from > to;

  const { data, loading, error, reload } = useData(async () => {
    if (invalidRange) return undefined;
    const range = rangeFor(period, new Date(), { from, to });
    const doc = await buildReport(db, business, kind, range);
    const daily = kind === 'sales' ? await salesByDay(db, business.id, range) : [];
    return { doc, daily };
  }, [business.id, business.name, business.currency, kind, period, from, to]);

  const makeFile = (format: 'pdf' | 'csv') => {
    const doc = data!.doc;
    return format === 'pdf'
      ? { bytes: renderReportPdf(doc), mime: 'application/pdf', fileName: reportFileName(doc, 'pdf') }
      : { bytes: strToU8(reportToCsv(doc)), mime: 'text/csv', fileName: reportFileName(doc, 'csv') };
  };

  const doShare = async () => {
    if (!exporting || !data) return;
    try {
      const f = makeFile(exporting.format);
      await shareFile({ ...f, title: data.doc.title });
      setExporting(null);
    } catch (err) {
      reportError(err, 'report-share');
    }
  };

  const doSave = async () => {
    if (!exporting || !data) return;
    try {
      const f = makeFile(exporting.format);
      const where = await saveToDocuments(f.fileName, f.bytes, f.mime);
      toast(`Guardado en ${where}`, 'success');
      setExporting(null);
    } catch (err) {
      reportError(err, 'report-save');
    }
  };

  const doc = data?.doc;
  const maxDay = Math.max(1, ...(data?.daily.map((d) => d.total) ?? [1]));

  return (
    <>
      <div className="page-head"><h1 style={{ fontSize: 22 }}>Reportes</h1></div>
      <div className="segmented">
        {(Object.keys(REPORT_LABELS) as ReportKind[]).map((k) => (
          <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
            {k === 'sales' ? 'Ventas' : k === 'products' ? 'Productos' : 'Inventario'}
          </button>
        ))}
      </div>

      {kind !== 'inventory' && (
        <>
          <div className="chips">
            {PERIODS.map((k) => (
              <button key={k} className={`chip ${period === k ? 'active' : ''}`} onClick={() => setPeriod(k)}>{RANGE_LABELS[k]}</button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="row">
              <div className="field grow"><label>Desde</label><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="field grow"><label>Hasta</label><input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
            </div>
          )}
          {invalidRange && <Banner tone="error">La fecha inicial no puede ser posterior a la final.</Banner>}
        </>
      )}

      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorBox onRetry={reload} />
      ) : doc ? (
        <>
          {doc.periodLabel && <div className="muted small" style={{ margin: '0 2px 8px' }}>Periodo: {doc.periodLabel}</div>}

          {kind === 'sales' && data && data.daily.length > 1 && data.daily.length <= 31 && (
            <div className="card">
              <h2>Ventas por día</h2>
              <div className="bars">
                {data.daily.map((d) => (
                  <div className="bar" key={d.day} title={`${d.day}: ${money(d.total)}`}>
                    <div className="fill" style={{ height: `${Math.max(3, (d.total / maxDay) * 100)}%`, opacity: d.total ? 1 : 0.25 }} />
                    {data.daily.length <= 8 && <div className="lbl">{d.day.slice(8)}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {doc.sections.map((s) => (
            <div className="card" key={s.heading}>
              <h2>{s.heading}</h2>
              {s.note && <Banner tone="info" icon={<Info size={18} />}>{s.note}</Banner>}
              {s.kpis?.map((k) => (
                <div className="kpi" key={k.label}>
                  <span className="muted">{k.label}</span>
                  <span className="v">{cellText(k.value, doc.currency)}</span>
                </div>
              ))}
              {s.table && (s.table.rows.length === 0 ? (
                <div className="muted small">Sin registros en este periodo.</div>
              ) : (
                <div className="table-scroll">
                  <table className="simple">
                    <thead><tr>{s.table.headers.map((h, i) => <th key={h} className={s.table!.align?.[i] === 'r' ? 'r' : ''}>{h}</th>)}</tr></thead>
                    <tbody>
                      {s.table.rows.map((r, ri) => (
                        <tr key={ri}>{r.map((c, ci) => <td key={ci} className={s.table!.align?.[ci] === 'r' ? 'r' : ''}>{cellText(c, doc.currency)}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          ))}

          <div className="row">
            <Button className="grow" icon={<FileDown size={20} />} onClick={() => setExporting({ format: 'pdf' })}>Exportar PDF</Button>
            <Button className="grow" variant="secondary" icon={<FileSpreadsheet size={20} />} onClick={() => setExporting({ format: 'csv' })}>Exportar CSV</Button>
          </div>
        </>
      ) : null}

      {exporting && (
        <Modal title={`Exportar ${exporting.format.toUpperCase()}`} onClose={() => setExporting(null)}>
          <p className="muted" style={{ marginBottom: 12 }}>
            {exporting.format === 'csv' ? 'El archivo CSV se puede abrir en Excel y Google Sheets.' : 'Se generará un PDF con los datos que ves en pantalla.'}
          </p>
          <div className="stack">
            <Button onClick={doShare}>Compartir (WhatsApp, correo, Drive…)</Button>
            <Button variant="secondary" onClick={doSave}>Guardar en Documentos del teléfono</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
