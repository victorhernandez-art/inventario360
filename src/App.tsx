import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Lock, MessageSquare, RefreshCw } from 'lucide-react';
import { AppProvider, useApp } from './contexts/AppContext';
import { CartProvider } from './contexts/CartContext';
import { runTopBackHandler } from './hooks/useBackHandler';
import { BottomNav, TopBar } from './components/common/Layout';
import { Button } from './components/common/Button';
import { LaunchSplash } from './components/common/LaunchSplash';
import { UpdateBanner } from './components/common/UpdateBanner';
import { cleanTempExports } from './services/files/shareService';
import { getInstallId, getStoredBlockState, sendUsagePing, type BlockState } from './services/telemetry/pingService';
const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const Products = lazy(() => import('./pages/Products/Products'));
const ProductForm = lazy(() => import('./pages/Products/ProductForm'));
const ProductDetail = lazy(() => import('./pages/Products/ProductDetail'));
const Categories = lazy(() => import('./pages/Categories/Categories'));
const Inventory = lazy(() => import('./pages/Inventory/Inventory'));
const ScannerPage = lazy(() => import('./pages/Scanner/ScannerPage'));
const Sales = lazy(() => import('./pages/Sales/Sales'));
const Pos = lazy(() => import('./pages/Sales/Pos'));
const SaleDetail = lazy(() => import('./pages/Sales/SaleDetail'));
const Customers = lazy(() => import('./pages/Customers/Customers'));
const CustomerDetail = lazy(() => import('./pages/Customers/CustomerDetail'));
const Reports = lazy(() => import('./pages/Reports/Reports'));
const Businesses = lazy(() => import('./pages/Businesses/Businesses'));
const BusinessForm = lazy(() => import('./pages/Businesses/BusinessForm'));
const Settings = lazy(() => import('./pages/Settings/Settings'));
const Backup = lazy(() => import('./pages/Settings/Backup'));
const More = lazy(() => import('./pages/More/More'));
const About = lazy(() => import('./pages/More/More').then((m) => ({ default: m.About })));
import Onboarding from './pages/Onboarding/Onboarding';

const NO_NAV_ROUTES = ['/sales/new', '/products/new', '/products/:id/edit', '/businesses/new', '/businesses/:id/edit', '/scan'];

function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const content = useRef<HTMLElement>(null);
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;

  const hideNav = NO_NAV_ROUTES.some((p) => matchPath(p, location.pathname));

  useEffect(() => {
    content.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('backButton', () => {
      if (runTopBackHandler()) return;
      if (pathRef.current === '/') void CapApp.exitApp();
      else navigate(-1);
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, [navigate]);

  return (
    <div className="app-shell">
      <TopBar />
      <UpdateBanner />
      <main className={`content ${hideNav ? 'no-nav' : ''}`} ref={content}>
        <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/new" element={<ProductForm />} />
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/products/:id/edit" element={<ProductForm />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/scan" element={<ScannerPage />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/sales/new" element={<Pos />} />
          <Route path="/sales/:id" element={<SaleDetail />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/more" element={<More />} />
          <Route path="/businesses" element={<Businesses />} />
          <Route path="/businesses/new" element={<BusinessForm />} />
          <Route path="/businesses/:id/edit" element={<BusinessForm />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/backup" element={<Backup />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
      {!hideNav && <BottomNav />}
    </div>
  );
}

function BlockedScreen({ message, onRetry, checking }: { message: string; onRetry: () => void; checking: boolean }) {
  const shortId = getInstallId().slice(0, 8);
  const waText = encodeURIComponent(`Hola, mi app INVENTARIO 360 (ID ${shortId}) aparece suspendida y quisiera reactivarla.`);
  return (
    <div className="splash" style={{ padding: 24 }}>
      <div className="card" style={{ maxWidth: 360, width: '100%', textAlign: 'center', color: 'var(--text)' }}>
        <div style={{ width: 64, height: 64, borderRadius: 20, background: '#fee2e2', color: '#dc2626', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}>
          <Lock size={30} />
        </div>
        <h2 style={{ margin: '0 0 8px' }}>Acceso suspendido</h2>
        <p className="muted" style={{ marginBottom: 14, lineHeight: 1.45 }}>{message}</p>
        <div className="small muted" style={{ fontFamily: 'monospace', marginBottom: 16 }}>ID de dispositivo: {shortId}</div>
        <div className="stack">
          <a
            href={`https://wa.me/529611209361?text=${waText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn green block"
            style={{ textDecoration: 'none' }}
          >
            <MessageSquare size={18} /> Contactar por WhatsApp
          </a>
          <Button block variant="secondary" icon={<RefreshCw size={18} />} loading={checking} onClick={onRetry}>
            Verificar estado
          </Button>
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>Tus datos locales siguen guardados de forma segura en tu teléfono.</p>
      </div>
    </div>
  );
}

function Gate() {
  const { active, onboardingDone } = useApp();
  const [blockState, setBlockState] = useState<BlockState>(() => getStoredBlockState());
  const [checking, setChecking] = useState(false);

  const checkPing = async (force = false) => {
    setChecking(true);
    try {
      const res = await sendUsagePing({ force });
      if (res) setBlockState(res);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void cleanTempExports();
    void checkPing(false);
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void checkPing(false);
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  if (blockState.blocked) {
    return <BlockedScreen message={blockState.message} checking={checking} onRetry={() => void checkPing(true)} />;
  }

  return (
    <>
      {!onboardingDone || !active ? <Onboarding /> : <Shell />}
      <LaunchSplash status="ready" />
    </>
  );
}

function Boot({ status, message, retry }: { status: 'loading' | 'ready' | 'error'; message?: string; retry: () => void }) {
  return <LaunchSplash status={status} message={message} retry={retry} />;
}

export default function App() {
  return (
    <HashRouter>
      <AppProvider fallback={(state, retry) => <Boot status={state.status} message={state.message} retry={retry} />}>
        <CartProvider>
          <Gate />
        </CartProvider>
      </AppProvider>
    </HashRouter>
  );
}
