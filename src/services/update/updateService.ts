/** Comprobación de actualizaciones contra GitHub Releases (repositorio público, sin credenciales). */

export interface UpdateInfo {
  version: string;
  notes: string;
  apkUrl: string;
}

/** Compara versiones tipo "1.2.3" (admite prefijo "v"). Devuelve >0 si a es mayor que b. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]!
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

interface GithubRelease {
  tag_name?: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

/** Devuelve la actualización si el release es más nuevo que `current` y trae un APK; si no, null. */
export function parseRelease(release: GithubRelease, current: string): UpdateInfo | null {
  if (!release || release.draft || release.prerelease || !release.tag_name) return null;
  if (compareVersions(release.tag_name, current) <= 0) return null;
  const apk = release.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk') && a.browser_download_url);
  if (!apk?.browser_download_url) return null;
  return { version: release.tag_name.replace(/^v/i, ''), notes: (release.body ?? '').trim(), apkUrl: apk.browser_download_url };
}

export async function checkForUpdate(repo: string, current: string, fetchFn: typeof fetch = fetch): Promise<UpdateInfo | null> {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (res.status === 404) return null; // aún no hay releases publicados
  if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);
  return parseRelease((await res.json()) as GithubRelease, current);
}

/** Abre el APK en el navegador del teléfono: se descarga y el usuario toca "Instalar". */
export function openApkDownload(url: string): void {
  window.location.href = url;
}

