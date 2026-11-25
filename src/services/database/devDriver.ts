import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { RawDriver, SqlParams } from './types';

/** Motor SQLite en memoria (sql.js) solo para vista previa en navegador durante el desarrollo. */
export async function openDevDriver(): Promise<RawDriver> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl, useOldExtensionFunctions: false } as never);
  const db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON;');
  return {
    async execute(sql) {
      db.run(sql);
    },
    async run(sql, params: SqlParams) {
      db.run(sql, params);
      return db.getRowsModified();
    },
    async all<T>(sql: string, params: SqlParams) {
      const stmt = db.prepare(sql);
      try {
        stmt.bind(params);
        const rows: T[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject() as T);
        return rows;
      } finally {
        stmt.free();
      }
    },
    async begin() {
      db.run('BEGIN');
    },
    async commit() {
      db.run('COMMIT');
    },
    async rollback() {
      db.run('ROLLBACK');
    },
    async close() {
      db.close();
    },
  };
}
