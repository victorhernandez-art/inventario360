import { Capacitor } from '@capacitor/core';
import { APP_VERSION } from '../../appInfo';
import { uuid } from '../../utils/ids';

export const TELEMETRY_URL = 'https://solucion360.viccom.com.mx/api/app-ping';
const ID_KEY = 'i360.telemetry.id';
const LAST_KEY = 'i360.telemetry.last';
const VER_KEY = 'i360.telemetry.ver';
const BLOCK_KEY = 'i360.telemetry.blocked';
const BLOCK_MSG_KEY = 'i360.telemetry.blockMsg';
const EVERY_MS = 10 * 60 * 1000; // Revisa cada 10 minutos al abrir o reanudar (para reflejar bloqueos/desbloqueos rápido)

export interface BlockState {
  blocked: boolean;
  message: string;
}

const DEFAULT_MSG = 'El acceso a esta aplicación ha sido suspendido. Contacta a Solución Digital 360 por WhatsApp para reactivarla.';

export function getInstallId(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): string {
  let id = storage.getItem(ID_KEY);
  if (!id) {
    id = uuid();
    storage.setItem(ID_KEY, id);
  }
  return id;
}

export function getStoredBlockState(storage: Pick<Storage, 'getItem'> = localStorage): BlockState {
  return {
    blocked: storage.getItem(BLOCK_KEY) === '1',
    message: storage.getItem(BLOCK_MSG_KEY) || DEFAULT_MSG,
  };
}

/**
 * Envía un pulso anónimo (app, id aleatorio del dispositivo, modelo y versión) y recibe
 * si el dispositivo fue bloqueado o reactivado desde el panel de Solución Digital 360.
 */
export async function sendUsagePing(opts: {
  force?: boolean;
  fetchFn?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: number;
} = {}): Promise<BlockState | null> {
  if (!opts.force && !Capacitor.isNativePlatform()) return null;
  const storage = opts.storage ?? localStorage;
  const now = opts.now ?? Date.now();
  const last = Number(storage.getItem(LAST_KEY) ?? 0);
  const lastVer = storage.getItem(VER_KEY);
  const currentlyBlocked = storage.getItem(BLOCK_KEY) === '1';

  // Si está bloqueado o cambió de versión o pasaron 10 min, consulta al servidor
  if (!opts.force && !currentlyBlocked && lastVer === APP_VERSION && now - last < EVERY_MS) {
    return null;
  }

  const fetchFn = opts.fetchFn ?? fetch;
  try {
    const res = await fetchFn(TELEMETRY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app: 'inventario360',
        install_id: getInstallId(storage),
        version: APP_VERSION,
        platform: Capacitor.getPlatform(),
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { blocked?: boolean; block_message?: string | null } | null;
    const blocked = !!data?.blocked;
    const message = data?.block_message || DEFAULT_MSG;
    storage.setItem(LAST_KEY, String(now));
    storage.setItem(VER_KEY, APP_VERSION);
    storage.setItem(BLOCK_KEY, blocked ? '1' : '0');
    storage.setItem(BLOCK_MSG_KEY, message);
    return { blocked, message };
  } catch {
    return null; // sin internet: conserva estado actual sin bloquear ni mostrar error
  }
}
