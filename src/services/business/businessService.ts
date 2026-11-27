import type { Database, SqlExecutor } from '../database/types';
import type { Business, BusinessInput, BusinessOverview } from '../../types';
import { AppError, validationError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { optionalText, requireText } from '../../utils/validation';
import { GLOBAL_KEYS, getGlobalSetting, setGlobalSetting } from '../settings/settingsService';

export const CURRENCIES = ['MXN', 'USD', 'EUR', 'COP', 'ARS', 'CLP', 'PEN', 'GTQ'] as const;

export async function getBusiness(db: SqlExecutor, id: string): Promise<Business> {
  const row = await db.get<Business>('SELECT * FROM businesses WHERE id = ?', [id]);
  if (!row) throw new AppError('NOT_FOUND', 'No se encontró el negocio.');
  return row;
}

export async function listBusinesses(db: SqlExecutor, opts: { includeInactive?: boolean } = {}): Promise<BusinessOverview[]> {
  const where = opts.includeInactive === false ? "WHERE b.status = 'active'" : '';
  return db.all<BusinessOverview>(
    `SELECT b.*,
       (SELECT COUNT(*) FROM products p WHERE p.business_id = b.id AND p.status = 'active') AS product_count,
       (SELECT COUNT(*) FROM sales s WHERE s.business_id = b.id AND s.status = 'completed') AS sales_count
     FROM businesses b ${where}
     ORDER BY b.is_demo ASC, b.created_at ASC`,
  );
}

function clean(input: BusinessInput) {
  const currency = (input.currency ?? 'MXN').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw validationError('Selecciona una moneda válida.');
  return {
    name: requireText(input.name, 'El nombre del negocio', 80),
    owner: optionalText(input.owner, 'El propietario', 80),
    phone: optionalText(input.phone, 'El teléfono', 25),
    address: optionalText(input.address, 'La dirección', 200),
    bank_name: optionalText(input.bank_name, 'El banco', 60),
    bank_account: optionalText(input.bank_account, 'El número de cuenta o tarjeta', 40),
    bank_holder: optionalText(input.bank_holder, 'El titular de la cuenta', 80),
    currency,
  };
}

export async function createBusiness(
  db: SqlExecutor,
  input: BusinessInput,
  opts: { isDemo?: boolean; id?: string } = {},
): Promise<Business> {
  const data = clean(input);
  const id = opts.id ?? uuid();
  const now = nowIso();
  await db.run(
    `INSERT INTO businesses (id, name, owner, phone, address, bank_name, bank_account, bank_holder, logo_path, currency, status, is_demo, last_folio, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 0, ?, ?)`,
    [
      id,
      data.name,
      data.owner,
      data.phone,
      data.address,
      data.bank_name,
      data.bank_account,
      data.bank_holder,
      input.logo_path ?? null,
      data.currency,
      opts.isDemo ? 1 : 0,
      now,
      now,
    ],
  );
  return getBusiness(db, id);
}

export async function updateBusiness(db: SqlExecutor, id: string, input: BusinessInput): Promise<Business> {
  await getBusiness(db, id);
  const data = clean(input);
  const logo = input.logo_path === undefined ? undefined : input.logo_path;
  if (logo === undefined) {
    await db.run(
      'UPDATE businesses SET name = ?, owner = ?, phone = ?, address = ?, bank_name = ?, bank_account = ?, bank_holder = ?, currency = ?, updated_at = ? WHERE id = ?',
      [data.name, data.owner, data.phone, data.address, data.bank_name, data.bank_account, data.bank_holder, data.currency, nowIso(), id],
    );
  } else {
    await db.run(
      'UPDATE businesses SET name = ?, owner = ?, phone = ?, address = ?, bank_name = ?, bank_account = ?, bank_holder = ?, currency = ?, logo_path = ?, updated_at = ? WHERE id = ?',
      [data.name, data.owner, data.phone, data.address, data.bank_name, data.bank_account, data.bank_holder, data.currency, logo, nowIso(), id],
    );
  }
  return getBusiness(db, id);
}

export async function getActiveBusinessId(db: SqlExecutor): Promise<string | null> {
  const id = await getGlobalSetting(db, GLOBAL_KEYS.activeBusiness);
  if (!id) return null;
  const row = await db.get<{ id: string }>("SELECT id FROM businesses WHERE id = ? AND status = 'active'", [id]);
  return row?.id ?? null;
}

export async function setActiveBusinessId(db: SqlExecutor, id: string): Promise<Business> {
  const business = await getBusiness(db, id);
  if (business.status !== 'active') {
    throw new AppError('INVALID_STATE', 'Este negocio está desactivado. Actívalo para poder usarlo.');
  }
  await setGlobalSetting(db, GLOBAL_KEYS.activeBusiness, id);
  return business;
}

/** Activa o desactiva un negocio. Siempre debe quedar al menos un negocio activo. */
export async function setBusinessStatus(db: Database, id: string, status: 'active' | 'inactive'): Promise<void> {
  await db.transaction(async (tx) => {
    await getBusiness(tx, id);
    if (status === 'inactive') {
      const others = await tx.get<{ n: number }>("SELECT COUNT(*) AS n FROM businesses WHERE status = 'active' AND id <> ?", [id]);
      if (!others || others.n === 0) {
        throw new AppError('INVALID_STATE', 'Debe existir al menos un negocio activo.');
      }
    }
    await tx.run('UPDATE businesses SET status = ?, updated_at = ? WHERE id = ?', [status, nowIso(), id]);
    if (status === 'inactive' && (await getGlobalSetting(tx, GLOBAL_KEYS.activeBusiness)) === id) {
      const next = await tx.get<{ id: string }>("SELECT id FROM businesses WHERE status = 'active' ORDER BY created_at LIMIT 1");
      if (next) await setGlobalSetting(tx, GLOBAL_KEYS.activeBusiness, next.id);
    }
  });
}

export async function businessHasHistory(db: SqlExecutor, id: string): Promise<boolean> {
  const row = await db.get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM sales WHERE business_id = ?) + (SELECT COUNT(*) FROM inventory_movements WHERE business_id = ?) AS n`,
    [id, id],
  );
  return (row?.n ?? 0) > 0;
}

const PURGE_TABLES = [
  'customer_payments',
  'credit_sales',
  'sale_payments',
  'sale_details',
  'sales',
  'customers',
  'inventory_movements',
  'product_variants',
  'product_barcodes',
  'products',
  'categories',
  'app_settings',
];

export interface PurgeResult {
  mediaPaths: string[];
}

/** Elimina físicamente un negocio y todos sus datos. Solo para negocios DEMO o sin historial. */
export async function purgeBusiness(db: Database, id: string): Promise<PurgeResult> {
  return db.transaction(async (tx) => {
    const business = await getBusiness(tx, id);
    if (!business.is_demo && (await businessHasHistory(tx, id))) {
      throw new AppError(
        'INVALID_STATE',
        'Este negocio tiene ventas o movimientos históricos y no puede eliminarse. Puedes desactivarlo.',
      );
    }
    const mediaPaths: string[] = [];
    if (business.logo_path) mediaPaths.push(business.logo_path);
    const photos = await tx.all<{ image_path: string }>(
      'SELECT image_path FROM products WHERE business_id = ? AND image_path IS NOT NULL',
      [id],
    );
    mediaPaths.push(...photos.map((p) => p.image_path));

    await tx.run("INSERT OR REPLACE INTO maintenance_flags (key, value) VALUES ('allow_history_delete', '1')");
    for (const table of PURGE_TABLES) {
      await tx.run(`DELETE FROM ${table} WHERE business_id = ?`, [id]);
    }
    await tx.run('DELETE FROM businesses WHERE id = ?', [id]);
    await tx.run("DELETE FROM maintenance_flags WHERE key = 'allow_history_delete'");

    if ((await getGlobalSetting(tx, GLOBAL_KEYS.activeBusiness)) === id) {
      const next = await tx.get<{ id: string }>("SELECT id FROM businesses WHERE status = 'active' ORDER BY created_at LIMIT 1");
      await setGlobalSetting(tx, GLOBAL_KEYS.activeBusiness, next?.id ?? null);
    }
    return { mediaPaths };
  });
}
