import { Capacitor } from '@capacitor/core';
import { APP_VERSION } from '../../appInfo';
import { uuid } from '../../utils/ids';

export const TELEMETRY_URL = 'https://solucion360.viccom.com.mx/api/app-ping';
const ID_KEY = 'i360.telemetry.id';
const LAST_KEY = 'i360.telemetry.last';
const VER_KEY = 'i360.telemetry.ver';
const EVERY_MS = 24 * 60 * 60 * 1000;

export function getInstallId(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): string {
  let id = storage.getItem(ID_KEY);
  if (!id) {
    id = uuid();
    storage.setItem(ID_KEY, id);
  }
  return id;
}

/**
 * Envía un pulso anónimo (app, id aleatorio del dispositivo y versión) como máximo 1 vez al día
 * o al actualizar de versión. Nunca envía datos del negocio ni interrumpe el uso si no hay internet.
 */
export async function sendUsagePing(opts: {
  force?: boolean;
  fetchFn?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: number;
} = {}): Promise<boolean> {
  if (!opts.force && !Capacitor.isNativePlatform()) return false;
  const storage = opts.storage ?? localStorage;
  const now = opts.now ?? Date.now();
  const last = Number(storage.getItem(LAST_KEY) ?? 0);
  const lastVer = storage.getItem(VER_KEY);
  if (lastVer === APP_VERSION && now - last < EVERY_MS) return false;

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
    if (!res.ok) return false;
    storage.setItem(LAST_KEY, String(now));
    storage.setItem(VER_KEY, APP_VERSION);
    return true;
  } catch {
    return false; // sin internet: se ignora en silencio
  }
}
