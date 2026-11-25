import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { Capacitor } from '@capacitor/core';
import type { CodeType } from '../../types';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';

export const SUPPORTED_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.QrCode,
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Code128,
  BarcodeFormat.Code39,
];

const FORMAT_TO_TYPE: Partial<Record<BarcodeFormat, CodeType>> = {
  [BarcodeFormat.QrCode]: 'QR',
  [BarcodeFormat.Ean13]: 'EAN13',
  [BarcodeFormat.Ean8]: 'EAN8',
  [BarcodeFormat.UpcA]: 'UPCA',
  [BarcodeFormat.UpcE]: 'UPCE',
  [BarcodeFormat.Code128]: 'CODE128',
  [BarcodeFormat.Code39]: 'CODE39',
};

export function formatToCodeType(format: string | undefined): CodeType {
  return (format && FORMAT_TO_TYPE[format as BarcodeFormat]) || 'OTHER';
}

export type ScannerAvailability = 'ready' | 'denied' | 'unsupported';

export async function checkScanner(): Promise<ScannerAvailability> {
  if (!Capacitor.isNativePlatform()) return 'unsupported';
  try {
    const { supported } = await BarcodeScanner.isSupported();
    if (!supported) return 'unsupported';
    let status = await BarcodeScanner.checkPermissions();
    if (status.camera !== 'granted' && status.camera !== 'limited') {
      status = await BarcodeScanner.requestPermissions();
    }
    return status.camera === 'granted' || status.camera === 'limited' ? 'ready' : 'denied';
  } catch (err) {
    logger.warn('scanner', 'No se pudo preparar el escáner', err);
    return 'unsupported';
  }
}

export interface ScanHandle {
  stop(): Promise<void>;
  toggleTorch(): Promise<void>;
}

/** Inicia el escaneo continuo con la cámara trasera. Cada lectura se informa mediante `onCode`. */
export async function startScanning(onCode: (code: string, type: CodeType) => void): Promise<ScanHandle> {
  const listener = await BarcodeScanner.addListener('barcodesScanned', (event) => {
    for (const barcode of event.barcodes) {
      const value = barcode.rawValue ?? barcode.displayValue;
      if (value) onCode(value, formatToCodeType(barcode.format));
    }
  });
  try {
    await BarcodeScanner.startScan({ formats: SUPPORTED_FORMATS });
  } catch (err) {
    await listener.remove();
    logger.error('scanner', 'No se pudo iniciar la cámara', err);
    throw new AppError('PERMISSION', 'No se pudo iniciar la cámara. Revisa los permisos de la app o usa la búsqueda manual.', { cause: err });
  }
  return {
    async stop() {
      await listener.remove();
      try {
        await BarcodeScanner.stopScan();
      } catch {
        // La cámara ya estaba detenida.
      }
    },
    async toggleTorch() {
      try {
        await BarcodeScanner.toggleTorch();
      } catch {
        // El dispositivo no tiene linterna.
      }
    },
  };
}

export async function openAppSettings(): Promise<void> {
  try {
    await BarcodeScanner.openSettings();
  } catch {
    // Sin acción posible.
  }
}
