import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Edit3, Plus, Power, PowerOff, Sparkles, Store, Trash2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { listBusinesses, setBusinessStatus } from '../../services/business/businessService';
import { createDemoBusiness, deleteDemoBusiness } from '../../services/business/demoService';
import { deleteMedia } from '../../services/files/mediaService';
import { formatDate } from '../../utils/dates';
import { Badge, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button, IconButton } from '../../components/common/Button';
import { BusinessAvatar } from '../../components/common/Layout';
import { PageHeader } from '../../components/common/Layout';
import { useConfirm } from '../../components/modals/Modal';

export default function Businesses() {
  const { db, files, active, switchBusiness, reload, toast, reportError } = useApp();
  const navigate = useNavigate();
  const [confirm, confirmEl] = useConfirm();
  const [busy, setBusy] = useState(false);
  const { data, loading, error, reload: refetch } = useData(() => listBusinesses(db), []);

  const toggle = async (id: string, status: 'active' | 'inactive') => {
    try {
      await setBusinessStatus(db, id, status === 'active' ? 'inactive' : 'active');
      await reload();
      toast(status === 'active' ? 'Negocio desactivado' : 'Negocio activado', 'success');
    } catch (err) {
      reportError(err, 'business-status');
    }
  };

  const makeDemo = async () => {
    setBusy(true);
    try {
      const demo = await createDemoBusiness(db);
      await switchBusiness(demo.id);
      await reload();
      toast('Negocio DEMO creado. Los datos de prueba no se mezclan con tus negocios.', 'success');
      navigate('/');
    } catch (err) {
      reportError(err, 'demo-create');
    } finally {
      setBusy(false);
    }
  };

  const removeDemo = async (id: string, name: string) => {
    const ok = await confirm({
      title: 'Eliminar negocio DEMO',
      message: `Se eliminarán "${name}" y todos sus productos, ventas e inventario de demostración. Tus negocios reales no se verán afectados. Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar DEMO',
      danger: true,
    });
    if (!ok) return;
    try {
      const { mediaPaths } = await deleteDemoBusiness(db, id);
      for (const p of mediaPaths) await deleteMedia(files, p);
      await reload();
      toast('Negocio DEMO eliminado', 'success');
    } catch (err) {
      reportError(err, 'demo-delete');
    }
  };

  const hasDemo = data?.some((b) => b.is_demo === 1);

  return (
    <>
      <PageHeader title="Mis negocios" backTo="/more" actions={<IconButton label="Nuevo negocio" onClick={() => navigate('/businesses/new')}><Plus size={22} /></IconButton>} />
      {loading && !data ? (
        <Spinner />
      ) : error || !data ? (
        <ErrorBox onRetry={refetch} />
      ) : (
        <>
          {data.map((b) => (
            <div className="card" key={b.id} style={b.status === 'inactive' ? { opacity: 0.75 } : undefined}>
              <div className="row">
                <BusinessAvatar name={b.name} logo={b.logo_path} />
                <div className="grow">
                  <div className="item-title" style={{ whiteSpace: 'normal' }}>{b.name}</div>
                  <div className="item-sub">{b.owner ?? 'Sin propietario'} · Creado el {formatDate(b.created_at)}</div>
                  <div className="row wrap mt" style={{ gap: 6 }}>
                    {active?.id === b.id && <Badge tone="green">Activo ahora</Badge>}
                    {b.status === 'inactive' && <Badge tone="gray">Desactivado</Badge>}
                    {b.is_demo === 1 && <Badge tone="orange">DEMO</Badge>}
                    <Badge tone="blue">{b.product_count} productos</Badge>
                    <Badge tone="blue">{b.sales_count} ventas</Badge>
                    <Badge tone="gray">{b.currency}</Badge>
                  </div>
                </div>
              </div>
              <div className="row wrap mt">
                {active?.id !== b.id && b.status === 'active' && (
                  <Button small icon={<Check size={18} />} onClick={async () => { try { await switchBusiness(b.id); toast(`Negocio activo: ${b.name}`, 'success'); } catch (e) { reportError(e, 'switch'); } }}>Usar este negocio</Button>
                )}
                <Button small variant="secondary" icon={<Edit3 size={18} />} onClick={() => navigate(`/businesses/${b.id}/edit`)}>Editar</Button>
                <Button small variant="outline" icon={b.status === 'active' ? <PowerOff size={18} /> : <Power size={18} />} onClick={() => toggle(b.id, b.status)}>
                  {b.status === 'active' ? 'Desactivar' : 'Activar'}
                </Button>
                {b.is_demo === 1 && (
                  <Button small variant="danger-soft" icon={<Trash2 size={18} />} onClick={() => removeDemo(b.id, b.name)}>Eliminar DEMO</Button>
                )}
              </div>
            </div>
          ))}
          <div className="card">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Store size={26} color="var(--blue)" />
              <div className="grow muted small">
                Los negocios con ventas o movimientos históricos no se eliminan: puedes desactivarlos para conservar su información.
              </div>
            </div>
          </div>
          <Button block variant="secondary" icon={<Plus size={20} />} onClick={() => navigate('/businesses/new')}>Crear nuevo negocio</Button>
          {!hasDemo && (
            <Button block variant="outline" className="mt" icon={<Sparkles size={20} />} loading={busy} onClick={makeDemo}>Crear negocio de demostración (DEMO)</Button>
          )}
        </>
      )}
      {confirmEl}
    </>
  );
}
