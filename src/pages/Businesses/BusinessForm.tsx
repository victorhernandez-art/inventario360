import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Camera, Image as ImageIcon, Store, Trash2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { createBusiness, getBusiness, setActiveBusinessId, updateBusiness } from '../../services/business/businessService';
import { CURRENCIES } from '../../services/business/businessService';
import { deleteMedia, pickPhoto, saveMedia, type PhotoSource } from '../../services/files/mediaService';
import { forgetDisplayUrl } from '../../services/files/capacitorFileStore';
import { Button } from '../../components/common/Button';
import { Spinner } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { Thumb } from '../../components/common/Thumb';
import { SelectField, TextField } from '../../components/forms/Fields';

export default function BusinessForm() {
  const { id } = useParams();
  const editing = !!id;
  const { db, files, reload, toast, reportError } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [currency, setCurrency] = useState('MXN');
  const [logo, setLogo] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [saving, setSaving] = useState(false);
  const originalLogo = useRef<string | null>(null);
  const sessionLogos = useRef<Set<string>>(new Set());
  const saved = useRef(false);

  useEffect(() => {
    if (!id) return;
    getBusiness(db, id)
      .then((b) => {
        setName(b.name);
        setOwner(b.owner ?? '');
        setPhone(b.phone ?? '');
        setAddress(b.address ?? '');
        setCurrency(b.currency);
        setLogo(b.logo_path);
        originalLogo.current = b.logo_path;
        setLoaded(true);
      })
      .catch((err) => {
        reportError(err, 'business-load');
        navigate('/businesses', { replace: true });
      });
  }, [id, db, navigate, reportError]);

  useEffect(
    () => () => {
      if (!saved.current) for (const p of sessionLogos.current) void deleteMedia(files, p);
    },
    [files],
  );

  const choose = async (source: PhotoSource) => {
    try {
      const bytes = await pickPhoto(source, 512);
      if (!bytes) return;
      const path = await saveMedia(files, 'logos', bytes);
      if (logo && sessionLogos.current.has(logo)) await deleteMedia(files, logo);
      sessionLogos.current.add(path);
      setLogo(path);
    } catch (err) {
      reportError(err, 'logo');
    }
  };

  const save = async () => {
    if (!name.trim()) return setNameError('Escribe el nombre del negocio.');
    setSaving(true);
    try {
      if (editing) {
        await updateBusiness(db, id!, { name, owner, phone, address, currency, logo_path: logo });
        if (originalLogo.current && originalLogo.current !== logo) {
          await deleteMedia(files, originalLogo.current);
          forgetDisplayUrl(originalLogo.current);
        }
      } else {
        const b = await createBusiness(db, { name, owner, phone, address, currency, logo_path: logo });
        await setActiveBusinessId(db, b.id);
      }
      saved.current = true;
      await reload();
      toast(editing ? 'Negocio actualizado' : 'Negocio creado y seleccionado', 'success');
      navigate(editing ? '/businesses' : '/', { replace: true });
    } catch (err) {
      reportError(err, 'business-save');
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <Spinner />;

  return (
    <>
      <PageHeader title={editing ? 'Editar negocio' : 'Nuevo negocio'} />
      <div className="card">
        <div className="row">
          <Thumb path={logo} large fallback={<Store size={34} />} />
          <div className="stack grow">
            <Button small variant="secondary" icon={<ImageIcon size={18} />} onClick={() => choose('gallery')}>Elegir logotipo</Button>
            <Button small variant="outline" icon={<Camera size={18} />} onClick={() => choose('camera')}>Tomar foto</Button>
            {logo && <Button small variant="danger-soft" icon={<Trash2 size={18} />} onClick={() => setLogo(null)}>Quitar logotipo</Button>}
          </div>
        </div>
      </div>
      <div className="card">
        <TextField label="Nombre del negocio *" value={name} onChange={(v) => { setName(v); setNameError(null); }} error={nameError} maxLength={80} />
        <TextField label="Propietario" value={owner} onChange={setOwner} maxLength={80} />
        <TextField label="Teléfono" value={phone} onChange={setPhone} inputMode="tel" maxLength={25} />
        <TextField label="Dirección" value={address} onChange={setAddress} maxLength={200} />
        <SelectField label="Moneda" value={currency} onChange={setCurrency} options={CURRENCIES.map((c) => ({ value: c, label: c === 'MXN' ? 'MXN - Peso mexicano' : c }))} />
      </div>
      <Button block loading={saving} onClick={save}>{editing ? 'Guardar cambios' : 'Crear negocio'}</Button>
    </>
  );
}
