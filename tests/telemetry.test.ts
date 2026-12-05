import { describe, expect, it } from 'vitest';
import { getInstallId, getStoredBlockState, sendUsagePing } from '../src/services/telemetry/pingService';

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('telemetría anónima y bloqueo remoto', () => {
  it('envía pulso con el mismo install_id y persiste el estado de bloqueo', async () => {
    const storage = memStorage();
    let serverBlocked = false;
    const fetchFn = (async () =>
      new Response(JSON.stringify({ ok: true, blocked: serverBlocked, block_message: serverBlocked ? 'Suspendido' : null }), {
        status: 200,
      })) as typeof fetch;

    const id1 = getInstallId(storage);
    expect(getInstallId(storage)).toBe(id1);

    const r1 = await sendUsagePing({ force: true, fetchFn, storage, now: 1_700_000_000_000 });
    expect(r1?.blocked).toBe(false);
    expect(getStoredBlockState(storage).blocked).toBe(false);

    serverBlocked = true;
    const r2 = await sendUsagePing({ force: true, fetchFn, storage, now: 1_700_000_900_000 });
    expect(r2).toEqual({ blocked: true, message: 'Suspendido' });
    expect(getStoredBlockState(storage)).toEqual({ blocked: true, message: 'Suspendido' });

    serverBlocked = false;
    const r3 = await sendUsagePing({ force: true, fetchFn, storage, now: 1_700_001_000_000 });
    expect(r3?.blocked).toBe(false);
    expect(getStoredBlockState(storage).blocked).toBe(false);
  });

  it('falla en silencio cuando no hay internet', async () => {
    const storage = memStorage();
    const failFetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await sendUsagePing({ force: true, fetchFn: failFetch, storage })).toBeNull();
  });
});
