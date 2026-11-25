import { describe, expect, it } from 'vitest';
import { checkForUpdate, compareVersions, parseRelease } from '../src/services/update/updateService';

const apk = { name: 'inventario360-1.1.0.apk', browser_download_url: 'https://github.com/x/y/releases/download/v1.1.0/inventario360-1.1.0.apk' };

describe('actualizaciones', () => {
  it('compara versiones', () => {
    expect(compareVersions('v1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0')).toBe(0);
    expect(compareVersions('1.0.1', '1.1.0')).toBeLessThan(0);
  });

  it('detecta un release más nuevo con APK', () => {
    const u = parseRelease({ tag_name: 'v1.1.0', body: 'Mejoras', assets: [apk] }, '1.0.0');
    expect(u).toEqual({ version: '1.1.0', notes: 'Mejoras', apkUrl: apk.browser_download_url });
  });

  it('ignora versión igual, borradores, prereleases y releases sin APK', () => {
    expect(parseRelease({ tag_name: 'v1.0.0', assets: [apk] }, '1.0.0')).toBeNull();
    expect(parseRelease({ tag_name: 'v2.0.0', draft: true, assets: [apk] }, '1.0.0')).toBeNull();
    expect(parseRelease({ tag_name: 'v2.0.0', prerelease: true, assets: [apk] }, '1.0.0')).toBeNull();
    expect(parseRelease({ tag_name: 'v2.0.0', assets: [{ name: 'a.aab', browser_download_url: 'x' }] }, '1.0.0')).toBeNull();
  });

  it('maneja 404 y errores de red', async () => {
    const f404 = (async () => new Response('', { status: 404 })) as typeof fetch;
    const f500 = (async () => new Response('', { status: 500 })) as typeof fetch;
    const fOk = (async () => new Response(JSON.stringify({ tag_name: 'v1.2.0', assets: [apk] }), { status: 200 })) as typeof fetch;
    expect(await checkForUpdate('x/y', '1.0.0', f404)).toBeNull();
    await expect(checkForUpdate('x/y', '1.0.0', f500)).rejects.toThrow();
    expect((await checkForUpdate('x/y', '1.0.0', fOk))?.version).toBe('1.2.0');
  });
});

