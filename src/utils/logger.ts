export interface LogEntry {
  at: string;
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  detail?: string;
}

type Sink = (entry: LogEntry) => void;

const MAX_ENTRIES = 200;
const buffer: LogEntry[] = [];
let sink: Sink | null = null;

export function setLogSink(next: Sink | null): void {
  sink = next;
}

function push(level: LogEntry['level'], scope: string, message: string, err?: unknown): void {
  let detail: string | undefined;
  if (err !== undefined) {
    const cause = err instanceof Error && 'cause' in err ? (err as { cause?: unknown }).cause : undefined;
    const base = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    detail = cause !== undefined ? `${base} | causa: ${cause instanceof Error ? cause.message : String(cause)}` : base;
  }
  const entry: LogEntry = { at: new Date().toISOString(), level, scope, message, detail };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.shift();
  if (level === 'error') console.error(`[${scope}] ${message}`, detail ?? '');
  try {
    sink?.(entry);
  } catch {
    // El registro nunca debe romper la operación principal.
  }
}

export const logger = {
  info: (scope: string, message: string) => push('info', scope, message),
  warn: (scope: string, message: string, err?: unknown) => push('warn', scope, message, err),
  error: (scope: string, message: string, err?: unknown) => push('error', scope, message, err),
  entries: (): LogEntry[] => [...buffer],
};
