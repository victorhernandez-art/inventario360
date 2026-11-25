import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ArrowLeft, BarChart3, Check, ChevronDown, Home, Menu, Package, Plus, Settings, ShoppingCart } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { Modal } from '../modals/Modal';
import { Button, IconButton } from './Button';
import { Thumb } from './Thumb';
import { APP_NAME } from '../../appInfo';

export function BusinessAvatar({ name, logo }: { name: string; logo: string | null }) {
  return (
    <div className="biz-avatar">
      {logo ? <Thumb path={logo} fallback={name.slice(0, 1).toUpperCase()} /> : name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function TopBar() {
  const { active, businesses, switchBusiness, reportError, toast } = useApp();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  if (!active) return null;
  const choices = businesses.filter((b) => b.status === 'active');

  const choose = async (id: string) => {
    try {
      await switchBusiness(id);
      setOpen(false);
      const name = businesses.find((b) => b.id === id)?.name;
      if (id !== active.id) toast(`Negocio activo: ${name}`, 'success');
      navigate('/');
    } catch (err) {
      reportError(err, 'switch-business');
    }
  };

  return (
    <>
      <header className="topbar">
        <button className="biz-switch" onClick={() => setOpen(true)} aria-label="Cambiar de negocio">
          <BusinessAvatar name={active.name} logo={active.logo_path} />
          <div className="meta">
            <div className="brand">{APP_NAME}</div>
            <div className="name">{active.name}</div>
          </div>
          {active.is_demo === 1 && <span className="demo-tag">DEMO</span>}
          <ChevronDown size={20} />
        </button>
      </header>
      {open && (
        <Modal title="Cambiar de negocio" onClose={() => setOpen(false)}>
          <div className="list">
            {choices.map((b) => (
              <button key={b.id} className="list-item tappable" onClick={() => choose(b.id)}>
                <BusinessAvatar name={b.name} logo={b.logo_path} />
                <div className="grow">
                  <div className="item-title">
                    {b.name} {b.is_demo === 1 && <span className="demo-tag">DEMO</span>}
                  </div>
                  <div className="item-sub">
                    {b.product_count} productos · {b.sales_count} ventas
                  </div>
                </div>
                {b.id === active.id && <Check size={22} color="var(--green)" />}
              </button>
            ))}
          </div>
          <div className="row mt">
            <Button
              variant="secondary"
              className="grow"
              icon={<Plus size={20} />}
              onClick={() => {
                setOpen(false);
                navigate('/businesses/new');
              }}
            >
              Nuevo negocio
            </Button>
            <Button
              variant="outline"
              className="grow"
              icon={<Settings size={20} />}
              onClick={() => {
                setOpen(false);
                navigate('/businesses');
              }}
            >
              Administrar
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

const TABS = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/products', label: 'Productos', icon: Package },
  { to: '/sales', label: 'Ventas', icon: ShoppingCart },
  { to: '/reports', label: 'Reportes', icon: BarChart3 },
  { to: '/more', label: 'Más', icon: Menu },
];

export function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      {TABS.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
          <span className="nav-ico">
            <Icon size={22} />
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function PageHeader({ title, actions, backTo }: { title: string; actions?: ReactNode; backTo?: string }) {
  const navigate = useNavigate();
  return (
    <div className="page-head">
      <IconButton label="Volver" onClick={() => (backTo ? navigate(backTo) : navigate(-1))}>
        <ArrowLeft size={22} />
      </IconButton>
      <h1>{title}</h1>
      {actions}
    </div>
  );
}
