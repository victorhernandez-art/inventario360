import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Ban, CheckCircle2, Download, Share2 } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { cancelSale, getSaleWithDetails } from '../../services/sales/saleService';
import { buildTicketDocument } from '../../services/pdf/ticketService';
import { renderTicketImage, ticketImageFileName } from '../../services/pdf/ticketImage';
import { saveToDocuments, shareFile } from '../../services/files/shareService';
import { Banner, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button } from '../../components/common/Button';
import { PageHeader } from '../../components/common/Layout';
import { useLocalImage } from '../../components/common/Thumb';
import { TextField } from '../../components/forms/Fields';
import { Modal } from '../../components/modals/Modal';
import { formatDateTime } from '../../utils/dates';

export default function SaleDetail() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { db, files, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const isNew = params.get('new') === '1';

  const { data, loading, error, reload } = useData(async () => {
    const [sale, doc] = await Promise.all([getSaleWithDetails(db, business.id, id), buildTicketDocument(db, files, business.id, id)]);
    return { sale, doc };
  }, [business.id, id]);
  const logo = useLocalImage(business.logo_path);

  if (loading && !data) return <Spinner />;
  if (error || !data) return <ErrorBox onRetry={reload} />;
  const { sale, doc } = data;
  const m = doc.model;

  const share = async () => {
    setBusy('share');
    try {
      const png = await renderTicketImage(m, doc.logoDataUrl);
      await shareFile({
        fileName: ticketImageFileName(m.folio),
        bytes: png,
        mime: 'image/png',
        title: `Comprobante ${m.folio}`,
        text: doc.shareText,
      });
    } catch (err) {
      reportError(err, 'ticket-share');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const where = await saveToDocuments(doc.fileName, doc.bytes, 'application/pdf');
      toast(`PDF guardado en ${where}`, 'success');
    } catch (err) {
      reportError(err, 'ticket-save');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title={m.folio} backTo="/sales" />
      {isNew && (
        <Banner tone="ok" icon={<CheckCircle2 size={22} />}>
          <div className="bold">¡Venta registrada!</div>
          El inventario se actualizó. Comparte o guarda el comprobante.
          <div className="mt"><Button small variant="secondary" onClick={() => setParams({}, { replace: true })}>Entendido</Button></div>
        </Banner>
      )}

      <div className="ticket">
        <div className="t-accent" />
        {sale.sale.status === 'cancelled' && <div className="stamp">CANCELADA</div>}
        <div className="t-head">
          {m.showLogo && logo && <img className="t-logo" src={logo} alt="" />}
          <div className="t-name">{m.businessName}</div>
          {m.address && <div className="t-meta-sub">{m.address}</div>}
          {m.phone && <div className="t-meta-sub">Tel. {m.phone}</div>}
          {m.bank && (
            <div className="t-bank-box">
              <div className="t-bank-title">Datos para transferencia</div>
              {m.bank.name && <div>Banco: <strong>{m.bank.name}</strong></div>}
              {m.bank.account && <div className="t-num">Cuenta/Tarjeta: <strong>{m.bank.account}</strong></div>}
              {m.bank.holder && <div>Titular: <strong>{m.bank.holder}</strong></div>}
            </div>
          )}
        </div>
        <div className="t-meta-box">
          <div>
            <div className="t-lbl">Folio</div>
            <div className="t-folio">{m.folio}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="t-lbl">Fecha</div>
            <div className="t-date">{m.dateTime}</div>
          </div>
        </div>
        <hr />
        <div className="t-items-head">
          <span>Producto</span>
          <span>Importe</span>
        </div>
        {sale.details.map((d, i) => (
          <div key={d.id} className="t-item">
            <div className="t-row">
              <strong className="t-item-name">{d.product_name}</strong>
              <strong className="t-num">{m.lines[i].totalText}</strong>
            </div>
            <div className="t-item-sub">{m.lines[i].quantityText} × {m.lines[i].unitPriceText}</div>
            {m.lines[i].discountText && <div className="t-item-disc">{m.lines[i].discountText}</div>}
          </div>
        ))}
        <hr className="solid" />
        <div className="t-row t-muted"><span>Subtotal</span><span className="t-num">{m.subtotalText}</span></div>
        {m.discountText && <div className="t-row t-disc"><span>Descuento</span><span className="t-num">{m.discountText}</span></div>}
        <div className="t-total-box">
          <span>TOTAL</span>
          <span className="t-num">{m.totalText}</span>
        </div>
        <div className="t-pay">
          <div className="t-row"><span className="t-muted">Método de pago</span><strong>{m.paymentLabel}</strong></div>
          {m.receivedText && <div className="t-row"><span className="t-muted">Recibido</span><span className="t-num">{m.receivedText}</span></div>}
          {m.changeText && <div className="t-row"><span className="t-muted">Cambio</span><strong className="t-num" style={{ color: 'var(--green)' }}>{m.changeText}</strong></div>}
        </div>
        {m.credit && (
          <div className="t-credit-box">
            <div className="t-row"><span>Cliente</span><strong>{m.credit.customerName}</strong></div>
            <div className="t-row"><span>Pagado ahora</span><span className="t-num">{m.credit.paidNowText}</span></div>
            <div className="t-row t-credit-owed"><span>QUEDA A DEBER</span><span className="t-num">{m.credit.owedText}</span></div>
          </div>
        )}
        <hr />
        <div className="c t-msg">{m.message}</div>
        {m.disclaimer && <div className="c t-disclaimer">{m.disclaimer}</div>}
      </div>

      {sale.sale.status === 'cancelled' && (
        <Banner tone="error" icon={<Ban size={22} />}>
          <div className="bold">Venta cancelada</div>
          {sale.sale.cancelled_at && <div className="small">{formatDateTime(sale.sale.cancelled_at)}</div>}
          Motivo: {sale.sale.cancellation_reason}
          <div className="small mt">Las existencias fueron devueltas al inventario y la venta ya no cuenta en los reportes.</div>
        </Banner>
      )}

      <div className="stack">
        <Button icon={<Share2 size={20} />} loading={busy === 'share'} onClick={share}>Compartir ticket (imagen)</Button>
        <Button variant="secondary" icon={<Download size={20} />} loading={busy === 'save'} onClick={save}>Guardar PDF en el teléfono</Button>
        {sale.sale.status === 'completed' && (
          <Button variant="danger-soft" icon={<Ban size={20} />} onClick={() => setCancelling(true)}>Cancelar venta</Button>
        )}
      </div>
      <p className="muted small mt" style={{ textAlign: 'center' }}>{sale.credit ? `Total de la venta: ${money(sale.sale.total)} · A crédito: ${money(sale.credit.amount)}` : `Total pagado: ${money(sale.sale.total)}`}</p>

      {cancelling && (
        <CancelDialog
          folio={m.folio}
          onClose={() => setCancelling(false)}
          onConfirm={async (reason) => {
            try {
              await cancelSale(db, business.id, id, reason);
              bump();
              toast('Venta cancelada e inventario restaurado', 'success');
              setCancelling(false);
            } catch (err) {
              reportError(err, 'sale-cancel');
            }
          }}
        />
      )}
    </>
  );
}

function CancelDialog({ folio, onClose, onConfirm }: { folio: string; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Cancelar ${folio}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Volver</Button>
          <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); await onConfirm(reason); setBusy(false); }}>Cancelar venta</Button>
        </>
      }
    >
      <p className="muted" style={{ marginBottom: 10 }}>La venta se conservará en el historial como cancelada, se devolverán los productos al inventario y dejará de contar en tus reportes. Esta acción no se puede deshacer.</p>
      <TextField label="Motivo de cancelación *" value={reason} onChange={setReason} maxLength={200} autoFocus />
    </Modal>
  );
}
