import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowDownUp, ClipboardCheck, DollarSign, Edit3, Package, PowerOff, Power, QrCode, Share2, History } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { getProduct, getProductCodes, setProductStatus, updatePrices } from '../../services/products/productService';
import { adjustStock, listMovements, MANUAL_MOVEMENT_OPTIONS, MOVEMENT_LABELS, registerMovement, type ManualMovementType } from '../../services/inventory/inventoryService';
import { shareFile } from '../../services/files/shareService';
import { base64ToBytes } from '../../utils/base64';
import { formatDateTime, rangeFor, type RangeKey } from '../../utils/dates';
import { centsToInput, formatQty, parseMoney, parseQuantity, UNIT_LABELS, UNIT_SHORT, unitAllowsDecimals } from '../../utils/money';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button, IconButton } from '../../components/common/Button';
import { PageHeader } from '../../components/common/Layout';
import { Thumb } from '../../components/common/Thumb';
import { KpiRow } from '../../components/cards/Cards';
import { MoneyField, NumberField, SelectField, TextField } from '../../components/forms/Fields';
import { Modal, useConfirm } from '../../components/modals/Modal';
import { StockBadge } from './Products';

type Dialog = null | 'movement' | 'adjust' | 'price' | 'qr';

export default function ProductDetail() {
  const { id = '' } = useParams();
  const { db, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [period, setPeriod] = useState<RangeKey | 'all'>('all');
  const [confirm, confirmEl] = useConfirm();

  const { data, loading, error, reload } = useData(async () => {
    const product = await getProduct(db, business.id, id);
    const codes = await getProductCodes(db, business.id, id);
    const movements = await listMovements(db, business.id, {
      productId: id,
      range: period === 'all' ? undefined : rangeFor(period),
      limit: 100,
    });
    return { product, codes, movements };
  }, [business.id, id, period]);

  if (loading && !data) return <Spinner />;
  if (error || !data) return <ErrorBox onRetry={reload} />;
  const { product: p, codes, movements } = data;
  const inactive = p.status === 'inactive';

  const toggleStatus = async () => {
    const ok = await confirm({
      title: inactive ? 'Reactivar producto' : 'Desactivar producto',
      message: inactive
        ? 'El producto volverá a estar disponible para vender.'
        : 'El producto ya no aparecerá en ventas ni en el catálogo activo. Su historial se conserva y sus códigos quedan libres.',
      confirmLabel: inactive ? 'Reactivar' : 'Desactivar',
      danger: !inactive,
    });
    if (!ok) return;
    try {
      await setProductStatus(db, business.id, p.id, inactive ? 'active' : 'inactive');
      bump();
      toast(inactive ? 'Producto reactivado' : 'Producto desactivado', 'success');
    } catch (err) {
      reportError(err, 'product-status');
    }
  };

  return (
    <>
      <PageHeader
        title="Producto"
        backTo="/products"
        actions={
          <IconButton label="Editar" onClick={() => navigate(`/products/${p.id}/edit`)}>
            <Edit3 size={20} />
          </IconButton>
        }
      />

      <div className="card">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Thumb path={p.image_path} large fallback={<Package size={36} />} />
          <div className="grow">
            <div style={{ fontSize: 19, fontWeight: 800 }}>{p.name}</div>
            <div className="muted small">{p.category_name ?? 'Sin categoría'} · {UNIT_LABELS[p.unit]}</div>
            <div className="row wrap mt" style={{ gap: 6 }}>
              {inactive ? <Badge tone="gray">Inactivo</Badge> : <StockBadge stock={p.stock} min={p.min_stock} unit={p.unit} />}
            </div>
          </div>
        </div>
        {p.description && <p className="muted mt">{p.description}</p>}
        <div className="mt">
          <KpiRow label="Precio de venta" value={money(p.sale_price)} />
          <KpiRow label="Precio de compra" value={money(p.cost_price)} />
          <KpiRow label="Ganancia bruta por unidad" value={money(p.sale_price - p.cost_price)} tone="green" />
          <KpiRow label="Existencia" value={`${formatQty(p.stock)} ${UNIT_SHORT[p.unit]}`} />
          <KpiRow label="Stock mínimo" value={`${formatQty(p.min_stock)} ${UNIT_SHORT[p.unit]}`} />
        </div>
      </div>

      {!inactive && (
        <div className="card">
          <h2>Acciones</h2>
          <div className="stack">
            <Button icon={<ArrowDownUp size={20} />} onClick={() => setDialog('movement')}>Registrar entrada o salida</Button>
            <div className="row">
              <Button className="grow" variant="secondary" icon={<ClipboardCheck size={20} />} onClick={() => setDialog('adjust')}>Ajustar existencia</Button>
              <Button className="grow" variant="secondary" icon={<DollarSign size={20} />} onClick={() => setDialog('price')}>Actualizar precio</Button>
            </div>
            <Button variant="outline" icon={<QrCode size={20} />} onClick={() => setDialog('qr')}>Ver código QR propio</Button>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Códigos registrados</h2>
        {codes.length === 0 ? (
          <div className="muted small">Este producto no tiene código de barras. Puedes usar su QR propio.</div>
        ) : (
          <div className="list">
            {codes.map((c) => (
              <div key={c.id} className="list-item">
                <div className="grow item-title">{c.code}</div>
                <Badge tone="gray">{c.code_type === 'INTERNAL' ? 'Interno' : c.code_type}</Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Historial de movimientos</h2>
        </div>
        <div className="chips">
          {(['all', 'today', 'last7', 'thisMonth'] as const).map((k) => (
            <button key={k} className={`chip ${period === k ? 'active' : ''}`} onClick={() => setPeriod(k)}>
              {k === 'all' ? 'Todo' : k === 'today' ? 'Hoy' : k === 'last7' ? '7 días' : 'Este mes'}
            </button>
          ))}
        </div>
        {movements.length === 0 ? (
          <EmptyState icon={<History size={36} />} title="Sin movimientos" text="No hay movimientos en este periodo." />
        ) : (
          <div className="list">
            {movements.map((m) => (
              <div key={m.id} className="list-item">
                <div className="grow">
                  <div className="item-title">{MOVEMENT_LABELS[m.movement_type]}</div>
                  <div className="item-sub">{formatDateTime(m.created_at)}{m.notes ? ` · ${m.notes}` : ''}</div>
                </div>
                <div className="item-end">
                  <div className="bold" style={{ color: m.quantity > 0 ? 'var(--green)' : 'var(--red)' }}>
                    {m.quantity > 0 ? '+' : ''}{formatQty(m.quantity)}
                  </div>
                  <div className="item-sub">{formatQty(m.previous_stock)} → {formatQty(m.resulting_stock)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Button block variant={inactive ? 'green' : 'danger-soft'} icon={inactive ? <Power size={20} /> : <PowerOff size={20} />} onClick={toggleStatus}>
        {inactive ? 'Reactivar producto' : 'Desactivar producto'}
      </Button>

      {dialog === 'movement' && <MovementDialog productId={p.id} unit={p.unit} onClose={() => setDialog(null)} />}
      {dialog === 'adjust' && <AdjustDialog productId={p.id} current={p.stock} unit={p.unit} onClose={() => setDialog(null)} />}
      {dialog === 'price' && <PriceDialog productId={p.id} cost={p.cost_price} price={p.sale_price} onClose={() => setDialog(null)} />}
      {dialog === 'qr' && <QrDialog payload={p.own_qr_code} name={p.name} businessName={business.name} onClose={() => setDialog(null)} />}
      {confirmEl}
    </>
  );
}

function MovementDialog({ productId, unit, onClose }: { productId: string; unit: Parameters<typeof unitAllowsDecimals>[0]; onClose: () => void }) {
  const { db, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const [type, setType] = useState<ManualMovementType>('purchase_in');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const q = parseQuantity(qty);
    if (q === null || q <= 0) return setError('Captura una cantidad mayor a cero.');
    if (!unitAllowsDecimals(unit) && !Number.isInteger(q)) return setError('Este producto solo admite cantidades enteras.');
    setBusy(true);
    try {
      await registerMovement(db, business.id, { productId, type, quantity: q, notes });
      bump();
      toast('Movimiento registrado', 'success');
      onClose();
    } catch (err) {
      reportError(err, 'movement');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Registrar movimiento" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Guardar</Button></>}>
      <SelectField label="Tipo de movimiento" value={type} onChange={(v) => setType(v as ManualMovementType)} options={MANUAL_MOVEMENT_OPTIONS.map((o) => ({ value: o.type, label: o.label }))} />
      <NumberField label="Cantidad" value={qty} onChange={(v) => { setQty(v); setError(null); }} error={error} autoFocus />
      <TextField label="Observaciones (opcional)" value={notes} onChange={setNotes} maxLength={200} />
    </Modal>
  );
}

function AdjustDialog({ productId, current, unit, onClose }: { productId: string; current: number; unit: Parameters<typeof unitAllowsDecimals>[0]; onClose: () => void }) {
  const { db, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const [counted, setCounted] = useState(String(current));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const q = parseQuantity(counted);
    if (q === null) return setError('Captura la existencia contada.');
    if (!unitAllowsDecimals(unit) && !Number.isInteger(q)) return setError('Este producto solo admite cantidades enteras.');
    setBusy(true);
    try {
      await adjustStock(db, business.id, productId, q, notes);
      bump();
      toast('Existencia ajustada', 'success');
      onClose();
    } catch (err) {
      reportError(err, 'adjust');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Ajustar existencia" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Aplicar ajuste</Button></>}>
      <p className="muted small" style={{ marginBottom: 10 }}>Captura la cantidad real que tienes (conteo físico). Se registrará un ajuste positivo o negativo con la diferencia.</p>
      <NumberField label={`Existencia actual en sistema: ${formatQty(current)}`} value={counted} onChange={(v) => { setCounted(v); setError(null); }} error={error} autoFocus />
      <TextField label="Motivo (opcional)" value={notes} onChange={setNotes} maxLength={200} />
    </Modal>
  );
}

function PriceDialog({ productId, cost, price, onClose }: { productId: string; cost: number; price: number; onClose: () => void }) {
  const { db, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const [c, setC] = useState(centsToInput(cost));
  const [s, setS] = useState(centsToInput(price));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const cc = parseMoney(c);
    const ss = parseMoney(s);
    if (cc === null || ss === null) return toast('Captura importes válidos.', 'error');
    setBusy(true);
    try {
      await updatePrices(db, business.id, productId, { cost_price: cc, sale_price: ss });
      bump();
      toast('Precios actualizados', 'success');
      onClose();
    } catch (err) {
      reportError(err, 'price');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Actualizar precios" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Guardar</Button></>}>
      <MoneyField label="Precio de compra" value={c} onChange={setC} />
      <MoneyField label="Precio de venta" value={s} onChange={setS} />
      <p className="muted small">Las ventas anteriores conservan el precio y costo con el que se registraron.</p>
    </Modal>
  );
}

function QrDialog({ payload, name, businessName, onClose }: { payload: string; name: string; businessName: string; onClose: () => void }) {
  const { toast, reportError } = useApp();
  const { data } = useData(() => QRCode.toDataURL(payload, { width: 520, margin: 2, errorCorrectionLevel: 'M' }), [payload]);

  const share = async () => {
    if (!data) return;
    try {
      await shareFile({ fileName: `QR-${name.replace(/[^\w-]+/g, '_')}.png`, bytes: base64ToBytes(data), mime: 'image/png', title: `QR de ${name}` });
    } catch (err) {
      reportError(err, 'qr-share');
    }
  };

  return (
    <Modal title="QR propio del producto" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cerrar</Button><Button icon={<Share2 size={20} />} onClick={share} disabled={!data}>Compartir imagen</Button></>}>
      <div className="qr-box">
        {data ? <img src={data} alt={`Código QR de ${name}`} /> : <Spinner />}
        <div className="bold mt">{name}</div>
      </div>
      <p className="muted small mt">
        Este QR contiene únicamente un identificador del producto (no incluye precio ni existencia), por lo que no cambia al actualizarlos. Solo funciona dentro de <strong>{businessName}</strong>; otro negocio no lo reconocerá.
      </p>
      <Button variant="ghost" small onClick={() => { void navigator.clipboard?.writeText(payload); toast('Identificador copiado'); }}>Copiar identificador</Button>
    </Modal>
  );
}
