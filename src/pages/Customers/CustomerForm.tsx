import { useRef, useState } from 'react';
import { Building2, Check, Plus, Search, X } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { createCustomer, listCustomers, listDepartments, updateCustomer } from '../../services/customers/customerService';
import type { Customer } from '../../types';
import { Button } from '../../components/common/Button';
import { SelectField, TextField } from '../../components/forms/Fields';
import { Modal } from '../../components/modals/Modal';

/** Alta o edición de un cliente. */
export function CustomerFormDialog({
  customer,
  defaultDepartment = '',
  onClose,
  onSaved,
}: {
  customer?: Customer;
  defaultDepartment?: string;
  onClose: () => void;
  onSaved: (c: Customer) => void;
}) {
  const { db, reportError, bump, toast } = useApp();
  const business = useBusiness();
  const [name, setName] = useState(customer?.name ?? '');
  const [department, setDepartment] = useState(customer?.department ?? defaultDepartment);
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [notes, setNotes] = useState(customer?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const { data: departments } = useData(() => listDepartments(db, business.id), [business.id]);

  const save = async () => {
    if (lock.current || !name.trim()) return;
    lock.current = true;
    setBusy(true);
    try {
      const input = { name, department, phone, notes };
      const saved = customer ? await updateCustomer(db, business.id, customer.id, input) : await createCustomer(db, business.id, input);
      bump();
      toast(customer ? 'Cliente actualizado' : 'Cliente registrado', 'success');
      onSaved(saved);
    } catch (err) {
      reportError(err, 'customer-save');
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title={customer ? 'Editar cliente' : 'Nuevo cliente'}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button loading={busy} disabled={!name.trim()} onClick={save}>Guardar</Button>
        </>
      }
    >
      <TextField label="Nombre *" value={name} onChange={setName} maxLength={80} autoFocus placeholder="Ej. Doña Mary" />
      <TextField
        label="Dependencia o área (opcional)"
        value={department}
        onChange={setDepartment}
        maxLength={80}
        placeholder="Ej. Primaria Juárez, Palacio Municipal"
      />
      {departments && departments.length > 0 && (
        <div className="chips" style={{ marginTop: -4, marginBottom: 10 }}>
          {departments.map((d) => (
            <button
              key={d}
              type="button"
              className={`chip ${department.trim().toLowerCase() === d.toLowerCase() ? 'active' : ''}`}
              onClick={() => setDepartment(d)}
            >
              {d}
            </button>
          ))}
        </div>
      )}
      <TextField label="Teléfono (opcional)" value={phone} onChange={setPhone} maxLength={30} inputMode="tel" />
      <TextField label="Notas (opcional)" value={notes} onChange={setNotes} maxLength={200} placeholder="Ej. Oficina 2, turno matutino" />
    </Modal>
  );
}

/** Selector compacto de cliente: filtro por dependencia, búsqueda por nombre y lista colapsable al elegir. */
export function CustomerPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { db } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const [department, setDepartment] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(!value);
  const [creating, setCreating] = useState(false);

  const { data: departments } = useData(() => listDepartments(db, business.id), [business.id]);
  const { data: allCustomers } = useData(() => listCustomers(db, business.id), [business.id]);
  const { data: customers } = useData(
    () => listCustomers(db, business.id, { department: department || undefined, search }),
    [business.id, department, search],
  );

  const deptOptions = [
    { value: '', label: 'Todas las dependencias / áreas' },
    ...(departments ?? []).map((d) => ({ value: d, label: d })),
    ...(departments && departments.length > 0 ? [{ value: '__none__', label: 'Sin dependencia asignada' }] : []),
  ];

  const list = customers ?? [];
  const selected = (allCustomers ?? list).find((c) => c.id === value) ?? null;
  const showList = open || !selected;

  return (
    <div style={{ marginBottom: 10 }}>
      <SelectField
        label="Dependencia / Área"
        value={department}
        onChange={(v) => {
          setDepartment(v);
          setOpen(true);
        }}
        options={deptOptions}
      />

      <div className="row between" style={{ marginBottom: 6 }}>
        <div className="field-label" style={{ marginBottom: 0 }}>Cliente *</div>
        <button
          type="button"
          className="btn ghost small"
          style={{ minHeight: 28, padding: '0 4px' }}
          onClick={() => setCreating(true)}
        >
          <Plus size={16} /> Nuevo cliente
        </button>
      </div>

      {selected && !showList ? (
        <div className="picker-selected">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="picker-name">{selected.name}</div>
            {(selected.department || selected.balance > 0) && (
              <div className="picker-sub">
                {selected.department && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Building2 size={12} /> {selected.department}
                  </span>
                )}
                {selected.department && selected.balance > 0 && ' · '}
                {selected.balance > 0 && <span style={{ color: 'var(--red)', fontWeight: 700 }}>Debe {money(selected.balance)}</span>}
              </div>
            )}
          </div>
          <Button small variant="secondary" onClick={() => setOpen(true)}>Cambiar</Button>
        </div>
      ) : (
        <>
          <div className="search" style={{ marginBottom: 6 }}>
            <Search size={18} className="ico" />
            <input
              className="input"
              placeholder="Buscar por nombre o teléfono"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setSearch('')}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 0,
                  color: 'var(--muted)',
                  padding: 4,
                  cursor: 'pointer',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <X size={18} />
              </button>
            )}
          </div>

          {list.length === 0 ? (
            <div className="muted small" style={{ padding: '8px 12px', background: '#f8fafc', borderRadius: 12 }}>
              {search || department ? 'No se encontraron clientes con ese filtro.' : 'Aún no hay clientes registrados.'}
            </div>
          ) : (
            <div className="picker-list" role="listbox" aria-label="Clientes">
              {list.map((c) => {
                const active = c.id === value;
                const showDept = !!c.department && (!department || department === '__none__');
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`picker-item ${active ? 'active' : ''}`}
                    onClick={() => {
                      onChange(c.id);
                      setSearch('');
                      setOpen(false);
                    }}
                  >
                    <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
                      <div className="picker-name">{c.name}</div>
                      {(showDept || c.balance > 0) && (
                        <div className="picker-sub">
                          {showDept && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Building2 size={12} /> {c.department}
                            </span>
                          )}
                          {showDept && c.balance > 0 && ' · '}
                          {c.balance > 0 && <span style={{ color: 'var(--red)', fontWeight: 700 }}>Debe {money(c.balance)}</span>}
                        </div>
                      )}
                    </div>
                    {active && <Check size={18} color="var(--blue)" style={{ flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {creating && (
        <CustomerFormDialog
          defaultDepartment={department && department !== '__none__' ? department : ''}
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            setCreating(false);
            if (c.department && department && department !== '__none__' && c.department.toLowerCase() !== department.toLowerCase()) {
              setDepartment('');
            }
            setSearch('');
            setOpen(false);
            onChange(c.id);
          }}
        />
      )}
    </div>
  );
}
