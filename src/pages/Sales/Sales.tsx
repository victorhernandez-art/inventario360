import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Receipt, Search } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { listSales, PAYMENT_LABELS } from '../../services/sales/saleService';
import type { SaleStatus } from '../../types';
import { formatDate, formatTime, rangeFor, RANGE_LABELS, toInputDate, type RangeKey } from '../../utils/dates';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button } from '../../components/common/Button';

type Period = RangeKey | 'all';

export default function Sales() {
  const { db } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();
  const [folio, setFolio] = useState('');
  const [period, setPeriod] = useState<Period>('today');
  const [from, setFrom] = useState(toInputDate(new Date()));
  const [to, setTo] = useState(toInputDate(new Date()));
  const [status, setStatus] = useState<SaleStatus | 'all'>('all');

  const { data, loading, error, reload } = useData(
    () =>
      listSales(db, business.id, {
        folio,
        status,
        range: period === 'all' ? undefined : rangeFor(period, new Date(), { from, to }),
        limit: 300,
      }),
    [business.id, folio, period, from, to, status],
  );

  const periods: Period[] = ['today', 'yesterday', 'last7', 'thisMonth', 'lastMonth', 'custom', 'all'];

  return (
    <>
      <div className="page-head">
        <h1 style={{ fontSize: 22 }}>Ventas</h1>
      </div>
      <Button block icon={<Plus size={22} />} variant="green" onClick={() => navigate('/sales/new')} style={{ marginBottom: 12 }}>
        Nueva venta
      </Button>

      <div className="search">
        <Search size={20} className="ico" />
        <input className="input" placeholder="Buscar por folio (ej. V-000012)" value={folio} onChange={(e) => setFolio(e.target.value)} />
      </div>
      <div className="chips">
        {periods.map((k) => (
          <button key={k} className={`chip ${period === k ? 'active' : ''}`} onClick={() => setPeriod(k)}>
            {k === 'all' ? 'Todas' : RANGE_LABELS[k]}
          </button>
        ))}
      </div>
      {period === 'custom' && (
        <div className="row">
          <div className="field grow"><label>Desde</label><input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field grow"><label>Hasta</label><input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      )}
      <div className="segmented">
        {(['all', 'completed', 'cancelled'] as const).map((s) => (
          <button key={s} className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>
            {s === 'all' ? 'Todas' : s === 'completed' ? 'Completadas' : 'Canceladas'}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorBox onRetry={reload} />
      ) : data && data.length === 0 ? (
        <div className="card"><EmptyState icon={<Receipt size={40} />} title="Sin ventas" text="No hay ventas con estos filtros." /></div>
      ) : (
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            {data?.map((s) => (
              <Link key={s.id} to={`/sales/${s.id}`} className="list-item tappable">
                <div className="grow">
                  <div className="item-title">{s.folio}</div>
                  <div className="item-sub">{formatDate(s.sale_date)} · {formatTime(s.sale_date)} · {PAYMENT_LABELS[s.payment_method]}</div>
                </div>
                <div className="item-end">
                  <div className="price" style={s.status === 'cancelled' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{money(s.total)}</div>
                  {s.status === 'cancelled' ? <Badge tone="red">Cancelada</Badge> : <Badge tone="green">Completada</Badge>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
