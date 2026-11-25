import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, Clock, CreditCard, Landmark, MoreHorizontal, Minus, Package, Percent, Plus, Receipt, ScanLine, Search, ShoppingCart, Trash2, Check } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useCart, type CartItem } from '../../contexts/CartContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { findByCode, getProduct, listProducts } from '../../services/products/productService';
import { confirmSale } from '../../services/sales/saleService';
import { computePayments } from '../../services/sales/cart';
import type { CodeType, PaymentMethod, Product } from '../../types';
import { centsToInput, formatQty, parseMoney, UNIT_SHORT, unitAllowsDecimals, lineAmount } from '../../utils/money';
import { Button } from '../../components/common/Button';
import { Banner, EmptyState } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { Thumb } from '../../components/common/Thumb';
import { MoneyField } from '../../components/forms/Fields';
import { Modal, useConfirm } from '../../components/modals/Modal';
import { ScannerOverlay } from '../../components/modals/ScannerOverlay';
import { IconButton } from '../../components/common/Button';
import { userMessage } from '../../utils/errors';
import { CustomerPicker } from '../Customers/CustomerForm';
import { QuickGrid } from './QuickGrid';

function QtyInput({ item, onCommit }: { item: CartItem; onCommit: (n: number) => void }) {
  const decimals = unitAllowsDecimals(item.unit);
  const [text, setText] = useState(formatQty(item.quantity));
  useEffect(() => setText(formatQty(item.quantity)), [item.quantity]);

  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0 || (!decimals && !Number.isInteger(n))) {
      setText(formatQty(item.quantity));
      return;
    }
    onCommit(Math.round(n * 1000) / 1000);
  };
  const step = decimals ? 0.5 : 1;

  return (
    <div className="qty">
      <button aria-label="Disminuir" onClick={() => item.quantity - step > 0 && onCommit(Math.round((item.quantity - step) * 1000) / 1000)}><Minus size={16} /></button>
      <input
        inputMode="decimal"
        aria-label="Cantidad"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(text)}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur())}
      />
      <button aria-label="Aumentar" onClick={() => onCommit(Math.round((item.quantity + step) * 1000) / 1000)}><Plus size={16} /></button>
    </div>
  );
}

type PayChoice = PaymentMethod | 'credit';

const PAY_OPTIONS: Array<{ method: PayChoice; label: string; icon: typeof Banknote }> = [
  { method: 'cash', label: 'Efectivo', icon: Banknote },
  { method: 'transfer', label: 'Transferencia', icon: Landmark },
  { method: 'card', label: 'Tarjeta', icon: CreditCard },
  { method: 'other', label: 'Otro', icon: MoreHorizontal },
  { method: 'credit', label: 'A crédito', icon: Clock },
];

export default function Pos() {
  const { db, settings, toast, reportError } = useApp();
  const business = useBusiness();
  const cart = useCart();
  const money = useMoney();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<{ text: string; kind: 'ok' | 'warn'; code?: string; type?: CodeType } | null>(null);
  const [discountFor, setDiscountFor] = useState<CartItem | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [confirm, confirmEl] = useConfirm();

  const { data: products } = useData(() => listProducts(db, business.id, { search, limit: 40 }), [business.id, search]);

  const tryAdd = (product: Product, quiet = false): boolean => {
    if (product.status !== 'active') {
      toast('Este producto está inactivo.', 'error');
      return false;
    }
    const inCart = cart.items.find((i) => i.productId === product.id)?.quantity ?? 0;
    if (!settings.allow_negative_stock && inCart + 1 > product.stock) {
      toast(product.stock <= 0 ? `"${product.name}" está agotado.` : `Solo hay ${formatQty(product.stock)} ${UNIT_SHORT[product.unit]} de "${product.name}".`, 'error');
      return false;
    }
    cart.add(product, 1);
    if (!quiet) toast(`Agregado: ${product.name}`, 'success');
    return true;
  };

  const addParam = params.get('add');
  useEffect(() => {
    if (!addParam) return;
    (async () => {
      try {
        tryAdd(await getProduct(db, business.id, addParam));
      } catch (err) {
        reportError(err, 'pos-add');
      } finally {
        setParams({}, { replace: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addParam]);

  const onScan = async (code: string, type: CodeType): Promise<boolean> => {
    try {
      const found = await findByCode(db, business.id, code);
      if (found.kind === 'found') {
        const ok = tryAdd(found.product, true);
        setLastScan({ kind: ok ? 'ok' : 'warn', text: ok ? `Agregado: ${found.product.name}` : `No se pudo agregar: ${found.product.name}` });
        return ok;
      } else if (found.kind === 'other_business') {
        setLastScan({ kind: 'warn', text: 'Ese QR pertenece a otro negocio.' });
        return false;
      } else {
        setLastScan({ kind: 'warn', text: `Código ${code} no registrado.`, code, type });
        return false;
      }
    } catch (err) {
      reportError(err, 'pos-scan');
      return false;
    }
  };

  const clearCart = async () => {
    if (cart.items.length === 0) return;
    if (await confirm({ title: 'Vaciar carrito', message: 'Se quitarán todos los productos de esta venta.', confirmLabel: 'Vaciar', danger: true })) cart.clear();
  };

  const totals = cart.totals;
  const overStock = cart.items.some((i) => !settings.allow_negative_stock && i.quantity > i.stock);

  return (
    <>
      <PageHeader
        title="Nueva venta"
        backTo="/sales"
        actions={
          <>
            <IconButton label="Escanear producto" onClick={() => { setLastScan(null); setScanning(true); }}><ScanLine size={22} /></IconButton>
            <IconButton label="Vaciar carrito" onClick={clearCart}><Trash2 size={22} /></IconButton>
          </>
        }
      />

      <div className="search">
        <Search size={20} className="ico" />
        <input className="input" placeholder="Buscar producto por nombre o código" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {search.trim() && products && (
        <div className="card" style={{ padding: '4px 14px' }}>
          {products.length === 0 ? (
            <div className="muted" style={{ padding: 12 }}>Sin resultados para "{search}".</div>
          ) : (
            <div className="list">
              {products.map((p) => (
                <button key={p.id} className="list-item tappable" onClick={() => { if (tryAdd(p)) setSearch(''); }}>
                  <Thumb path={p.image_path} fallback={<Package size={22} />} />
                  <div className="grow">
                    <div className="item-title">{p.name}</div>
                    <div className="item-sub">Existencia: {formatQty(p.stock)} {UNIT_SHORT[p.unit]}</div>
                  </div>
                  <div className="price">{money(p.sale_price)}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {cart.items.length === 0 ? (
        <>
          <div className="card">
            <EmptyState icon={<ShoppingCart size={40} />} title="Carrito vacío" text="Busca un producto, escanéalo o elígelo de la lista para agregarlo a la venta." action={<Button icon={<ScanLine size={20} />} onClick={() => { setLastScan(null); setScanning(true); }}>Escanear producto</Button>} />
          </div>
          {!search.trim() && <QuickGrid onAdd={(p) => tryAdd(p)} />}
        </>
      ) : (
        <div className="card" style={{ padding: '4px 14px' }}>
          {cart.items.map((i) => {
            const line = totals?.lines.find((l) => l.productId === i.productId);
            const lineTotal = line ? line.total : lineAmount(i.quantity, i.unitPrice) - i.discount;
            const short = !settings.allow_negative_stock && i.quantity > i.stock;
            return (
              <div key={i.productId} className="list-item" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div className="grow">
                  <div className="item-title" style={{ whiteSpace: 'normal' }}>{i.name}</div>
                  <div className="item-sub">{money(i.unitPrice)} / {UNIT_SHORT[i.unit]}</div>
                  {short && <div className="small bold" style={{ color: 'var(--red)' }}>Solo hay {formatQty(i.stock)} disponibles</div>}
                  {i.discount > 0 && <div className="small" style={{ color: 'var(--green)' }}>Descuento: -{money(i.discount)}</div>}
                </div>
                <div className="item-end">
                  <div className="price">{money(lineTotal)}</div>
                  <button className="btn ghost small" style={{ minHeight: 28, padding: 0 }} onClick={() => setDiscountFor(i)}><Percent size={14} /> Descuento</button>
                </div>
                <div className="row between" style={{ width: '100%' }}>
                  <QtyInput item={i} onCommit={(n) => cart.setQuantity(i.productId, n)} />
                  <IconButton label={`Quitar ${i.name}`} flat onClick={() => cart.remove(i.productId)}><Trash2 size={20} color="var(--red)" /></IconButton>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {cart.items.length > 0 && !search.trim() && (
        <>
          <Button block variant="secondary" icon={<Plus size={20} />} onClick={() => setShowGrid((v) => !v)} style={{ marginBottom: 10 }}>
            {showGrid ? 'Ocultar productos' : 'Agregar más productos'}
          </Button>
          {showGrid && <QuickGrid onAdd={(p) => tryAdd(p)} />}
        </>
      )}

      {cart.totalsError && cart.items.length > 0 && <Banner tone="warn">{cart.totalsError}</Banner>}

      {cart.items.length > 0 && (
        <div className="pos-bar">
          {totals && totals.discount > 0 && (
            <div className="total-line muted"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
          )}
          {totals && totals.discount > 0 && (
            <div className="total-line" style={{ color: 'var(--green)' }}><span>Descuentos</span><span>-{money(totals.discount)}</span></div>
          )}
          <div className="total-line big" style={{ paddingTop: 0 }}><span>Total</span><span>{totals ? money(totals.total) : '—'}</span></div>
          <Button block className="mt" variant="green" icon={<Receipt size={22} />} disabled={!totals || overStock || totals.total <= 0} onClick={() => setCheckout(true)}>
            Cobrar
          </Button>
        </div>
      )}

      {scanning && (
        <ScannerOverlay title="Escanear productos" onCode={onScan} onClose={() => setScanning(false)}>
          <div className="scan-result">
            <div className="row">
              <ShoppingCart size={20} />
              <div className="grow">
                {lastScan ? (
                  <div className="bold" style={{ color: lastScan.kind === 'ok' ? 'var(--green)' : 'var(--orange)' }}>{lastScan.text}</div>
                ) : (
                  <div className="muted">Escanea los productos del cliente</div>
                )}
                <div className="muted small">{cart.items.length} en el carrito{totals ? ` · ${money(totals.total)}` : ''}</div>
              </div>
              <Button small icon={<Check size={18} />} onClick={() => setScanning(false)}>Listo</Button>
            </div>
            {lastScan?.code && (
              <Button small block variant="secondary" className="mt" icon={<Plus size={18} />} onClick={() => { setScanning(false); navigate(`/products/new?code=${encodeURIComponent(lastScan.code!)}&type=${lastScan.type ?? 'OTHER'}`); }}>
                Registrar producto con este código
              </Button>
            )}
          </div>
        </ScannerOverlay>
      )}

      {discountFor && (
        <LineDiscountDialog
          item={discountFor}
          onClose={() => setDiscountFor(null)}
          onSave={(cents) => { cart.setDiscount(discountFor.productId, cents); setDiscountFor(null); }}
        />
      )}

      {checkout && totals && <CheckoutDialog onClose={() => setCheckout(false)} onDone={(saleId) => navigate(`/sales/${saleId}?new=1`, { replace: true })} />}
      {confirmEl}
    </>
  );
}

function LineDiscountDialog({ item, onClose, onSave }: { item: CartItem; onClose: () => void; onSave: (cents: number) => void }) {
  const money = useMoney();
  const [value, setValue] = useState(item.discount ? centsToInput(item.discount) : '');
  const max = lineAmount(item.quantity, item.unitPrice);
  const cents = value.trim() === '' ? 0 : parseMoney(value);
  const error = cents === null ? 'Captura un importe válido.' : cents > max ? `No puede ser mayor a ${money(max)}.` : null;
  return (
    <Modal title="Descuento del producto" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={!!error} onClick={() => onSave(cents ?? 0)}>Aplicar</Button></>}>
      <div className="muted small" style={{ marginBottom: 8 }}>{item.name} · importe {money(max)}</div>
      <MoneyField label="Descuento en pesos" value={value} onChange={setValue} error={error} autoFocus />
      <div className="row wrap">
        {[5, 10, 15, 20].map((pct) => (
          <Button key={pct} small variant="secondary" onClick={() => setValue(centsToInput(Math.round((max * pct) / 100)))}>{pct}%</Button>
        ))}
        <Button small variant="ghost" onClick={() => setValue('')}>Quitar</Button>
      </div>
    </Modal>
  );
}

function CheckoutDialog({ onClose, onDone }: { onClose: () => void; onDone: (saleId: string) => void }) {
  const { db, reportError, bump } = useApp();
  const business = useBusiness();
  const cart = useCart();
  const money = useMoney();
  const [method, setMethod] = useState<PayChoice>('cash');
  const [customerId, setCustomerId] = useState('');
  const [initial, setInitial] = useState('');
  const [received, setReceived] = useState('');
  const [general, setGeneral] = useState(cart.generalDiscount ? centsToInput(cart.generalDiscount) : '');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const totals = cart.totals;
  const generalCents = general.trim() === '' ? 0 : parseMoney(general);
  const afterLines = totals ? totals.subtotal - totals.lineDiscounts : 0;

  useEffect(() => {
    if (generalCents !== null) cart.setGeneralDiscount(generalCents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generalCents]);

  const total = totals?.total ?? 0;
  const isCredit = method === 'credit';
  const cashLike: PaymentMethod = method === 'credit' ? 'other' : method;
  const initialCents = initial.trim() === '' ? 0 : parseMoney(initial);
  const initialError = !isCredit || initialCents === null ? (isCredit ? 'Importe no válido.' : null) : initialCents >= total && total > 0 ? 'El pago inicial debe ser menor al total; si pagan todo, usa otro método.' : null;
  const receivedCents = method === 'cash' ? (received.trim() === '' ? 0 : parseMoney(received)) : total;
  let payError: string | null = null;
  let change = 0;
  if (!totals) payError = cart.totalsError;
  else if (generalCents === null) payError = 'El descuento general no es válido.';
  else if (receivedCents === null) payError = 'El importe recibido no es válido.';
  else if (!isCredit) {
    try {
      change = computePayments(total, [{ method: cashLike, amount: receivedCents }]).change;
    } catch (err) {
      payError = method === 'cash' && receivedCents === 0 ? null : userMessage(err);
    }
  }
  const canConfirm = isCredit
    ? !!totals && total > 0 && generalCents !== null && !!customerId && initialCents !== null && !initialError
    : !!totals && total > 0 && generalCents !== null && receivedCents !== null && !(method === 'cash' && receivedCents < total);

  const suggestions = [...new Set([total, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 20000) * 20000, Math.ceil(total / 50000) * 50000])].filter((n) => n >= total && n > 0);

  const submit = async () => {
    if (lock.current || !canConfirm || !totals) return;
    lock.current = true;
    setBusy(true);
    try {
      const res = await confirmSale(db, business.id, {
        clientRequestId: cart.requestId,
        items: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity, discount: i.discount })),
        generalDiscount: generalCents ?? 0,
        payments: isCredit ? (initialCents ? [{ method: 'cash' as const, amount: initialCents }] : []) : [{ method: cashLike, amount: receivedCents ?? total }],
        credit: isCredit ? { customerId } : undefined,
      });
      cart.clear();
      cart.newRequest();
      bump();
      onDone(res.sale.id);
    } catch (err) {
      reportError(err, 'sale-confirm');
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Confirmar venta"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Volver</Button>
          <Button variant="green" icon={<Check size={20} />} loading={busy} disabled={!canConfirm} onClick={submit}>Confirmar venta</Button>
        </>
      }
    >
      {totals && (
        <div style={{ marginBottom: 12 }}>
          {totals.lines.map((l) => (
            <div key={l.productId} className="total-line small">
              <span>{formatQty(l.quantity)} × {l.name}</span>
              <span>{money(l.total)}</span>
            </div>
          ))}
          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />
          <div className="total-line"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
          {totals.lineDiscounts > 0 && <div className="total-line" style={{ color: 'var(--green)' }}><span>Descuentos por producto</span><span>-{money(totals.lineDiscounts)}</span></div>}
          {totals.generalDiscount > 0 && <div className="total-line" style={{ color: 'var(--green)' }}><span>Descuento general</span><span>-{money(totals.generalDiscount)}</span></div>}
          <div className="total-line big"><span>Total</span><span>{money(totals.total)}</span></div>
        </div>
      )}

      <MoneyField label="Descuento general (opcional)" value={general} onChange={setGeneral} error={generalCents === null ? 'Importe no válido.' : cart.totalsError} />
      <div className="row wrap" style={{ marginBottom: 12 }}>
        {[5, 10].map((pct) => (
          <Button key={pct} small variant="secondary" onClick={() => setGeneral(centsToInput(Math.round((afterLines * pct) / 100)))}>{pct}%</Button>
        ))}
        <Button small variant="ghost" onClick={() => setGeneral('')}>Sin descuento</Button>
      </div>

      <div className="field-label" style={{ marginBottom: 6 }}>Método de pago</div>
      <div className="pay-grid">
        {PAY_OPTIONS.map(({ method: m, label, icon: Icon }) => (
          <button key={m} className={method === m ? 'active' : ''} onClick={() => setMethod(m)}>
            <Icon size={22} />
            {label}
          </button>
        ))}
      </div>

      {method === 'cash' && (
        <>
          <MoneyField label="Importe recibido" value={received} onChange={setReceived} autoFocus />
          <div className="row wrap" style={{ marginBottom: 8 }}>
            {suggestions.map((s) => (
              <Button key={s} small variant="secondary" onClick={() => setReceived(centsToInput(s))}>{s === total ? 'Exacto' : money(s)}</Button>
            ))}
          </div>
          {receivedCents !== null && receivedCents >= total && total > 0 ? (
            <div className="banner ok" style={{ justifyContent: 'space-between' }}><span>Cambio a entregar</span><strong style={{ fontSize: 20 }}>{money(change)}</strong></div>
          ) : receivedCents !== null && receivedCents > 0 ? (
            <div className="banner error">Faltan {money(total - receivedCents)} para cubrir el total.</div>
          ) : null}
        </>
      )}
      {isCredit && (
        <>
          <CustomerPicker value={customerId} onChange={setCustomerId} />
          <MoneyField label="Pago inicial en efectivo (opcional)" value={initial} onChange={setInitial} error={initialError} />
          <div className="banner warn" style={{ justifyContent: 'space-between' }}>
            <span>Quedará a deber</span>
            <strong style={{ fontSize: 20 }}>{money(Math.max(0, total - (initialCents ?? 0)))}</strong>
          </div>
        </>
      )}
      {payError && method !== 'cash' && !isCredit && <Banner tone="error">{payError}</Banner>}
      <p className="muted small mt">Al confirmar se descontará el inventario y se generará el comprobante.</p>
    </Modal>
  );
}
