import type { SqlExecutor } from '../database/types';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import type { DateFormat, TimeFormat } from '../../utils/dates';

export interface BusinessSettings {
  ticket_message: string;
  ticket_show_logo: boolean;
  ticket_show_phone: boolean;
  ticket_show_address: boolean;
  default_min_stock: number;
  allow_negative_stock: boolean;
  no_movement_days: number;
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  ticket_message: '¡Gracias por tu compra!',
  ticket_show_logo: true,
  ticket_show_phone: true,
  ticket_show_address: true,
  default_min_stock: 5,
  allow_negative_stock: false,
  no_movement_days: 30,
};

export interface GlobalSettings {
  date_format: DateFormat;
  time_format: TimeFormat;
}

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  date_format: 'DD/MM/YYYY',
  time_format: '12h',
};

export const GLOBAL_KEYS = {
  activeBusiness: 'active_business_id',
  onboardingDone: 'onboarding_completed',
  lastBackupAt: 'last_backup_at',
  dateFormat: 'date_format',
  timeFormat: 'time_format',
} as const;

async function readValue(db: SqlExecutor, businessId: string | null, key: string): Promise<string | null> {
  const row =
    businessId === null
      ? await db.get<{ setting_value: string | null }>(
          'SELECT setting_value FROM app_settings WHERE business_id IS NULL AND setting_key = ?',
          [key],
        )
      : await db.get<{ setting_value: string | null }>(
          'SELECT setting_value FROM app_settings WHERE business_id = ? AND setting_key = ?',
          [businessId, key],
        );
  return row?.setting_value ?? null;
}

async function writeValue(db: SqlExecutor, businessId: string | null, key: string, value: string | null): Promise<void> {
  const existing =
    businessId === null
      ? await db.get<{ id: string }>('SELECT id FROM app_settings WHERE business_id IS NULL AND setting_key = ?', [key])
      : await db.get<{ id: string }>('SELECT id FROM app_settings WHERE business_id = ? AND setting_key = ?', [
          businessId,
          key,
        ]);
  if (existing) {
    await db.run('UPDATE app_settings SET setting_value = ?, updated_at = ? WHERE id = ?', [value, nowIso(), existing.id]);
  } else {
    await db.run(
      'INSERT INTO app_settings (id, business_id, setting_key, setting_value, updated_at) VALUES (?, ?, ?, ?, ?)',
      [uuid(), businessId, key, value, nowIso()],
    );
  }
}

export const getGlobalSetting = (db: SqlExecutor, key: string) => readValue(db, null, key);
export const setGlobalSetting = (db: SqlExecutor, key: string, value: string | null) => writeValue(db, null, key, value);

export async function getGlobalSettings(db: SqlExecutor): Promise<GlobalSettings> {
  const date = await getGlobalSetting(db, GLOBAL_KEYS.dateFormat);
  const time = await getGlobalSetting(db, GLOBAL_KEYS.timeFormat);
  return {
    date_format: (['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(date ?? '') ? date : DEFAULT_GLOBAL_SETTINGS.date_format) as DateFormat,
    time_format: (time === '24h' ? '24h' : '12h') as TimeFormat,
  };
}

export async function saveGlobalSettings(db: SqlExecutor, settings: GlobalSettings): Promise<void> {
  await setGlobalSetting(db, GLOBAL_KEYS.dateFormat, settings.date_format);
  await setGlobalSetting(db, GLOBAL_KEYS.timeFormat, settings.time_format);
}

export async function getBusinessSettings(db: SqlExecutor, businessId: string): Promise<BusinessSettings> {
  const rows = await db.all<{ setting_key: string; setting_value: string | null }>(
    'SELECT setting_key, setting_value FROM app_settings WHERE business_id = ?',
    [businessId],
  );
  const map = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
  const d = DEFAULT_BUSINESS_SETTINGS;
  const bool = (key: string, fallback: boolean) => (map.has(key) ? map.get(key) === '1' : fallback);
  const num = (key: string, fallback: number) => {
    const n = Number(map.get(key));
    return map.has(key) && Number.isFinite(n) ? n : fallback;
  };
  return {
    ticket_message: map.get('ticket_message') ?? d.ticket_message,
    ticket_show_logo: bool('ticket_show_logo', d.ticket_show_logo),
    ticket_show_phone: bool('ticket_show_phone', d.ticket_show_phone),
    ticket_show_address: bool('ticket_show_address', d.ticket_show_address),
    default_min_stock: num('default_min_stock', d.default_min_stock),
    allow_negative_stock: bool('allow_negative_stock', d.allow_negative_stock),
    no_movement_days: num('no_movement_days', d.no_movement_days),
  };
}

export async function saveBusinessSettings(
  db: SqlExecutor,
  businessId: string,
  settings: Partial<BusinessSettings>,
): Promise<void> {
  for (const [key, value] of Object.entries(settings)) {
    const stored = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
    await writeValue(db, businessId, key, stored);
  }
}
