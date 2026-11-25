import { Capacitor } from '@capacitor/core';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { createDatabase, type Database, type RawDriver } from './types';
import { runMigrations } from './migrations';

let instance: Promise<Database> | null = null;

async function openRaw(): Promise<RawDriver> {
  if (Capacitor.isNativePlatform()) {
    const { openCapacitorDriver } = await import('./capacitorDriver');
    return openCapacitorDriver();
  }
  if (import.meta.env.DEV) {
    const { openDevDriver } = await import('./devDriver');
    return openDevDriver();
  }
  throw new AppError('UNEXPECTED', 'INVENTARIO 360 funciona como aplicación Android. Instálala en tu teléfono.');
}

/** Abre la base de datos una sola vez y aplica las migraciones pendientes. */
export function getDatabase(): Promise<Database> {
  if (!instance) {
    instance = (async () => {
      try {
        const db = createDatabase(await openRaw());
        await runMigrations(db);
        return db;
      } catch (err) {
        instance = null;
        logger.error('database', 'No se pudo abrir la base de datos', err);
        throw err;
      }
    })();
  }
  return instance;
}
