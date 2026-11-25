import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Database } from '../services/database/types';
import type { FileStore } from '../services/files/types';
import type { Business, BusinessOverview } from '../types';
import { getDatabase } from '../services/database';
import { capacitorFileStore } from '../services/files/capacitorFileStore';
import {
  getActiveBusinessId,
  getBusiness,
  listBusinesses,
  setActiveBusinessId,
} from '../services/business/businessService';
import {
  DEFAULT_BUSINESS_SETTINGS,
  DEFAULT_GLOBAL_SETTINGS,
  GLOBAL_KEYS,
  getBusinessSettings,
  getGlobalSetting,
  getGlobalSettings,
  setGlobalSetting,
  type BusinessSettings,
  type GlobalSettings,
} from '../services/settings/settingsService';
import { setFormatPrefs } from '../utils/dates';
import { logger } from '../utils/logger';
import { userMessage } from '../utils/errors';

type ToastKind = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

export interface AppContextValue {
  db: Database;
  files: FileStore;
  businesses: BusinessOverview[];
  active: Business | null;
  settings: BusinessSettings;
  globalSettings: GlobalSettings;
  onboardingDone: boolean;
  /** Se incrementa tras cada cambio de datos para que las pantallas vuelvan a consultar. */
  version: number;
  bump: () => void;
  reload: () => Promise<void>;
  switchBusiness: (id: string) => Promise<void>;
  finishOnboarding: () => Promise<void>;
  toast: (message: string, kind?: ToastKind) => void;
  reportError: (err: unknown, scope: string, fallback?: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp debe usarse dentro de AppProvider');
  return ctx;
}

/** Negocio activo; las pantallas del módulo solo se muestran cuando existe. */
export function useBusiness(): Business {
  const { active } = useApp();
  if (!active) throw new Error('No hay negocio activo');
  return active;
}

interface BootState {
  status: 'loading' | 'ready' | 'error';
  message?: string;
}

export function AppProvider({ children, fallback }: { children: ReactNode; fallback: (state: BootState, retry: () => void) => ReactNode }) {
  const [boot, setBoot] = useState<BootState>({ status: 'loading' });
  const [db, setDb] = useState<Database | null>(null);
  const [businesses, setBusinesses] = useState<BusinessOverview[]>([]);
  const [active, setActive] = useState<Business | null>(null);
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS);
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [onboardingDone, setOnboardingDone] = useState(false);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const reportError = useCallback(
    (err: unknown, scope: string, fallbackMessage?: string) => {
      logger.error(scope, 'Operación fallida', err);
      toast(userMessage(err, fallbackMessage), 'error');
    },
    [toast],
  );

  const load = useCallback(async (database: Database) => {
    const list = await listBusinesses(database);
    let activeId = await getActiveBusinessId(database);
    if (!activeId) {
      const first = list.find((b) => b.status === 'active');
      if (first) {
        await setActiveBusinessId(database, first.id);
        activeId = first.id;
      }
    }
    setBusinesses(list);
    if (activeId) {
      setActive(await getBusiness(database, activeId));
      setSettings(await getBusinessSettings(database, activeId));
    } else {
      setActive(null);
      setSettings(DEFAULT_BUSINESS_SETTINGS);
    }
    const global = await getGlobalSettings(database);
    setFormatPrefs({ dateFormat: global.date_format, timeFormat: global.time_format });
    setGlobalSettings(global);
    setOnboardingDone((await getGlobalSetting(database, GLOBAL_KEYS.onboardingDone)) === '1');
  }, []);

  const start = useCallback(async () => {
    setBoot({ status: 'loading' });
    try {
      const database = await getDatabase();
      await load(database);
      setDb(database);
      setBoot({ status: 'ready' });
    } catch (err) {
      setBoot({ status: 'error', message: userMessage(err, 'No se pudo abrir la base de datos de la aplicación.') });
    }
  }, [load]);

  useEffect(() => {
    void start();
  }, [start]);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const reload = useCallback(async () => {
    if (!db) return;
    await load(db);
    setVersion((v) => v + 1);
  }, [db, load]);

  const switchBusiness = useCallback(
    async (id: string) => {
      if (!db) return;
      await setActiveBusinessId(db, id);
      await load(db);
      setVersion((v) => v + 1);
    },
    [db, load],
  );

  const finishOnboarding = useCallback(async () => {
    if (!db) return;
    await setGlobalSetting(db, GLOBAL_KEYS.onboardingDone, '1');
    setOnboardingDone(true);
  }, [db]);

  const value = useMemo<AppContextValue | null>(
    () =>
      db
        ? {
            db,
            files: capacitorFileStore,
            businesses,
            active,
            settings,
            globalSettings,
            onboardingDone,
            version,
            bump,
            reload,
            switchBusiness,
            finishOnboarding,
            toast,
            reportError,
          }
        : null,
    [db, businesses, active, settings, globalSettings, onboardingDone, version, bump, reload, switchBusiness, finishOnboarding, toast, reportError],
  );

  if (boot.status !== 'ready' || !value) return <>{fallback(boot, start)}</>;

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
