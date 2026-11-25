import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Camera, Image as ImageIcon, Package, Plus, ScanLine, Trash2, X } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { createProduct, getProduct, getProductCodes, updateProduct } from '../../services/products/productService';
import { createCategory, listCategories } from '../../services/categories/categoryService';
import { deleteMedia, pickPhoto, saveMedia, type PhotoSource } from '../../services/files/mediaService';
import { forgetDisplayUrl } from '../../services/files/capacitorFileStore';
import type { CodeType, UnitType } from '../../types';
import { centsToInput, parseMoney, parseQuantity, UNIT_LABELS, unitAllowsDecimals } from '../../utils/money';
import { normalizeCode } from '../../utils/codes';
import { Button } from '../../components/common/Button';
import { Spinner } from '../../components/common/Feedback';
import { PageHeader } from '../../components/common/Layout';
import { Thumb } from '../../components/common/Thumb';
import { MoneyField, NumberField, SelectField, TextAreaField, TextField } from '../../components/forms/Fields';
import { Modal } from '../../components/modals/Modal';
import { ScannerOverlay } from '../../components/modals/ScannerOverlay';

const UNIT_OPTIONS = (Object.keys(UNIT_LABELS) as UnitType[]).map((u) => ({ value: u, label: UNIT_LABELS[u] }));

interface Errors {
  name?: string;
  cost?: string;
  price?: string;
  stock?: string;
  min?: string;
}

export default function ProductForm() {
  const { id } = useParams();
  const editing = !!id;
  const { db, files, settings, toast, reportError, bump } = useApp();
  const business = useBusiness();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [barcode, setBarcode] = useState(params.get('code') ?? '');
  const [barcodeType, setBarcodeType] = useState<CodeType | undefined>((params.get('type') as CodeType | null) ?? undefined);
  const [internalCode, setInternalCode] = useState('');
  const [extraCodes, setExtraCodes] = useState<string[]>([]);
  const [newExtra, setNewExtra] = useState('');
  const [unit, setUnit] = useState<UnitType>('piece');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [minStock, setMinStock] = useState(String(settings.default_min_stock));
  const [photo, setPhoto] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [catModal, setCatModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [loaded, setLoaded] = useState(!editing);

  const originalPhoto = useRef<string | null>(null);
  const sessionPhotos = useRef<Set<string>>(new Set());
  const saved = useRef(false);
  const saveLock = useRef(false);

  const cats = useData(() => listCategories(db, business.id), [business.id]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const p = await getProduct(db, business.id, id);
        const codes = await getProductCodes(db, business.id, id);
        setName(p.name);
        setDescription(p.description ?? '');
        setCategoryId(p.category_id ?? '');
        setBarcode(p.barcode ?? '');
        setInternalCode(p.internal_code ?? '');
        setExtraCodes(codes.map((c) => c.code).filter((c) => c !== p.barcode && c !== p.internal_code));
        setUnit(p.unit);
        setCost(centsToInput(p.cost_price));
        setPrice(centsToInput(p.sale_price));
        setMinStock(String(p.min_stock));
        setPhoto(p.image_path);
        originalPhoto.current = p.image_path;
        setLoaded(true);
      } catch (err) {
        reportError(err, 'product-load');
        navigate('/products', { replace: true });
      }
    })();
  }, [id, db, business.id, navigate, reportError]);

  // Si se abandona el formulario sin guardar, se eliminan las fotografías nuevas.
  useEffect(
    () => () => {
      if (saved.current) return;
      for (const path of sessionPhotos.current) void deleteMedia(files, path);
    },
    [files],
  );

  const choosePhoto = async (source: PhotoSource) => {
    try {
      const bytes = await pickPhoto(source);
      if (!bytes) return;
      const path = await saveMedia(files, 'products', bytes);
      if (photo && sessionPhotos.current.has(photo)) {
        await deleteMedia(files, photo);
        sessionPhotos.current.delete(photo);
      }
      sessionPhotos.current.add(path);
      setPhoto(path);
    } catch (err) {
      reportError(err, 'product-photo');
    }
  };

  const removePhoto = async () => {
    if (photo && sessionPhotos.current.has(photo)) {
      await deleteMedia(files, photo);
      sessionPhotos.current.delete(photo);
    }
    setPhoto(null);
  };

  const addExtra = () => {
    const code = normalizeCode(newExtra);
    if (!code) return;
    if (extraCodes.includes(code) || code === normalizeCode(barcode) || code === normalizeCode(internalCode)) {
      toast('Ese código ya está en la lista.', 'error');
      return;
    }
    setExtraCodes([...extraCodes, code]);
    setNewExtra('');
  };

  const onCategorySave = async () => {
    try {
      const created = await createCategory(db, business.id, { name: catName });
      cats.reload();
      setCategoryId(created.id);
      setCatModal(false);
      setCatName('');
      bump();
    } catch (err) {
      reportError(err, 'category-create');
    }
  };

  const validate = () => {
    const e: Errors = {};
    if (!name.trim()) e.name = 'Escribe el nombre del producto.';
    if (parseMoney(cost) === null) e.cost = 'Captura un precio de compra válido (puede ser 0).';
    const priceCents = parseMoney(price);
    if (priceCents === null) e.price = 'Captura un precio de venta válido.';
    if (!editing && stock.trim()) {
      const q = parseQuantity(stock);
      if (q === null) e.stock = 'La existencia inicial no es válida.';
      else if (!unitAllowsDecimals(unit) && !Number.isInteger(q)) e.stock = 'Esta unidad solo admite cantidades enteras.';
    }
    const m = parseQuantity(minStock || '0');
    if (m === null) e.min = 'El stock mínimo no es válido.';
    else if (!unitAllowsDecimals(unit) && !Number.isInteger(m)) e.min = 'Esta unidad solo admite cantidades enteras.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    if (saveLock.current || !validate()) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const base = {
        name,
        description,
        category_id: categoryId || null,
        barcode,
        barcode_type: barcodeType,
        internal_code: internalCode,
        extra_codes: extraCodes,
        cost_price: parseMoney(cost) ?? 0,
        sale_price: parseMoney(price) ?? 0,
        min_stock: parseQuantity(minStock || '0') ?? 0,
        unit,
        image_path: photo,
      };
      const product = editing
        ? await updateProduct(db, business.id, id!, base)
        : await createProduct(db, business.id, { ...base, stock: stock.trim() ? parseQuantity(stock) ?? 0 : 0 });
      saved.current = true;
      if (originalPhoto.current && originalPhoto.current !== photo) {
        await deleteMedia(files, originalPhoto.current);
        forgetDisplayUrl(originalPhoto.current);
      }
      bump();
      toast(editing ? 'Producto actualizado' : 'Producto registrado', 'success');
      navigate(`/products/${product.id}`, { replace: true });
    } catch (err) {
      reportError(err, 'product-save');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  if (!loaded) return <Spinner />;

  return (
    <>
      <PageHeader title={editing ? 'Editar producto' : 'Nuevo producto'} />

      <div className="card">
        <div className="row">
          <Thumb path={photo} large fallback={<Package size={34} />} />
          <div className="stack grow">
            <Button small variant="secondary" icon={<Camera size={18} />} onClick={() => choosePhoto('camera')}>Tomar foto</Button>
            <Button small variant="outline" icon={<ImageIcon size={18} />} onClick={() => choosePhoto('gallery')}>Elegir de galería</Button>
            {photo && <Button small variant="danger-soft" icon={<Trash2 size={18} />} onClick={removePhoto}>Quitar foto</Button>}
          </div>
        </div>
      </div>

      <div className="card">
        <TextField label="Nombre *" value={name} onChange={setName} error={errors.name} maxLength={120} autoComplete="off" />
        <div className="field">
          <label>Categoría</label>
          <div className="row">
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Sin categoría</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <Button variant="secondary" aria-label="Nueva categoría" onClick={() => setCatModal(true)} icon={<Plus size={20} />} />
          </div>
        </div>
        <TextAreaField label="Descripción" value={description} onChange={setDescription} maxLength={500} rows={2} />
      </div>

      <div className="card">
        <h2>Precios y existencias</h2>
        <SelectField label="Unidad de medida" value={unit} onChange={(v) => setUnit(v as UnitType)} options={UNIT_OPTIONS} />
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow"><MoneyField label="Precio de compra" value={cost} onChange={setCost} error={errors.cost} /></div>
          <div className="grow"><MoneyField label="Precio de venta *" value={price} onChange={setPrice} error={errors.price} /></div>
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          {!editing && (
            <div className="grow">
              <NumberField label="Existencia inicial" value={stock} onChange={setStock} error={errors.stock} placeholder="0" />
            </div>
          )}
          <div className="grow">
            <NumberField label="Stock mínimo" value={minStock} onChange={setMinStock} error={errors.min} hint="Se te avisará al llegar a este nivel." />
          </div>
        </div>
        {editing && <div className="muted small">La existencia solo se cambia con movimientos de inventario desde el detalle del producto.</div>}
      </div>

      <div className="card">
        <h2>Códigos</h2>
        <TextField
          label="Código de barras"
          value={barcode}
          onChange={(v) => { setBarcode(v); setBarcodeType(undefined); }}
          hint="Opcional. Puedes registrar productos sin código de barras."
          inputMode="text"
          trailing={<Button variant="secondary" aria-label="Escanear código de barras" onClick={() => setScanning(true)} icon={<ScanLine size={20} />} />}
        />
        <TextField label="Código interno" value={internalCode} onChange={setInternalCode} hint="Tu propia clave, por ejemplo LAP-001." />
        <div className="field">
          <label>Códigos adicionales</label>
          <div className="row wrap">
            {extraCodes.map((c) => (
              <span key={c} className="chip active" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {c}
                <X size={14} onClick={() => setExtraCodes(extraCodes.filter((x) => x !== c))} />
              </span>
            ))}
          </div>
          <div className="row">
            <input className="input" placeholder="Otro código del mismo producto" value={newExtra} onChange={(e) => setNewExtra(e.target.value)} />
            <Button variant="secondary" aria-label="Agregar código" onClick={addExtra} icon={<Plus size={20} />} />
          </div>
        </div>
      </div>

      <Button block loading={saving} onClick={save}>{editing ? 'Guardar cambios' : 'Registrar producto'}</Button>

      {scanning && (
        <ScannerOverlay
          title="Escanear código de barras"
          onClose={() => setScanning(false)}
          onCode={(code, type) => {
            setBarcode(code);
            setBarcodeType(type === 'OTHER' ? undefined : type);
            setScanning(false);
            toast(`Código capturado: ${code}`, 'success');
          }}
        />
      )}

      {catModal && (
        <Modal
          title="Nueva categoría"
          onClose={() => setCatModal(false)}
          footer={
            <>
              <Button variant="outline" onClick={() => setCatModal(false)}>Cancelar</Button>
              <Button onClick={onCategorySave}>Crear</Button>
            </>
          }
        >
          <TextField label="Nombre de la categoría" value={catName} onChange={setCatName} autoFocus maxLength={60} />
        </Modal>
      )}
    </>
  );
}
