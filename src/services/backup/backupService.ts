import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Database, SqlExecutor } from '../database/types';
import type { FileStore } from '../files/types';
import { APP_VERSION } from '../../appInfo';
import { AppError } from '../../utils/errors';
import { fileStamp, nowIso } from '../../utils/dates';
import { sha256Hex } from '../../utils/base64';
import { logger } from '../../utils/logger';
import { LATEST_SCHEMA_VERSION } from '../database/migrations';
import { GLOBAL_KEYS, setGlobalSetting } from '../settings/settingsService';

export const BACKUP_FORMAT = 'INVENTARIO360-BACKUP';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_EXTENSION = '.i360bak';

/** Tablas respaldadas, en orden de dependencia (padres primero). */
export const BACKUP_TABLES = [
  'businesses',
  'categories',
  'products',
  'product_barcodes',
  'product_variants',
  'sales',
  'sale_details',
  'sale_payments',
  'customers',
  'credit_sales',
  'customer_payments',
  'inventory_movements',
  'app_settings',
] as const;

/** Tablas agregadas en una versión posterior del esquema: un respaldo anterior no las trae y se restaura como vacías. */
const TABLE_SINCE_SCHEMA: Record<string, number> = { customers: 2, credit_sales: 2, customer_payments: 2 };

type Row = Record<string, string | number | null>;

export interface BackupManifest {
  format: string;
  formatVersion: number;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  tables: Record<string, number>;
  databaseSha256: string;
  files: Array<{ path: string; size: number; sha256: string }>;
  missingFiles: string[];
}

export interface BackupSummary {
  fileName: string;
  bytes: Uint8Array;
  manifest: BackupManifest;
}

export function backupFileName(date = new Date()): string {
  return `INVENTARIO360-respaldo-${fileStamp(date)}${BACKUP_EXTENSION}`;
}

async function readAllRows(db: SqlExecutor): Promise<Record<string, Row[]>> {
  const data: Record<string, Row[]> = {};
  for (const table of BACKUP_TABLES) {
    data[table] = await db.all<Row>(`SELECT * FROM ${table} ORDER BY rowid`);
  }
  return data;
}

/** Genera el archivo de respaldo (ZIP versionado) con la base de datos y los archivos multimedia. */
export async function createBackup(db: Database, files: FileStore, now = new Date()): Promise<BackupSummary> {
  // Se lee dentro de una transacción para obtener una fotografía consistente de los datos.
  const data = await db.transaction((tx) => readAllRows(tx));
  const dbBytes = strToU8(JSON.stringify({ tables: data }));

  const mediaPaths = new Set<string>();
  for (const b of data.businesses) if (typeof b.logo_path === 'string') mediaPaths.add(b.logo_path);
  for (const p of data.products) if (typeof p.image_path === 'string') mediaPaths.add(p.image_path);

  const entries: Record<string, Uint8Array> = { 'database.json': dbBytes };
  const manifestFiles: BackupManifest['files'] = [];
  const missing: string[] = [];
  for (const path of mediaPaths) {
    try {
      const bytes = await files.read(path);
      entries[path] = bytes;
      manifestFiles.push({ path, size: bytes.length, sha256: await sha256Hex(bytes) });
    } catch {
      missing.push(path);
      logger.warn('backup', `Archivo multimedia no encontrado: ${path}`);
    }
  }

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: APP_VERSION,
    schemaVersion: LATEST_SCHEMA_VERSION,
    createdAt: now.toISOString(),
    tables: Object.fromEntries(BACKUP_TABLES.map((t) => [t, data[t].length])),
    databaseSha256: await sha256Hex(dbBytes),
    files: manifestFiles,
    missingFiles: missing,
  };
  entries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  const bytes = zipSync(entries, { level: 6 });
  return { fileName: backupFileName(now), bytes, manifest };
}

export interface InspectedBackup {
  manifest: BackupManifest;
  tables: Record<string, Row[]>;
  files: Record<string, Uint8Array>;
}

const invalid = (msg: string, cause?: unknown) =>
  new AppError('BACKUP_INVALID', msg, cause === undefined ? undefined : { cause });

/** Valida formato, versión e integridad (hashes y conteos) sin modificar nada. */
export async function inspectBackup(bytes: Uint8Array): Promise<InspectedBackup> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch (err) {
    throw invalid('El archivo no es un respaldo válido de INVENTARIO 360 o está dañado.', err);
  }
  if (!entries['manifest.json'] || !entries['database.json']) {
    throw invalid('El archivo no es un respaldo de INVENTARIO 360: faltan partes esenciales.');
  }
  let manifest: BackupManifest;
  let parsed: { tables: Record<string, Row[]> };
  try {
    manifest = JSON.parse(strFromU8(entries['manifest.json']));
    parsed = JSON.parse(strFromU8(entries['database.json']));
  } catch (err) {
    throw invalid('El respaldo está dañado y no se puede leer.', err);
  }
  if (manifest.format !== BACKUP_FORMAT) throw invalid('El archivo no es un respaldo de INVENTARIO 360.');
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) {
    throw invalid('Este respaldo fue creado con una versión más reciente de la app. Actualiza INVENTARIO 360 para restaurarlo.');
  }
  if (manifest.schemaVersion > LATEST_SCHEMA_VERSION) {
    throw invalid('Este respaldo pertenece a una versión más reciente de la base de datos. Actualiza la app.');
  }
  if ((await sha256Hex(entries['database.json'])) !== manifest.databaseSha256) {
    throw invalid('El respaldo está dañado: la verificación de integridad de la base de datos falló.');
  }
  const files: Record<string, Uint8Array> = {};
  for (const f of manifest.files) {
    if (typeof f.path !== 'string' || !/^media\/[\w.\-\/]+$/.test(f.path) || f.path.includes('..') || f.path.includes('//')) {
      throw invalid('El respaldo contiene rutas de archivo no permitidas y no se puede restaurar.');
    }
    const content = entries[f.path];
    if (!content) throw invalid(`El respaldo está incompleto: falta el archivo ${f.path}.`);
    if (content.length !== f.size || (await sha256Hex(content)) !== f.sha256) {
      throw invalid(`El respaldo está dañado: el archivo ${f.path} no coincide con su verificación.`);
    }
    files[f.path] = content;
  }
  for (const table of BACKUP_TABLES) {
    if (parsed.tables?.[table] === undefined && manifest.schemaVersion < (TABLE_SINCE_SCHEMA[table] ?? 0)) {
      parsed.tables[table] = [];
      continue;
    }
    const rows = parsed.tables?.[table];
    if (!Array.isArray(rows)) throw invalid(`El respaldo está incompleto: falta la tabla ${table}.`);
    if (rows.length !== manifest.tables[table]) throw invalid(`El respaldo está dañado: la tabla ${table} no coincide.`);
  }
  return { manifest, tables: parsed.tables, files };
}

async function tableColumns(tx: SqlExecutor, table: string): Promise<string[]> {
  const info = await tx.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return info.map((c) => c.name);
}

const MEDIA_DIR = 'media';

export interface RestoreResult {
  manifest: BackupManifest;
  safetyBackupPath: string;
}

/**
 * Restaura un respaldo. Antes valida el archivo, guarda un respaldo de seguridad del estado
 * actual y reemplaza los datos en una única transacción (si algo falla no cambia nada).
 */
export async function restoreBackup(db: Database, files: FileStore, bytes: Uint8Array): Promise<RestoreResult> {
  const inspected = await inspectBackup(bytes);

  const safety = await createBackup(db, files);
  const safetyBackupPath = `backups/seguridad-${safety.fileName}`;
  await files.write(safetyBackupPath, safety.bytes);

  // Primero se copian los archivos multimedia (nombres únicos): si la base falla, los datos originales siguen intactos.
  for (const [path, content] of Object.entries(inspected.files)) {
    await files.write(path, content);
  }

  try {
    await db.transaction(async (tx) => {
      await tx.run("INSERT OR REPLACE INTO maintenance_flags (key, value) VALUES ('allow_history_delete', '1')");
      for (const table of [...BACKUP_TABLES].reverse()) {
        await tx.run(`DELETE FROM ${table}`);
      }
      for (const table of BACKUP_TABLES) {
        const columns = await tableColumns(tx, table);
        for (const row of inspected.tables[table]) {
          const keys = Object.keys(row).filter((k) => columns.includes(k));
          if (keys.length === 0) continue;
          await tx.run(
            `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            keys.map((k) => row[k]),
          );
        }
      }
      await tx.run("DELETE FROM maintenance_flags WHERE key = 'allow_history_delete'");
      const broken = await tx.all('PRAGMA foreign_key_check');
      if (broken.length > 0) throw invalid('El respaldo contiene datos inconsistentes y no se restauró.');
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error('backup', 'Falló la restauración', err);
    throw invalid('No se pudo restaurar el respaldo porque contiene datos inválidos. Tu información actual no cambió.', err);
  }

  // Limpia archivos multimedia que ya no pertenecen a ningún registro.
  const keep = new Set(Object.keys(inspected.files));
  for (const path of await files.list(MEDIA_DIR)) {
    if (!keep.has(path)) await files.remove(path).catch(() => undefined);
  }
  return { manifest: inspected.manifest, safetyBackupPath };
}

export async function markBackupDone(db: SqlExecutor): Promise<void> {
  await setGlobalSetting(db, GLOBAL_KEYS.lastBackupAt, nowIso());
}
