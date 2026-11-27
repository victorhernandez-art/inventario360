import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit3, Info } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { saveBusinessSettings, saveGlobalSettings, type BusinessSettings, type GlobalSettings } from '../../services/settings/settingsService';
import { parseQuantity } from '../../utils/money';
import { Button } from '../../components/common/Button';
import { PageHeader } from '../../components/common/Layout';
import { NumberField, SelectField, SwitchRow, TextField } from '../../components/forms/Fields';
import type { DateFormat, TimeFormat } from '../../utils/dates';

export default function Settings() {
  const { db, settings, globalSettings, reload, toast, reportError } = useApp();
  const business = useBusiness();
  const navigate = useNavigate();
  const [biz, setBiz] = useState<BusinessSettings>(settings);
  const [glob, setGlob] = useState<GlobalSettings>(globalSettings);
  const [minStock, setMinStock] = useState(String(settings.default_min_stock));
  const [days, setDays] = useState(String(settings.no_movement_days));
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const m = parseQuantity(minStock);
    const d = parseQuantity(days);
    if (m === null) return toast('El stock mínimo predeterminado no es válido.', 'error');
    if (d === null || d < 1 || !Number.isInteger(d)) return toast('Los días sin movimiento deben ser un número entero mayor a cero.', 'error');
    setSaving(true);
    try {
      await saveBusinessSettings(db, business.id, { ...biz, default_min_stock: m, no_movement_days: d });
      await saveGlobalSettings(db, glob);
      await reload();
      toast('Configuración guardada', 'success');
    } catch (err) {
      reportError(err, 'settings-save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Configuración" backTo="/more" />

      <div className="card">
        <h2>Negocio activo</h2>
        <div className="item-title" style={{ whiteSpace: 'normal' }}>{business.name}</div>
        <div className="item-sub" style={{ whiteSpace: 'normal' }}>{[business.owner, business.phone, business.address].filter(Boolean).join(' · ') || 'Sin datos adicionales'}</div>
        {(business.bank_name || business.bank_account || business.bank_holder) && (
          <div className="item-sub" style={{ whiteSpace: 'normal' }}>
            Transferencia: {[business.bank_name, business.bank_account, business.bank_holder].filter(Boolean).join(' · ')}
          </div>
        )}
        <div className="item-sub">Moneda: {business.currency}</div>
        <Button className="mt" variant="secondary" icon={<Edit3 size={18} />} onClick={() => navigate(`/businesses/${business.id}/edit`)}>Editar datos, banco y logotipo</Button>
      </div>

      <div className="card">
        <h2>Comprobantes</h2>
        <TextField label="Mensaje de agradecimiento" value={biz.ticket_message} onChange={(v) => setBiz({ ...biz, ticket_message: v })} maxLength={120} />
        <SwitchRow label="Mostrar logotipo" checked={biz.ticket_show_logo} onChange={(v) => setBiz({ ...biz, ticket_show_logo: v })} />
        <SwitchRow label="Mostrar teléfono" checked={biz.ticket_show_phone} onChange={(v) => setBiz({ ...biz, ticket_show_phone: v })} />
        <SwitchRow label="Mostrar dirección" checked={biz.ticket_show_address} onChange={(v) => setBiz({ ...biz, ticket_show_address: v })} />
        <div className="muted small">El comprobante es un documento informativo y no tiene validez fiscal.</div>
      </div>

      <div className="card">
        <h2>Inventario</h2>
        <NumberField label="Stock mínimo predeterminado" value={minStock} onChange={setMinStock} hint="Se usa al registrar productos nuevos." />
        <NumberField label="Días para considerar un producto sin movimiento" value={days} onChange={setDays} />
        <SwitchRow label="Permitir existencias negativas" description="Por defecto no se permite vender más de lo que hay en inventario." checked={biz.allow_negative_stock} onChange={(v) => setBiz({ ...biz, allow_negative_stock: v })} />
      </div>

      <div className="card">
        <h2>Formato de fecha y hora</h2>
        <SelectField label="Formato de fecha" value={glob.date_format} onChange={(v) => setGlob({ ...glob, date_format: v as DateFormat })} options={[{ value: 'DD/MM/YYYY', label: 'DD/MM/AAAA (recomendado)' }, { value: 'MM/DD/YYYY', label: 'MM/DD/AAAA' }, { value: 'YYYY-MM-DD', label: 'AAAA-MM-DD' }]} />
        <SelectField label="Formato de hora" value={glob.time_format} onChange={(v) => setGlob({ ...glob, time_format: v as TimeFormat })} options={[{ value: '12h', label: '12 horas (a. m. / p. m.)' }, { value: '24h', label: '24 horas' }]} />
        <div className="muted small">Se usa la zona horaria de tu dispositivo.</div>
      </div>

      <Button block loading={saving} onClick={save}>Guardar configuración</Button>

      <div className="card mt">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Info size={22} color="var(--blue)" />
          <div className="grow small muted">Las opciones de respaldo y restauración están en <strong>Más › Respaldo y restauración</strong>.</div>
        </div>
        <Button className="mt" variant="outline" onClick={() => navigate('/backup')}>Ir a respaldos</Button>
      </div>
    </>
  );
}
