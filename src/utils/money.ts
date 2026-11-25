import { validationError } from './errors';
import type { UnitType } from '../types';

/** Convierte texto capturado por el usuario ("12.50", "1,250.5", "12,5") a centavos enteros. */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  let text = String(input).trim().replace(/[$\s]/g, '');
  if (text === '') return null;
  if (text.includes('.') && text.includes(',')) {
    text = text.replace(/,/g, '');
  } else if (text.includes(',')) {
    text = text.replace(',', '.');
  }
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const frac = (match[2] ?? '').padEnd(2, '0');
  return Number(match[1]) * 100 + Number(frac || '0');
}

export function requireMoney(input: string | number | null | undefined, label: string): number {
  const cents = parseMoney(input);
  if (cents === null) throw validationError(`${label}: captura un importe válido (por ejemplo 25.50).`);
  return cents;
}

export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

export function formatMoney(cents: number, currency = 'MXN'): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency }).format(value);
  } catch {
    return `$${value.toFixed(2)}`;
  }
}

/** Precio unitario (centavos) por cantidad (puede ser decimal), redondeado al centavo. */
export function lineAmount(quantity: number, unitCents: number): number {
  return Math.round((Math.round(quantity * 1000) * unitCents) / 1000);
}

export function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const INTEGER_UNITS: UnitType[] = ['piece', 'pack', 'box'];

export function unitAllowsDecimals(unit: UnitType): boolean {
  return !INTEGER_UNITS.includes(unit);
}

export function parseQuantity(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const text = String(input).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  return Number(text);
}

export function formatQty(value: number): string {
  const rounded = roundQty(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export const UNIT_LABELS: Record<UnitType, string> = {
  piece: 'Pieza',
  pack: 'Paquete',
  box: 'Caja',
  kg: 'Kilogramo',
  liter: 'Litro',
  meter: 'Metro',
};

export const UNIT_SHORT: Record<UnitType, string> = {
  piece: 'pza',
  pack: 'paq',
  box: 'caja',
  kg: 'kg',
  liter: 'L',
  meter: 'm',
};
