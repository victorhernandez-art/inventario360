import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownUp, Clock, PackageX, TrendingDown } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { getStockAlerts, listMovements, MOVEMENT_LABELS, type AlertProduct } from '../../services/inventory/inventoryService';
import type { MovementType } from '../../types';
import { formatDateTime, rangeFor, toInputDate, type RangeKey, RANGE_LABELS } from '../../utils/dates';
import { formatQty, UNIT_SHORT } from '../../utils/money';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { SelectField } from '../../components/forms/Fields';
import type { ReactNode } from 'react';

function AlertSection({ title, icon, tone, items, empty }: { title: string; icon: ReactNode; tone: 'orange' | 'red' | 'blue' | 'gray'; items: AlertProduct[]; empty: string }) {
  return (
    <div className="card">
      <div className="card-head">
        <h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{icon}{title}</h2>
        <Badge tone={tone}>{items.length}</Badge>
      </div>
      {items.length === 0 ? (
        <div className="muted small">{empty}</div>
      ) : (
        <div className="list">
          {items.slice(0, 30).map((p) => (
            <Link key={p.id} to={`/products/${p.id}`} className="list-item tappable">
              <div className="grow">
                <div className="item-title">{p.name}</div>
                <div className="item-sub">
                  {p.last_movement_at !== undefined
                    ? p.last_movement_at ? `Último movimiento: ${formatDateTime(p.last_movement_at)}` : 'Sin movimientos registrados'
                    : `Mínimo: ${formatQty(p.min_stock)}`}
                </div>
              </div>
              <Badge tone={tone}>{formatQty(p.stock)} {UNIT_SHORT[p.unit]}</Badge>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Inventory() {
  const { db } = useApp();
  const business = useBusiness();
  const [tab, setTab] = useState<'alerts' | 'movements'>('alerts');
  const [period, setPeriod] = useState<RangeKey>('last7');
  const [from, setFrom] = useState(toInputDate(new Date()));
  const [to, setTo] = useState(toInputDate(new Date()));
  const [type, setType] = useState<'all' | MovementType>('all');

  const alerts = useData(() => getStockAlerts(db, business.id), [business.id]);
  const moves = useData(
    () =>
      listMovements(db, business.id, {
        range: rangeFor(period, new Date(), { from, to }),
        type: type === 'all' ? undefined : type,
        limit: 300,
      }),
    [business.id, period, from, to, type],
  );

  return (
    <>
      <PageHeader title="Inventario" backTo="/more" />
      <div className="segmented">
        <button className={tab === 'alerts' ? 'active' : ''} onClick={() => setTab('alerts')}>Alertas</button>
        <button className={tab === 'movements' ? 'active' : ''} onClick={() => setTab('movements')}>Movimientos</button>
      </div>

      {tab === 'alerts' &&
        (alerts.loading && !alerts.data ? (
          <Spinner />
        ) : alerts.error || !alerts.data ? (
          <ErrorBox onRetry={alerts.reload} />
        ) : (
          <>
            <AlertSection title="Agotados" icon={<PackageX size={20} color="var(--red)" />} tone="red" items={alerts.data.out} empty="No tienes productos agotados." />
            <AlertSection title="Stock bajo" icon={<AlertTriangle size={20} color="var(--orange)" />} tone="orange" items={alerts.data.low} empty="Ningún producto está en su stock mínimo." />
            <AlertSection title="Próximos a agotarse" icon={<TrendingDown size={20} color="var(--blue)" />} tone="blue" items={alerts.data.near} empty="Ningún producto está cerca de su stock mínimo." />
            <AlertSection title="Sin movimiento" icon={<Clock size={20} color="var(--muted)" />} tone="gray" items={alerts.data.noMovement} empty="Todos tus productos han tenido movimiento reciente." />
          </>
        ))}

      {tab === 'movements' && (
        <>
          <div className="chips">
            {(['today', 'yesterday', 'last7', 'thisMonth', 'lastMonth', 'custom'] as RangeKey[]).map((k) => (
              <button key={k} className={`chip ${period === k ? 'active' : ''}`} onClick={() => setPeriod(k)}>{RANGE_LABELS[k]}</button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="row">
              <div className="field grow"><label>Desde</label><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="field grow"><label>Hasta</label><input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
            </div>
          )}
          <SelectField label="Tipo de movimiento" value={type} onChange={(v) => setType(v as 'all' | MovementType)} options={[{ value: 'all', label: 'Todos' }, ...(Object.keys(MOVEMENT_LABELS) as MovementType[]).map((t) => ({ value: t, label: MOVEMENT_LABELS[t] }))]} />
          {moves.loading && !moves.data ? (
            <Spinner />
          ) : moves.error ? (
            <ErrorBox onRetry={moves.reload} />
          ) : moves.data && moves.data.length === 0 ? (
            <div className="card"><EmptyState icon={<ArrowDownUp size={40} />} title="Sin movimientos" text="No hay movimientos de inventario en este periodo." /></div>
          ) : (
            <div className="card" style={{ padding: '4px 14px' }}>
              <div className="list">
                {moves.data?.map((m) => (
                  <Link key={m.id} to={`/products/${m.product_id}`} className="list-item tappable">
                    <div className="grow">
                      <div className="item-title">{m.product_name}</div>
                      <div className="item-sub">{MOVEMENT_LABELS[m.movement_type]} · {formatDateTime(m.created_at)}</div>
                    </div>
                    <div className="item-end">
                      <div className="bold" style={{ color: m.quantity > 0 ? 'var(--green)' : 'var(--red)' }}>{m.quantity > 0 ? '+' : ''}{formatQty(m.quantity)}</div>
                      <div className="item-sub">{formatQty(m.previous_stock)} → {formatQty(m.resulting_stock)}</div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
