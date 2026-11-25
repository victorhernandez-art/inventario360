import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { AppError } from '../../utils/errors';
import { base64ToBytes } from '../../utils/base64';
import { logger } from '../../utils/logger';
import { uuid } from '../../utils/ids';
import type { FileStore } from './types';

export type PhotoSource = 'camera' | 'gallery';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'));
    img.src = src;
  });
}

/** Reduce y comprime la imagen a JPEG para no saturar el almacenamiento ni los respaldos. */
export async function resizeToJpeg(dataUrl: string, maxSide = 900, quality = 0.82): Promise<Uint8Array> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return base64ToBytes(canvas.toDataURL('image/jpeg', quality));
}

/** Abre la cámara o la galería. Devuelve null si el usuario cancela. */
export async function pickPhoto(source: PhotoSource, maxSide = 900): Promise<Uint8Array | null> {
  try {
    const photo = await Camera.getPhoto({
      quality: 85,
      allowEditing: false,
      correctOrientation: true,
      resultType: CameraResultType.DataUrl,
      source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      width: 1600,
    });
    if (!photo.dataUrl) return null;
    return await resizeToJpeg(photo.dataUrl, maxSide);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cancel/i.test(message)) return null;
    logger.warn('media', 'No se pudo obtener la fotografía', err);
    if (/permission|denied|not.*granted/i.test(message)) {
      throw new AppError(
        'PERMISSION',
        source === 'camera'
          ? 'La app no tiene permiso para usar la cámara. Actívalo en Ajustes del teléfono > Aplicaciones > INVENTARIO 360 > Permisos.'
          : 'La app no tiene permiso para acceder a tus fotografías. Actívalo en los ajustes del teléfono.',
        { cause: err },
      );
    }
    throw new AppError('UNEXPECTED', 'No se pudo obtener la fotografía. Intenta de nuevo.', { cause: err });
  }
}

export type MediaKind = 'products' | 'logos';

export async function saveMedia(files: FileStore, kind: MediaKind, bytes: Uint8Array): Promise<string> {
  const path = `media/${kind}/${uuid()}.jpg`;
  await files.write(path, bytes);
  return path;
}

export async function deleteMedia(files: FileStore, path: string | null | undefined): Promise<void> {
  if (path) await files.remove(path);
}
