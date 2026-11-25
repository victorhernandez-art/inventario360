export type SqlValue = string | number | null;
export type SqlParams = SqlValue[];

/** Operaciones mínimas que debe ofrecer cualquier motor SQLite (Capacitor, Node para pruebas, sql.js para desarrollo). */
export interface RawDriver {
  /** Ejecuta una sentencia sin parámetros (DDL, PRAGMA). */
  execute(sql: string): Promise<void>;
  run(sql: string, params: SqlParams): Promise<number>;
  all<T = Record<string, unknown>>(sql: string, params: SqlParams): Promise<T[]>;
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
}

export interface SqlExecutor {
  /** Ejecuta una sentencia sin parámetros (DDL, PRAGMA). */
  execute(sql: string): Promise<void>;
  run(sql: string, params?: SqlParams): Promise<number>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T | undefined>;
}

export interface Database extends SqlExecutor {
  /** Ejecuta `fn` dentro de una transacción atómica: si lanza un error se revierte todo. */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class Mutex {
  private tail: Promise<void> = Promise.resolve();

  async acquire(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.tail;
    this.tail = prev.then(() => next);
    await prev;
    return release;
  }
}

/** Serializa el acceso al motor para que ninguna consulta se mezcle con una transacción abierta. */
export function createDatabase(raw: RawDriver): Database {
  const mutex = new Mutex();

  const direct: SqlExecutor = {
    execute: (sql) => raw.execute(sql),
    run: (sql, params = []) => raw.run(sql, params),
    all: <T,>(sql: string, params: SqlParams = []) => raw.all<T>(sql, params),
    get: async <T,>(sql: string, params: SqlParams = []) => (await raw.all<T>(sql, params))[0],
  };

  const locked = async <T,>(fn: () => Promise<T>): Promise<T> => {
    const release = await mutex.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };

  return {
    execute: (sql) => locked(() => direct.execute(sql)),
    run: (sql, params = []) => locked(() => direct.run(sql, params)),
    all: <T,>(sql: string, params: SqlParams = []) => locked(() => direct.all<T>(sql, params)),
    get: <T,>(sql: string, params: SqlParams = []) => locked(() => direct.get<T>(sql, params)),
    close: () => locked(() => raw.close()),
    transaction: <T,>(fn: (tx: SqlExecutor) => Promise<T>) =>
      locked(async () => {
        await raw.begin();
        try {
          const result = await fn(direct);
          await raw.commit();
          return result;
        } catch (err) {
          try {
            await raw.rollback();
          } catch {
            // Si la reversión falla, el error original es el relevante.
          }
          throw err;
        }
      }),
  };
}
