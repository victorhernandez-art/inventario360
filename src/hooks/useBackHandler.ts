import { useEffect, useRef } from 'react';

type Handler = () => void;

const stack: Handler[] = [];

/** Ejecuta el manejador superior (modal abierto) y devuelve true si había alguno. */
export function runTopBackHandler(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top();
  return true;
}

/** Registra un manejador para el botón "atrás" de Android mientras el componente está montado. */
export function useBackHandler(handler: Handler, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const fn: Handler = () => ref.current();
    stack.push(fn);
    return () => {
      const i = stack.lastIndexOf(fn);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [enabled]);
}
