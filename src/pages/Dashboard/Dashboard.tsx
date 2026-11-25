import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, BarChart3, Boxes, Coins, Package, PackageX, Plus, Receipt, ScanLine, ShoppingCart, Sparkles, TrendingUp, ArchiveRestore, Users, Wallet } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { dashboardStats, salesByDay } from '../../services/reports/reportService';
import { listSales, PAYMENT_LABELS } from '../../services/sales/saleService';
import { lowStockProducts } from '../../services/inventory/inventoryService';
import { receivables } from '../../services/customers/customerService';
import { GLOBAL_KEYS, getGlobalSetting } from '../../services/settings/settingsService';
import { StatCard, QuickAction } from '../../components/cards/Cards';
import { Banner, EmptyState, Spinner, Badge } from '../../components/common/Feedback';
import { Button } from '../../components/common/Button';
import { addDays, formatTime, formatDate, startOfDay } from '../../utils/dates';
import { formatQty, UNIT_SHORT } from '../../utils/money';

const WEEK_DAYS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

export default function Dashboard() {
  const { db } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();

  const { data, loading } = useData(async () => {
    const today = startOfDay(new Date());
    const week = { from: addDays(today, -6).toISOString(), to: addDays(today, 1).toISOString() };
    const [stats, recent, low, daily, lastBackup, owed] = await Promise.all([
      dashboardStats(db, business.id),
      listSales(db, business.id, { limit: 5 }),
      lowStockProducts(db, business.id, 5),
      salesByDay(db, business.id, week),
      getGlobalSetting(db, GLOBAL_KEYS.lastBackupAt),
      receivables(db, business.id),
    ]);
    return { stats, recent, low, daily, lastBackup, owed };
  }, [business.id]);

  if (loading && !data) return <Spinner />;
  if (!data) return null;
  const { stats, recent, low, daily, lastBackup, owed } = data;
  const maxDay = Math.max(1, ...daily.map((d) => d.total));
  const backupStale = stats.productCount + stats.totalSales > 0 && (!lastBackup || Date.now() - new Date(lastBackup).getTime() > 7 * 86_400_000);

  return (
    <>
      {stats.productCount === 0 && (
        <div className="card" style={{ background: 'linear-gradient(135deg,#1558d6,#3b82f6)', color: '#fff' }}>
          <div className="row">
            <Sparkles size={28} />
            <div className="grow">
              <div className="bold" style={{ fontSize: 17 }}>Paso 1: registra tu primer producto</div>
              <div style={{ opacity: 0.9, fontSize: 14 }}>Con tus productos podrás vender, controlar existencias y ver reportes.</div>
            </div>
          </div>
          <Button variant="outline" block className="mt" onClick={() => navigate('/products/new')} icon={<Plus size={20} />}>
            Registrar producto
          </Button>
        </div>
      )}
      {stats.productCount > 0 && stats.totalSales === 0 && (
        <div className="card" style={{ background: 'linear-gradient(135deg,#129a4b,#22c55e)', color: '#fff' }}>
          <div className="row">
            <ShoppingCart size={28} />
            <div className="grow">
              <div className="bold" style={{ fontSize: 17 }}>Paso 2: realiza tu primera venta</div>
              <div style={{ opacity: 0.95, fontSize: 14 }}>Busca o escanea un producto, cóbralo y comparte el comprobante.</div>
            </div>
          </div>
          <Button variant="outline" block className="mt" onClick={() => navigate('/sales/new')} icon={<Receipt size={20} />}>
            Nueva venta
          </Button>
        </div>
      )}
      {backupStale && (
        <Banner tone="warn" icon={<ArchiveRestore size={22} />}>
          <div className="bold">Respalda tu información</div>
          {lastBackup ? `Tu último respaldo fue el ${formatDate(lastBackup)}.` : 'Aún no has creado un respaldo.'} Si desinstalas la app o pierdes el teléfono, tus datos se perderían.
          <div className="mt">
            <Button small variant="secondary" onClick={() => navigate('/backup')}>
              Crear respaldo
            </Button>
          </div>
        </Banner>
      )}

      <div className="stats">
        <StatCard icon={<ShoppingCart size={22} />} label="Ventas de hoy" value={String(stats.salesToday)} tone="blue" to="/sales" />
        <StatCard icon={<Coins size={22} />} label="Ingresos de hoy" value={money(stats.revenueToday)} tone="green" to="/sales" />
        <StatCard icon={<Package size={22} />} label="Productos" value={String(stats.productCount)} tone="blue" to="/products" />
        <StatCard icon={<TrendingUp size={22} />} label="Ganancia bruta est. hoy" value={money(stats.grossProfitToday)} tone="green" to="/reports" />
        <StatCard icon={<AlertTriangle size={22} />} label="Stock bajo" value={String(stats.lowStockCount)} tone="orange" to="/inventory" />
        <StatCard icon={<PackageX size={22} />} label="Agotados" value={String(stats.outOfStockCount)} tone="red" to="/inventory" />
        <StatCard icon={<Wallet size={22} />} label="Por cobrar" value={money(owed.total)} tone={owed.total > 0 ? 'red' : 'green'} to="/customers" />
      </div>

      <div className="quick">
        <QuickAction to="/sales/new" icon={<ShoppingCart size={22} />} label="Nueva venta" tone="green" />
        <QuickAction to="/customers" icon={<Users size={22} />} label="Clientes y crédito" tone="orange" />
        <QuickAction to="/products/new" icon={<Plus size={22} />} label="Registrar producto" tone="blue" />
        <QuickAction to="/inventory" icon={<Boxes size={22} />} label="Inventario" tone="orange" />
        <QuickAction to="/scan" icon={<ScanLine size={22} />} label="Escanear código" tone="blue" />
        <QuickAction to="/reports" icon={<BarChart3 size={22} />} label="Ver reportes" tone="blue" />
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Ventas de los últimos 7 días</h2>
        </div>
        {stats.totalSales === 0 ? (
          <div className="muted small">Cuando registres ventas aparecerán aquí.</div>
        ) : (
          <div className="bars">
            {daily.map((d) => (
              <div className="bar" key={d.day} title={`${d.day}: ${money(d.total)}`}>
                <div className="fill" style={{ height: `${Math.max(3, (d.total / maxDay) * 100)}%`, opacity: d.total ? 1 : 0.25 }} />
                <div className="lbl">{WEEK_DAYS[new Date(`${d.day}T12:00:00`).getDay()]}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Últimas ventas</h2>
          <Link to="/sales" className="small bold" style={{ color: 'var(--blue)', textDecoration: 'none' }}>Ver todas</Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState icon={<Receipt size={36} />} title="Aún no hay ventas" text="Tus ventas aparecerán aquí en cuanto registres la primera." />
        ) : (
          <div className="list">
            {recent.map((s) => (
              <Link key={s.id} to={`/sales/${s.id}`} className="list-item tappable">
                <div className="grow">
                  <div className="item-title">{s.folio}</div>
                  <div className="item-sub">
                    {formatDate(s.sale_date)} {formatTime(s.sale_date)} · {PAYMENT_LABELS[s.payment_method]}
                  </div>
                </div>
                <div className="item-end">
                  <div className="price">{money(s.total)}</div>
                  {s.status === 'cancelled' && <Badge tone="red">Cancelada</Badge>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Productos con stock bajo</h2>
          <Link to="/inventory" className="small bold" style={{ color: 'var(--blue)', textDecoration: 'none' }}>Ver alertas</Link>
        </div>
        {low.length === 0 ? (
          <div className="muted small">{stats.productCount === 0 ? 'Registra productos para ver alertas de inventario.' : 'Todo en orden: ningún producto con stock bajo.'}</div>
        ) : (
          <div className="list">
            {low.map((p) => (
              <Link key={p.id} to={`/products/${p.id}`} className="list-item tappable">
                <div className="grow">
                  <div className="item-title">{p.name}</div>
                  <div className="item-sub">Mínimo: {formatQty(p.min_stock)}</div>
                </div>
                <Badge tone="orange">
                  {formatQty(p.stock)} {UNIT_SHORT[p.unit]}
                </Badge>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
