import type { CodeType } from '../types';

export function guessCodeType(code: string): CodeType {
  if (/^\d{13}$/.test(code)) return 'EAN13';
  if (/^\d{12}$/.test(code)) return 'UPCA';
  if (/^\d{8}$/.test(code)) return 'EAN8';
  return 'OTHER';
}

export function normalizeCode(code: string | null | undefined): string {
  return (code ?? '').trim();
}

/** Calcula el dígito verificador EAN-13 a partir de 12 dígitos. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}
