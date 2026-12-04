import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Camera,
  Check,
  CloudOff,
  Image as ImageIcon,
  Package,
  ScanLine,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { createBusiness, setActiveBusinessId } from '../../services/business/businessService';
import { createDemoBusiness } from '../../services/business/demoService';
import { createProduct } from '../../services/products/productService';
import { deleteMedia, pickPhoto, saveMedia, type PhotoSource } from '../../services/files/mediaService';
import { APP_BRAND, APP_NAME, APP_SLOGAN } from '../../appInfo';
import { parseMoney, parseQuantity } from '../../utils/money';
import { Button } from '../../components/common/Button';
import { Thumb } from '../../components/common/Thumb';
import { MoneyField, NumberField, TextField } from '../../components/forms/Fields';

type Step = 'welcome' | 'benefits' | 'business' | 'product' | 'done';
const ORDER: Step[] = ['welcome', 'benefits', 'business', 'product', 'done'];

export default function Onboarding() {
  const { db, files, active, onboardingDone, reload, finishOnboarding, toast, reportError } = useApp();
  const [step, setStep] = useState<Step>(active ? 'product' : onboardingDone ? 'business' : 'welcome');
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [pName, setPName] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCost, setPCost] = useState('');
  const [pStock, setPStock] = useState('');
  const [pMinStock, setPMinStock] = useState('5');
  const [pImage, setPImage] = useState<string | null>(null);
  const [pErrors, setPErrors] = useState<{ name?: string; price?: string; stock?: string; minStock?: string }>({});

  const tempLogos = useRef<Set<string>>(new Set());
  const tempPhotos = useRef<Set<string>>(new Set());
  const bizSaved = useRef(false);
  const prodSaved = useRef(false);

  useEffect(
    () => () => {
      if (!bizSaved.current) for (const p of tempLogos.current) void deleteMedia(files, p);
      if (!prodSaved.current) for (const p of tempPhotos.current) void deleteMedia(files, p);
    },
    [files],
  );

  const index = ORDER.indexOf(step);

  const chooseLogo = async (source: PhotoSource) => {
    try {
      const bytes = await pickPhoto(source, 512);
      if (!bytes) return;
      const path = await saveMedia(files, 'logos', bytes);
      if (logo && tempLogos.current.has(logo)) await deleteMedia(files, logo);
      tempLogos.current.add(path);
      setLogo(path);
    } catch (err) {
      reportError(err, 'onboarding-logo');
    }
  };

  const chooseProductPhoto = async (source: PhotoSource) => {
    try {
      const bytes = await pickPhoto(source, 900);
      if (!bytes) return;
      const path = await saveMedia(files, 'products', bytes);
      if (pImage && tempPhotos.current.has(pImage)) await deleteMedia(files, pImage);
      tempPhotos.current.add(path);
      setPImage(path);
    } catch (err) {
      reportError(err, 'onboarding-product-photo');
    }
  };

  const createFirstBusiness = async () => {
    if (!name.trim()) return setNameError('Escribe el nombre de tu negocio.');
    setBusy(true);
    try {
      const b = await createBusiness(db, { name, owner, phone, address, logo_path: logo });
      bizSaved.current = true;
      await setActiveBusinessId(db, b.id);
      await reload();
      setStep('product');
    } catch (err) {
      reportError(err, 'onboarding-business');
    } finally {
      setBusy(false);
    }
  };

  const startDemo = async () => {
    setBusy(true);
    try {
      const demo = await createDemoBusiness(db);
      await setActiveBusinessId(db, demo.id);
      await finishOnboarding();
      await reload();
      toast('Explorando con datos DEMO. Puedes eliminarlos en Más › Mis negocios.', 'success');
    } catch (err) {
      reportError(err, 'onboarding-demo');
      setBusy(false);
    }
  };

  const saveProduct = async () => {
    const errors: typeof pErrors = {};
    if (!pName.trim()) errors.name = 'Escribe el nombre del producto.';
    const price = parseMoney(pPrice);
    if (price === null) errors.price = 'Captura un precio de venta válido.';
    const stock = pStock.trim() ? parseQuantity(pStock) : 0;
    if (stock === null || !Number.isInteger(stock) || stock < 0) errors.stock = 'Captura una cantidad entera.';
    const minStock = pMinStock.trim() ? parseQuantity(pMinStock) : 5;
    if (minStock === null || !Number.isInteger(minStock) || minStock < 0) errors.minStock = 'Captura un mínimo entero.';
    setPErrors(errors);
    if (Object.keys(errors).length > 0 || !active) return;
    setBusy(true);
    try {
      await createProduct(db, active.id, {
        name: pName,
        cost_price: parseMoney(pCost) ?? 0,
        sale_price: price ?? 0,
        stock: stock ?? 0,
        min_stock: minStock ?? 5,
        unit: 'piece',
        image_path: pImage,
      });
      prodSaved.current = true;
      setStep('done');
    } catch (err) {
      reportError(err, 'onboarding-product');
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    await finishOnboarding();
    await reload();
  };

  return (
    <div className="onboard">
      {step !== 'welcome' && (
        <div className="dots">
          {ORDER.slice(1).map((s, i) => (
            <span key={s} className={i + 1 <= index ? 'on' : ''} />
          ))}
        </div>
      )}

      {step === 'welcome' && (
        <>
          <div className="hero">
            <div className="logo">360</div>
            <h1>{APP_NAME}</h1>
            <div className="slogan">{APP_SLOGAN}</div>
          </div>
          <p style={{ textAlign: 'center', color: 'var(--muted)', marginBottom: 20 }}>
            Controla inventario, ventas y reportes de tu negocio desde el teléfono. Gratis, sin registro y sin internet.
          </p>
          <div style={{ flex: 1 }} />
          <Button block icon={<ArrowRight size={20} />} onClick={() => setStep('benefits')}>Comenzar</Button>
          <p className="muted small" style={{ textAlign: 'center', marginTop: 12 }}>Desarrollado por {APP_BRAND}</p>
        </>
      )}

      {step === 'benefits' && (
        <>
          <h1 style={{ fontSize: 24, marginBottom: 18 }}>Todo lo que necesitas</h1>
          <Benefit icon={<Store size={24} />} tone="blue" title="Varios negocios, un solo teléfono" text="Administra cada negocio por separado, sin mezclar productos ni ventas." />
          <Benefit icon={<ShoppingCart size={24} />} tone="green" title="Punto de venta rápido" text="Escanea o busca productos, cobra y comparte el comprobante por WhatsApp." />
          <Benefit icon={<Boxes size={24} />} tone="orange" title="Inventario real" text="Cada entrada, salida y venta queda registrada. Alertas de stock bajo." />
          <Benefit icon={<BarChart3 size={24} />} tone="blue" title="Reportes y respaldos" text="Consulta tus ventas y ganancias, exporta a PDF o Excel y respalda tu información." />
          <Benefit icon={<WifiOff size={24} />} tone="gray" title="Funciona sin internet" text="Tu información se guarda en tu teléfono. Sin suscripciones ni cuentas." />
          <div style={{ flex: 1 }} />
          <Button block icon={<ArrowRight size={20} />} onClick={() => setStep('business')}>Crear mi negocio</Button>
        </>
      )}

      {step === 'business' && (
        <>
          <h1 style={{ fontSize: 24, marginBottom: 4 }}>Tu negocio</h1>
          <p className="muted" style={{ marginBottom: 14 }}>Solo el nombre es obligatorio. Podrás editar el resto cuando quieras.</p>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>Logotipo del negocio (opcional)</div>
            <div className="row">
              <Thumb path={logo} large fallback={<Store size={32} />} />
              <div className="stack grow">
                <Button small variant="secondary" icon={<ImageIcon size={18} />} onClick={() => chooseLogo('gallery')}>Elegir logotipo</Button>
                <Button small variant="outline" icon={<Camera size={18} />} onClick={() => chooseLogo('camera')}>Tomar foto</Button>
                {logo && <Button small variant="danger-soft" icon={<Trash2 size={18} />} onClick={() => setLogo(null)}>Quitar logotipo</Button>}
              </div>
            </div>
          </div>
          <TextField label="Nombre del negocio *" value={name} onChange={(v) => { setName(v); setNameError(null); }} error={nameError} placeholder="Ej. Mi Papelería" maxLength={80} />
          <TextField label="Propietario" value={owner} onChange={setOwner} maxLength={80} />
          <TextField label="Teléfono" value={phone} onChange={setPhone} inputMode="tel" maxLength={25} />
          <TextField label="Dirección" value={address} onChange={setAddress} maxLength={200} />
          <div style={{ flex: 1 }} />
          <Button block loading={busy} icon={<ArrowRight size={20} />} onClick={createFirstBusiness}>Continuar</Button>
          <div className="mt" style={{ textAlign: 'center' }}>
            <div className="muted small" style={{ marginBottom: 6 }}>¿Solo quieres conocer la app?</div>
            <Button variant="secondary" block icon={<Sparkles size={20} />} loading={busy} onClick={startDemo}>Explorar con un negocio DEMO</Button>
            <div className="muted small" style={{ marginTop: 6 }}>Los datos DEMO están claramente marcados y se pueden eliminar sin afectar tus negocios reales.</div>
          </div>
        </>
      )}

      {step === 'product' && (
        <>
          <h1 style={{ fontSize: 24, marginBottom: 4 }}>Tu primer producto</h1>
          <p className="muted" style={{ marginBottom: 14 }}>Este paso es opcional. Puedes registrar más productos después con códigos de barras o QR.</p>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>Foto del producto (opcional)</div>
            <div className="row">
              <Thumb path={pImage} large fallback={<Package size={32} />} />
              <div className="stack grow">
                <Button small variant="secondary" icon={<ImageIcon size={18} />} onClick={() => chooseProductPhoto('gallery')}>Elegir foto</Button>
                <Button small variant="outline" icon={<Camera size={18} />} onClick={() => chooseProductPhoto('camera')}>Tomar foto</Button>
                {pImage && <Button small variant="danger-soft" icon={<Trash2 size={18} />} onClick={() => setPImage(null)}>Quitar foto</Button>}
              </div>
            </div>
          </div>
          <TextField label="Nombre del producto *" value={pName} onChange={setPName} error={pErrors.name} placeholder="Ej. Papas naturales" maxLength={120} />
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow"><MoneyField label="Precio de venta *" value={pPrice} onChange={setPPrice} error={pErrors.price} /></div>
            <div className="grow"><MoneyField label="Precio de compra" value={pCost} onChange={setPCost} /></div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow"><NumberField label="Stock inicial (existencia)" value={pStock} onChange={setPStock} error={pErrors.stock} placeholder="Ej. 10" /></div>
            <div className="grow"><NumberField label="Stock mínimo (alerta)" value={pMinStock} onChange={setPMinStock} error={pErrors.minStock} placeholder="5" /></div>
          </div>
          <div style={{ flex: 1 }} />
          <Button block loading={busy} icon={<Check size={20} />} onClick={saveProduct}>Guardar producto</Button>
          <Button block variant="ghost" className="mt" onClick={() => setStep('done')}>Omitir por ahora</Button>
        </>
      )}

      {step === 'done' && (
        <>
          <div className="hero" style={{ background: 'linear-gradient(145deg,#129a4b,#22c55e)' }}>
            <div className="logo" style={{ color: 'var(--green)' }}><Check size={44} /></div>
            <h1>¡Todo listo!</h1>
            <div className="slogan">Tu negocio ya está configurado.</div>
          </div>
          <Benefit icon={<ScanLine size={24} />} tone="blue" title="Registra tus productos" text="Con foto, código de barras o QR propio." />
          <Benefit icon={<ShoppingCart size={24} />} tone="green" title="Haz tu primera venta" text="En el inicio verás una guía paso a paso." />
          <Benefit icon={<CloudOff size={24} />} tone="orange" title="Respalda tu información" text="Desde Más › Respaldo, para no perder tus datos." />
          <div style={{ flex: 1 }} />
          <Button block icon={<ArrowRight size={20} />} onClick={finish}>Ir al inicio</Button>
        </>
      )}
    </div>
  );
}

function Benefit({ icon, tone, title, text }: { icon: React.ReactNode; tone: string; title: string; text: string }) {
  return (
    <div className="benefit">
      <div className={`ico tone-${tone}`}>{icon}</div>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </div>
  );
}
