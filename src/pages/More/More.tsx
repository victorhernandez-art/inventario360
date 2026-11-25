import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, DatabaseBackup, Download, Info, Boxes, RefreshCw, ScanLine, Settings, Store, Tags, Users } from 'lucide-react';
import { APP_BRAND, APP_NAME, APP_SLOGAN, APP_VERSION, UPDATE_REPO } from '../../appInfo';
import { checkForUpdate, openApkDownload, type UpdateInfo } from '../../services/update/updateService';
import { updatesConfigured } from '../../components/common/UpdateBanner';
import { Button } from '../../components/common/Button';
import { Banner } from '../../components/common/Feedback';

function Item({ to, icon, title, sub, tone }: { to: string; icon: ReactNode; title: string; sub: string; tone: string }) {
  return (
    <Link to={to} className="list-item tappable">
      <div className={`thumb tone-${tone}`}>{icon}</div>
      <div className="grow">
        <div className="item-title">{title}</div>
        <div className="item-sub">{sub}</div>
      </div>
      <ChevronRight size={20} color="var(--muted)" />
    </Link>
  );
}

export default function More() {
  return (
    <>
      <div className="page-head"><h1 style={{ fontSize: 22 }}>Más</h1></div>
      <div className="card" style={{ padding: '4px 14px' }}>
        <div className="list">
          <Item to="/businesses" icon={<Store size={22} />} title="Mis negocios" sub="Crear, editar, activar y cambiar de negocio" tone="blue" />
          <Item to="/customers" icon={<Users size={22} />} title="Clientes y crédito" sub="Ventas a crédito, abonos y saldos" tone="orange" />
          <Item to="/categories" icon={<Tags size={22} />} title="Categorías" sub="Organiza tus productos" tone="blue" />
          <Item to="/inventory" icon={<Boxes size={22} />} title="Inventario" sub="Alertas y movimientos de existencias" tone="orange" />
          <Item to="/scan" icon={<ScanLine size={22} />} title="Escáner de códigos" sub="Consulta productos con la cámara" tone="green" />
          <Item to="/settings" icon={<Settings size={22} />} title="Configuración" sub="Comprobantes, inventario y formatos" tone="gray" />
          <Item to="/backup" icon={<DatabaseBackup size={22} />} title="Respaldo y restauración" sub="Protege tu información" tone="red" />
          <Item to="/about" icon={<Info size={22} />} title="Acerca de" sub={`Versión ${APP_VERSION}`} tone="gray" />
        </div>
      </div>
      <p className="muted small" style={{ textAlign: 'center', marginTop: 16 }}>
        {APP_NAME} · Desarrollado por {APP_BRAND}
      </p>
      <p className="muted small" style={{ textAlign: 'center' }}>{APP_SLOGAN}</p>
    </>
  );
}

export function About() {
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<null | { kind: 'latest' } | { kind: 'error' } | { kind: 'available'; info: UpdateInfo }>(null);

  const checkNow = async () => {
    if (!updatesConfigured()) return;
    setChecking(true);
    setStatus(null);
    try {
      const info = await checkForUpdate(UPDATE_REPO, APP_VERSION);
      setStatus(info ? { kind: 'available', info } : { kind: 'latest' });
    } catch {
      setStatus({ kind: 'error' });
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <div className="onboard" style={{ padding: 0, minHeight: 'auto', background: 'transparent' }}>
        <div className="hero">
          <div className="logo">360</div>
          <h1>{APP_NAME}</h1>
          <div className="slogan">{APP_SLOGAN}</div>
        </div>
      </div>
      <div className="card">
        <div className="kpi"><span className="muted">Aplicación</span><span className="v">{APP_NAME}</span></div>
        <div className="kpi"><span className="muted">Desarrollado por</span><span className="v">{APP_BRAND}</span></div>
        <div className="kpi"><span className="muted">Versión instalada</span><span className="v">{APP_VERSION}</span></div>
        <div className="kpi"><span className="muted">Licencia</span><span className="v">Gratuita</span></div>
        {updatesConfigured() && (
          <div className="mt">
            <Button block variant="secondary" icon={<RefreshCw size={18} />} loading={checking} onClick={checkNow}>
              Buscar actualizaciones
            </Button>
          </div>
        )}
      </div>
      {status?.kind === 'latest' && <Banner tone="ok">Tienes la última versión instalada ({APP_VERSION}).</Banner>}
      {status?.kind === 'error' && <Banner tone="warn">No se pudo comprobar si hay actualizaciones. Revisa tu conexión a internet.</Banner>}
      {status?.kind === 'available' && (
        <Banner tone="info" icon={<Download size={20} />}>
          <div className="bold">Nueva versión {status.info.version} disponible</div>
          {status.info.notes && <div className="small" style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{status.info.notes}</div>}
          <div className="mt">
            <Button small variant="green" icon={<Download size={16} />} onClick={() => openApkDownload(status.info.apkUrl)}>
              Descargar actualización
            </Button>
          </div>
        </Banner>
      )}
      <div className="card small muted">
        <p>INVENTARIO 360 es una aplicación gratuita, sin suscripciones, sin registro y sin publicidad. Funciona sin conexión a internet y guarda tu información únicamente en tu teléfono.</p>
      </div>
    </>
  );
}
