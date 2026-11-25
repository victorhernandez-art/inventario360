import { DatabaseSync } from 'node:sqlite';
import type { RawDriver, SqlParams } from '../../src/services/database/types';
import { createDatabase, type Database } from '../../src/services/database/types';
import { runMigrations } from '../../src/services/database/migrations';

/** Motor SQLite real (node:sqlite) para ejecutar las pruebas contra el mismo SQL de producción. */
export function createNodeDriver(path = ':memory:'): RawDriver {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  return {
    async execute(sql) {
      db.exec(sql);
    },
    async run(sql, params: SqlParams) {
      const res = db.prepare(sql).run(...params);
      return Number(res.changes);
    },
    async all<T>(sql: string, params: SqlParams) {
      return db.prepare(sql).all(...params).map((r) => ({ ...r })) as T[];
    },
    async begin() {
      db.exec('BEGIN');
    },
    async commit() {
      db.exec('COMMIT');
    },
    async rollback() {
      db.exec('ROLLBACK');
    },
    async close() {
      db.close();
    },
  };
}

export async function createTestDb(): Promise<Database> {
  const db = createDatabase(createNodeDriver());
  await runMigrations(db);
  return db;
}
