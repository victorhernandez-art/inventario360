import { validationError } from './errors';

export function requireText(value: string | null | undefined, label: string, max = 120): string {
  const text = (value ?? '').trim();
  if (!text) throw validationError(`${label} es obligatorio.`);
  if (text.length > max) throw validationError(`${label} no puede tener más de ${max} caracteres.`);
  return text;
}

export function optionalText(value: string | null | undefined, label: string, max = 300): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  if (text.length > max) throw validationError(`${label} no puede tener más de ${max} caracteres.`);
  return text;
}

export function requireNonNegativeInt(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw validationError(`${label} debe ser un importe válido mayor o igual a cero.`);
  }
  return value;
}

export function requireNonNegativeQty(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) throw validationError(`${label} debe ser un número mayor o igual a cero.`);
  return Math.round(value * 1000) / 1000;
}

export function requirePositiveQty(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw validationError(`${label} debe ser mayor a cero.`);
  return Math.round(value * 1000) / 1000;
}
