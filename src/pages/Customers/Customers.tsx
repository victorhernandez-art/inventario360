import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, ChevronRight, Plus, Search, Users } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { listCustomers, listDepartments, receivables } from '../../services/customers/customerService';
import { Button } from '../../components/common/Button';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { CustomerFormDialog } from './CustomerForm';

/** Clientes y cuentas por cobrar (ventas a crédito). */
export default function Customers() {
  const { db } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [creating, setCreating] = useState(false);

  const { data, loading, error, reload } = useData(async () => {
    const [list, owed, departments] = await Promise.all([
      listCustomers(db, business.id, { search, department: department || undefined, onlyDebtors }),
      receivables(db, business.id),
      listDepartments(db, business.id),
    ]);
    return { list, owed, departments };
  }, [business.id, search, department, onlyDebtors]);

  return (
    <>
      <PageHeader title="Clientes y crédito" backTo="/more" actions={<Button small icon={<Plus size={18} />} onClick={() => setCreating(true)}>Nuevo</Button>} />

      {data && (
        <div className="card">
          <div className="kpi">
            <span className="muted">Por cobrar</span>
            <span className="v" style={{ color: data.owed.total > 0 ? 'var(--red)' : 'var(--green)' }}>{money(data.owed.total)}</span>
          </div>
          <div className="muted small">{data.owed.debtors === 0 ? 'Nadie te debe por ahora.' : `${data.owed.debtors} cliente(s) con saldo pendiente`}</div>
        </div>
      )}

      <div className="search">
        <Search size={20} className="ico" />
        <input className="input" placeholder="Buscar por nombre, dependencia o teléfono" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="chips">
        <button className={`chip ${!onlyDebtors ? 'active' : ''}`} onClick={() => setOnlyDebtors(false)}>Todos</button>
        <button className={`chip ${onlyDebtors ? 'active' : ''}`} onClick={() => setOnlyDebtors(true)}>Con deuda</button>
      </div>
      {data && data.departments.length > 0 && (
        <div className="chips" style={{ marginTop: -2 }}>
          <button className={`chip ${department === '' ? 'active' : ''}`} onClick={() => setDepartment('')}>Todas las áreas</button>
          {data.departments.map((d) => (
            <button key={d} className={`chip ${department === d ? 'active' : ''}`} onClick={() => setDepartment(d)}>
              {d}
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <Spinner />
      ) : error || !data ? (
        <ErrorBox onRetry={reload} />
      ) : data.list.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Users size={40} />}
            title={search || onlyDebtors ? 'Sin resultados' : 'Aún no tienes clientes'}
            text={search || onlyDebtors ? 'Prueba con otra búsqueda.' : 'Registra a tus clientes para poder venderles a crédito y llevar sus abonos.'}
            action={!search && !onlyDebtors ? <Button icon={<Plus size={20} />} onClick={() => setCreating(true)}>Nuevo cliente</Button> : undefined}
          />
        </div>
      ) : (
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            {data.list.map((c) => (
              <Link key={c.id} to={`/customers/${c.id}`} className="list-item tappable">
                <div className="thumb tone-blue">{c.name.trim().charAt(0).toUpperCase()}</div>
                <div className="grow">
                  <div className="item-title">{c.name}</div>
                  <div className="item-sub" style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    {c.department && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Building2 size={12} /> {c.department}
                      </span>
                    )}
                    {c.department && c.phone && <span>·</span>}
                    <span>{c.phone || (!c.department ? 'Sin teléfono' : '')}</span>
                  </div>
                </div>
                {c.balance > 0 ? <div className="price" style={{ color: 'var(--red)' }}>{money(c.balance)}</div> : <Badge tone="green">Al corriente</Badge>}
                <ChevronRight size={20} color="var(--muted)" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {creating && <CustomerFormDialog onClose={() => setCreating(false)} onSaved={(c) => { setCreating(false); navigate(`/customers/${c.id}`); }} />}
    </>
  );
}

