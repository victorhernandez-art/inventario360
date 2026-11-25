import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AppError } from '../../utils/errors';
import { bytesToBase64 } from '../../utils/base64';
import { logger } from '../../utils/logger';

const EXPORT_DIR = 'inventario360-exports';

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_');
}

function downloadInBrowser(fileName: string, bytes: Uint8Array, mime: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface ShareOptions {
  fileName: string;
  bytes: Uint8Array;
  mime: string;
  title: string;
  text?: string;
}

/** Comparte un archivo con el menú nativo de Android (WhatsApp, correo, Drive, Guardar en archivos, etc.). */
export async function shareFile(opts: ShareOptions): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    downloadInBrowser(opts.fileName, opts.bytes, opts.mime);
    return;
  }
  try {
    const path = `${EXPORT_DIR}/${Date.now()}/${safeName(opts.fileName)}`;
    await Filesystem.writeFile({ path, data: bytesToBase64(opts.bytes), directory: Directory.Cache, recursive: true });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title: opts.title, text: opts.text, files: [uri], dialogTitle: opts.title });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cancel|dismiss/i.test(message)) return;
    logger.error('share', 'No se pudo compartir el archivo', err);
    throw new AppError('UNEXPECTED', 'No se pudo abrir el menú para compartir. Intenta de nuevo.', { cause: err });
  }
}

/** Guarda una copia en la carpeta Documentos/INVENTARIO360 del teléfono. Devuelve la ruta legible. */
export async function saveToDocuments(fileName: string, bytes: Uint8Array, mime: string): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    downloadInBrowser(fileName, bytes, mime);
    return `Descargas/${fileName}`;
  }
  const name = safeName(fileName);
  try {
    await Filesystem.writeFile({
      path: `INVENTARIO360/${name}`,
      data: bytesToBase64(bytes),
      directory: Directory.Documents,
      recursive: true,
    });
    return `Documentos/INVENTARIO360/${name}`;
  } catch (err) {
    logger.error('share', 'No se pudo guardar en Documentos', err);
    throw new AppError(
      'PERMISSION',
      'No se pudo guardar el archivo en el teléfono. Usa la opción Compartir y elige "Guardar en archivos" o tu nube.',
      { cause: err },
    );
  }
}

/** Elimina archivos temporales de exportaciones anteriores. */
export async function cleanTempExports(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.rmdir({ path: EXPORT_DIR, directory: Directory.Cache, recursive: true });
  } catch {
    // No existe el directorio temporal.
  }
}

/** Comparte solo texto (p. ej. un comprobante de abono) con el menú nativo; en el navegador usa compartir o copia. */
export async function shareText(title: string, text: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    if (navigator.share) await navigator.share({ title, text }).catch(() => undefined);
    else await navigator.clipboard?.writeText(text);
    return;
  }
  try {
    await Share.share({ title, text, dialogTitle: title });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cancel|dismiss/i.test(message)) return;
    logger.error('share', 'No se pudo compartir el texto', err);
    throw new AppError('UNEXPECTED', 'No se pudo abrir el menú para compartir. Intenta de nuevo.', { cause: err });
  }
}
