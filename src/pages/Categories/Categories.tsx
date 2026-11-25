import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit3, Plus, Power, PowerOff, Tags } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { createCategory, listCategories, setCategoryStatus, updateCategory } from '../../services/categories/categoryService';
import type { CategoryWithCount } from '../../types';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button, IconButton } from '../../components/common/Button';
import { PageHeader } from '../../components/common/Layout';
import { TextField } from '../../components/forms/Fields';
import { Modal } from '../../components/modals/Modal';

export default function Categories() {
  const { db, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const navigate = useNavigate();
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<CategoryWithCount | 'new' | null>(null);

  const { data, loading, error, reload } = useData(() => listCategories(db, business.id, { includeInactive: true }), [business.id]);

  const toggle = async (c: CategoryWithCount) => {
    try {
      await setCategoryStatus(db, business.id, c.id, c.status === 'active' ? 'inactive' : 'active');
      bump();
      toast(c.status === 'active' ? 'Categoría desactivada' : 'Categoría reactivada', 'success');
    } catch (err) {
      reportError(err, 'category-status');
    }
  };

  const visible = data?.filter((c) => showInactive || c.status === 'active') ?? [];

  return (
    <>
      <PageHeader title="Categorías" backTo="/more" actions={<IconButton label="Nueva categoría" onClick={() => setEditing('new')}><Plus size={22} /></IconButton>} />
      <div className="chips">
        <button className={`chip ${!showInactive ? 'active' : ''}`} onClick={() => setShowInactive(false)}>Activas</button>
        <button className={`chip ${showInactive ? 'active' : ''}`} onClick={() => setShowInactive(true)}>Activas e inactivas</button>
      </div>
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorBox onRetry={reload} />
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Tags size={40} />} title="Sin categorías" text="Organiza tus productos por categorías, por ejemplo Papelería, Bebidas o Ropa." action={<Button icon={<Plus size={20} />} onClick={() => setEditing('new')}>Crear categoría</Button>} />
        </div>
      ) : (
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            {visible.map((c) => (
              <div key={c.id} className="list-item">
                <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, minWidth: 0 }} onClick={() => navigate(`/products?category=${c.id}`)}>
                  <div className="item-title">{c.name} {c.status === 'inactive' && <Badge tone="gray">Inactiva</Badge>}</div>
                  <div className="item-sub">{c.product_count} {c.product_count === 1 ? 'producto' : 'productos'}{c.description ? ` · ${c.description}` : ''}</div>
                </button>
                <IconButton label="Editar" flat onClick={() => setEditing(c)}><Edit3 size={20} /></IconButton>
                <IconButton label={c.status === 'active' ? 'Desactivar' : 'Reactivar'} flat onClick={() => toggle(c)}>
                  {c.status === 'active' ? <PowerOff size={20} /> : <Power size={20} />}
                </IconButton>
              </div>
            ))}
          </div>
        </div>
      )}
      {editing && (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (name, description) => {
            try {
              if (editing === 'new') await createCategory(db, business.id, { name, description });
              else await updateCategory(db, business.id, editing.id, { name, description });
              bump();
              toast('Categoría guardada', 'success');
              setEditing(null);
            } catch (err) {
              reportError(err, 'category-save');
            }
          }}
        />
      )}
    </>
  );
}

function CategoryDialog({ category, onClose, onSave }: { category: CategoryWithCount | null; onClose: () => void; onSave: (name: string, description: string) => Promise<void> }) {
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={category ? 'Editar categoría' : 'Nueva categoría'}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} onClick={async () => { setBusy(true); await onSave(name, description); setBusy(false); }}>Guardar</Button>
        </>
      }
    >
      <TextField label="Nombre *" value={name} onChange={setName} maxLength={60} autoFocus />
      <TextField label="Descripción" value={description} onChange={setDescription} maxLength={200} />
    </Modal>
  );
}
