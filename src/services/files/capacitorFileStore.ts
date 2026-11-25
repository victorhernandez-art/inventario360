import { Directory, Filesystem } from '@capacitor/filesystem';
import { Capacitor } from '@capacitor/core';
import type { FileStore } from './types';
import { base64ToBytes, bytesToBase64 } from '../../utils/base64';

const ROOT = 'inventario360';

const full = (path: string) => `${ROOT}/${path}`;

async function walk(dir: string): Promise<string[]> {
  let listing;
  try {
    listing = await Filesystem.readdir({ path: full(dir), directory: Directory.Data });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of listing.files) {
    const child = `${dir}/${entry.name}`;
    if (entry.type === 'directory') out.push(...(await walk(child)));
    else out.push(child);
  }
  return out;
}

/** Archivos privados de la app en el almacenamiento interno (no requiere permisos). */
export const capacitorFileStore: FileStore = {
  async write(path, bytes) {
    await Filesystem.writeFile({ path: full(path), data: bytesToBase64(bytes), directory: Directory.Data, recursive: true });
  },
  async read(path) {
    const res = await Filesystem.readFile({ path: full(path), directory: Directory.Data });
    if (typeof res.data === 'string') return base64ToBytes(res.data);
    return new Uint8Array(await res.data.arrayBuffer());
  },
  async exists(path) {
    try {
      await Filesystem.stat({ path: full(path), directory: Directory.Data });
      return true;
    } catch {
      return false;
    }
  },
  async remove(path) {
    try {
      await Filesystem.deleteFile({ path: full(path), directory: Directory.Data });
    } catch {
      // Si el archivo ya no existe no hay nada que eliminar.
    }
  },
  list: walk,
};

const urlCache = new Map<string, string>();

/** URL que el WebView puede mostrar en un <img> para un archivo guardado. */
export async function displayUrl(path: string): Promise<string> {
  const cached = urlCache.get(path);
  if (cached) return cached;
  let url: string;
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.getUri({ path: full(path), directory: Directory.Data });
    url = Capacitor.convertFileSrc(uri);
  } else {
    const bytes = await capacitorFileStore.read(path);
    url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
  }
  urlCache.set(path, url);
  return url;
}

export function forgetDisplayUrl(path: string): void {
  urlCache.delete(path);
}
