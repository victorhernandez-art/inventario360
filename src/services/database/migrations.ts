import type { SqlExecutor, Database } from './types';
import m0001 from '../../../database/migrations/0001_initial.sql?raw';
import m0002 from '../../../database/migrations/0002_credit.sql?raw';
import m0003 from '../../../database/migrations/0003_customer_department.sql?raw';
import m0004 from '../../../database/migrations/0004_business_bank.sql?raw';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** Lista ordenada de migraciones. Nunca se editan las ya publicadas: se agrega una nueva. */
export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'initial', sql: m0001 },
  { version: 2, name: 'credit', sql: m0002 },
  { version: 3, name: 'customer_department', sql: m0003 },
  { version: 4, name: 'business_bank', sql: m0004 },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Divide un script en sentencias individuales. Reconoce CREATE TRIGGER ... END;
 * y devuelve cada sentencia en una sola línea (requisito del plugin nativo).
 */
export function splitStatements(script: string): string[] {
  const statements: string[] = [];
  let current: string[] = [];
  let inTrigger = false;

  for (const rawLine of script.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('--')) continue;
    if (current.length === 0 && /^CREATE\s+TRIGGER\b/i.test(line)) inTrigger = true;
    current.push(line);
    const finished = inTrigger ? /^END;$/i.test(line) : line.endsWith(';');
    if (finished) {
      statements.push(current.join(' '));
      current = [];
      inTrigger = false;
    }
  }
  if (current.length > 0) statements.push(current.join(' '));
  return statements;
}

export async function getAppliedVersion(db: SqlExecutor): Promise<number> {
  await db.execute(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)',
  );
  const row = await db.get<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  return row?.v ?? 0;
}

/** Aplica las migraciones pendientes, cada una dentro de su propia transacción. */
export async function runMigrations(db: Database, migrations: Migration[] = MIGRATIONS): Promise<number> {
  let current = await getAppliedVersion(db);
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (migration.version <= current) continue;
    await db.transaction(async (tx) => {
      for (const statement of splitStatements(migration.sql)) {
        await tx.execute(statement);
      }
      await tx.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
        migration.version,
        migration.name,
        new Date().toISOString(),
      ]);
    });
    current = migration.version;
  }
  return current;
}
