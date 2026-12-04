import { describe, expect, it } from 'vitest';
import { getInstallId, sendUsagePing } from '../src/services/telemetry/pingService';

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('telemetría anónima', () => {
  it('reutiliza el mismo id de instalación y limita el envío a 1 vez al día', async () => {
    const storage = memStorage();
    const calls: string[] = [];
    const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const id1 = getInstallId(storage);
    expect(getInstallId(storage)).toBe(id1);

    const t0 = 1_700_000_000_000;
    expect(await sendUsagePing({ force: true, fetchFn, storage, now: t0 })).toBe(true);
    expect(calls).toHaveLength(1);
    const payload = JSON.parse(calls[0]);
    expect(payload).toMatchObject({ app: 'inventario360', install_id: id1 });

    // 2 horas después no vuelve a enviar
    expect(await sendUsagePing({ force: true, fetchFn, storage, now: t0 + 2 * 3600 * 1000 })).toBe(false);
    expect(calls).toHaveLength(1);

    // 25 horas después sí vuelve a enviar
    expect(await sendUsagePing({ force: true, fetchFn, storage, now: t0 + 25 * 3600 * 1000 })).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('falla en silencio cuando no hay internet', async () => {
    const storage = memStorage();
    const failFetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await sendUsagePing({ force: true, fetchFn: failFetch, storage })).toBe(false);
  });
});
