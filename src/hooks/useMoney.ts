import { useCallback } from 'react';
import { useApp } from '../contexts/AppContext';
import { formatMoney } from '../utils/money';

/** Formateador de importes con la moneda del negocio activo. */
export function useMoney(): (cents: number) => string {
  const { active } = useApp();
  const currency = active?.currency ?? 'MXN';
  return useCallback((cents: number) => formatMoney(cents, currency), [currency]);
}
