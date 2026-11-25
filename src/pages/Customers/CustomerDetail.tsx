import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Banknote, Ban, Building2, CheckCircle2, CreditCard, Edit3, Landmark, MoreHorizontal, Phone, Share2, Wallet } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import {
  getCustomerStatement,
  registerCustomerPayment,
  voidCustomerPayment,
} from '../../services/customers/customerService';
import { methodLabel, paymentReceiptText, statementText } from '../../services/customers/receipt';
import { renderPaymentReceiptImage, renderStatementImage } from '../../services/customers/statementImage';
import { shareFile } from '../../services/files/shareService';
import type { CustomerPayment, PaymentMethod } from '../../types';
import { bytesToBase64 } from '../../utils/base64';
import { centsToInput, formatQty, parseMoney, UNIT_SHORT } from '../../utils/money';
import { formatDateTime } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { Button } from '../../components/common/Button';
import { Badge, Banner, ErrorBox, Spinner } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { MoneyField, TextField } from '../../components/forms/Fields';
import { Modal } from '../../components/modals/Modal';
import { CustomerFormDialog } from './CustomerForm';

const METHODS: Array<{ method: PaymentMethod; label: string; icon: typeof Banknote }> = [
  { method: 'cash', label: 'Efectivo', icon: Banknote },
  { method: 'transfer', label: 'Transferencia', icon: Landmark },
  { method: 'card', label: 'Tarjeta', icon: CreditCard },
  { method: 'other', label: 'Otro', icon: MoreHorizontal },
];

export default function CustomerDetail() {
  const { id = '' } = useParams();
  const { db, files, reportError, bump, toast } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [voiding, setVoiding] = useState<CustomerPayment | null>(null);
  const [sharing, setSharing] = useState<'statement' | 'receipt' | null>(null);
  const [last, setLast] = useState<{ payment: CustomerPayment; balanceAfter: number } | null>(null);

  const { data: st, loading, error, reload } = useData(() => getCustomerStatement(db, business.id, id), [business.id, id]);

  if (loading && !st) return <Spinner />;
  if (error || !st) return <ErrorBox onRetry={reload} />;
  const c = st.customer;

  const readLogoDataUrl = async (): Promise<string | null> => {
    if (!business.logo_path) return null;
    try {
      return `data:image/jpeg;base64,${bytesToBase64(await files.read(business.logo_path))}`;
    } catch {
      return null;
    }
  };

  const safeFileSlug = c.name.trim().replace(/[^\w-]+/g, '_') || 'cliente';

  const shareStatement = async () => {
    setSharing('statement');
    try {
      const logo = await readLogoDataUrl();
      const png = await renderStatementImage(business, st, logo);
      await shareFile({
        fileName: `EstadoCuenta-${safeFileSlug}.png`,
        bytes: png,
        mime: 'image/png',
        title: `Estado de cuenta de ${c.name}`,
        text: statementText(business, st),
      });
    } catch (err) {
      reportError(err, 'statement-share');
    } finally {
      setSharing(null);
    }
  };
  const shareReceipt = async () => {
    if (!last) return;
    setSharing('receipt');
    try {
      const logo = await readLogoDataUrl();
      const png = await renderPaymentReceiptImage(business, c.name, c.department, last.payment, last.balanceAfter, logo);
      await shareFile({
        fileName: `Abono-${safeFileSlug}.png`,
        bytes: png,
        mime: 'image/png',
        title: `Comprobante de abono - ${c.name}`,
        text: paymentReceiptText(business, c.name, last.payment, last.balanceAfter),
      });
    } catch (err) {
      reportError(err, 'receipt-share');
    } finally {
      setSharing(null);
    }
  };

  return (
    <>
      <PageHeader
        title={c.name}
        backTo="/customers"
        actions={<Button small variant="secondary" icon={<Edit3 size={18} />} onClick={() => setEditing(true)}>Editar</Button>}
      />
      {(c.department || c.phone) && (
        <div className="muted small" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          {c.department && (
            <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
              <Building2 size={14} /> {c.department}
            </span>
          )}
          {c.phone && (
            <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
              <Phone size={14} /> {c.phone}
            </span>
          )}
        </div>
      )}

      {last && (
        <Banner tone="ok" icon={<CheckCircle2 size={22} />}>
          <div className="bold">Abono de {money(last.payment.amount)} registrado</div>
          <div className="small">{last.balanceAfter > 0 ? `Saldo pendiente: ${money(last.balanceAfter)}` : '¡Cuenta liquidada! Saldo en $0.00'}</div>
          <div className="mt row wrap">
            <Button small icon={<Share2 size={16} />} loading={sharing === 'receipt'} onClick={shareReceipt}>Enviar comprobante (imagen)</Button>
            <Button small variant="secondary" onClick={() => setLast(null)}>Cerrar</Button>
          </div>
        </Banner>
      )}

      <div className="card">
        <div className="muted">Saldo pendiente</div>
        <div style={{ fontSize: 34, fontWeight: 900, color: c.balance > 0 ? 'var(--red)' : 'var(--green)' }}>{money(c.balance)}</div>
        <div className="muted small">
          Comprado a crédito {money(c.credit_total)} · Abonado {money(c.paid_total)}
        </div>
        {st.creditInFavor > 0 && <div className="small bold" style={{ color: 'var(--green)', marginTop: 6 }}>Saldo a favor del cliente: {money(st.creditInFavor)}</div>}
        <div className="stack mt">
          <Button icon={<Wallet size={20} />} disabled={c.balance <= 0} onClick={() => setPaying(true)}>Registrar abono</Button>
          <Button variant="secondary" icon={<Share2 size={20} />} loading={sharing === 'statement'} onClick={shareStatement}>Enviar estado de cuenta (imagen)</Button>
        </div>
      </div>

      <div className="card" style={{ padding: '10px 14px' }}>
        <h2>Compras a crédito</h2>
        {st.entries.length === 0 ? (
          <div className="muted">Aún no tiene compras a crédito.</div>
        ) : (
          <div className="list">
            {[...st.entries].reverse().map((e) => (
              <Link key={e.saleId} to={`/sales/${e.saleId}`} className="list-item tappable" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="item-title">{e.folio}</div>
                  <div className="item-sub">{formatDateTime(e.date)} · Total {money(e.amount)}</div>
                  {e.items.length > 0 && (
                    <div className="item-sub" style={{ whiteSpace: 'normal', marginTop: 3 }}>
                      {e.items.map((it) => `${formatQty(it.quantity)} ${UNIT_SHORT[it.unit] ?? ''} ${it.name}`.trim()).join(', ')}
                    </div>
                  )}
                </div>
                {e.remaining > 0 ? (
                  <div className="price" style={{ color: 'var(--red)' }}>Debe {money(e.remaining)}</div>
                ) : (
                  <Badge tone="green">Pagada</Badge>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: '10px 14px' }}>
        <h2>Abonos</h2>
        {st.payments.length === 0 ? (
          <div className="muted">Todavía no hay abonos.</div>
        ) : (
          <div className="list">
            {st.payments.map((p) => (
              <div key={p.id} className="list-item" style={{ opacity: p.status === 'void' ? 0.55 : 1 }}>
                <div className="grow">
                  <div className="item-title" style={{ textDecoration: p.status === 'void' ? 'line-through' : 'none' }}>{money(p.amount)} · {methodLabel(p.payment_method)}</div>
                  <div className="item-sub">
                    {formatDateTime(p.created_at)}
                    {p.notes ? ` · ${p.notes}` : ''}
                    {p.status === 'void' ? ` · ANULADO: ${p.void_reason}` : ''}
                  </div>
                </div>
                {p.status === 'active' && (
                  <Button small variant="danger-soft" icon={<Ban size={16} />} onClick={() => setVoiding(p)}>Anular</Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {paying && (
        <PayDialog
          balance={c.balance}
          onClose={() => setPaying(false)}
          onPay={async (amount, method, notes) => {
            try {
              const payment = await registerCustomerPayment(db, business.id, { customerId: c.id, amount, method, notes, clientRequestId: uuid() });
              bump();
              setLast({ payment, balanceAfter: c.balance - amount });
              setPaying(false);
              toast('Abono registrado', 'success');
            } catch (err) {
              reportError(err, 'customer-payment');
            }
          }}
        />
      )}

      {voiding && (
        <VoidDialog
          payment={voiding}
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            try {
              await voidCustomerPayment(db, business.id, voiding.id, reason);
              bump();
              setVoiding(null);
              toast('Abono anulado; el saldo se actualizó', 'success');
            } catch (err) {
              reportError(err, 'customer-void');
            }
          }}
        />
      )}

      {editing && <CustomerFormDialog customer={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </>
  );
}

function PayDialog({ balance, onClose, onPay }: { balance: number; onClose: () => void; onPay: (amount: number, method: PaymentMethod, notes: string) => Promise<void> }) {
  const money = useMoney();
  const [value, setValue] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const cents = value.trim() === '' ? null : parseMoney(value);
  const error = value.trim() === '' ? null : cents === null || cents <= 0 ? 'Captura un importe válido.' : cents > balance ? `No puede ser mayor al saldo (${money(balance)}).` : null;
  const ok = cents !== null && cents > 0 && cents <= balance;

  const submit = async () => {
    if (lock.current || !ok || cents === null) return;
    lock.current = true;
    setBusy(true);
    await onPay(cents, method, notes);
    lock.current = false;
    setBusy(false);
  };

  return (
    <Modal
      title="Registrar abono"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="green" loading={busy} disabled={!ok} onClick={submit}>Registrar abono</Button>
        </>
      }
    >
      <div className="muted" style={{ marginBottom: 8 }}>Saldo pendiente: <strong>{money(balance)}</strong></div>
      <MoneyField label="Importe del abono" value={value} onChange={setValue} error={error} autoFocus />
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <Button small variant="secondary" onClick={() => setValue(centsToInput(balance))}>Liquidar todo ({money(balance)})</Button>
        {balance >= 200 && <Button small variant="secondary" onClick={() => setValue(centsToInput(Math.floor(balance / 2)))}>La mitad</Button>}
      </div>
      <div className="field-label" style={{ marginBottom: 6 }}>Forma de pago</div>
      <div className="pay-grid">
        {METHODS.map(({ method: m, label, icon: Icon }) => (
          <button key={m} className={method === m ? 'active' : ''} onClick={() => setMethod(m)}>
            <Icon size={22} />
            {label}
          </button>
        ))}
      </div>
      <TextField label="Nota (opcional)" value={notes} onChange={setNotes} maxLength={200} />
      {ok && cents !== null && (
        <div className="banner ok" style={{ justifyContent: 'space-between' }}>
          <span>Quedará debiendo</span>
          <strong>{money(balance - cents)}</strong>
        </div>
      )}
    </Modal>
  );
}

function VoidDialog({ payment, onClose, onConfirm }: { payment: CustomerPayment; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const money = useMoney();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Anular abono"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Volver</Button>
          <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); await onConfirm(reason); setBusy(false); }}>Anular abono</Button>
        </>
      }
    >
      <p className="muted" style={{ marginBottom: 10 }}>
        El abono de {money(payment.amount)} se conservará en el historial como anulado y el cliente volverá a deber ese importe.
      </p>
      <TextField label="Motivo *" value={reason} onChange={setReason} maxLength={200} autoFocus />
    </Modal>
  );
}

