import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { useApp } from '../contexts/AppContext';
import { logger } from '../utils/logger';

export interface DataState<T> {
  data: T | undefined;
  loading: boolean;
  error: boolean;
  reload: () => void;
}

/** Consulta asíncrona que se repite al cambiar las dependencias o cuando cambian los datos de la app. */
export function useData<T>(fetcher: () => Promise<T>, deps: DependencyList): DataState<T> {
  const { version } = useApp();
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const run = useRef(0);

  useEffect(() => {
    const id = ++run.current;
    setLoading(true);
    fetcher()
      .then((result) => {
        if (id !== run.current) return;
        setData(result);
        setError(false);
      })
      .catch((err) => {
        if (id !== run.current) return;
        logger.error('data', 'Error al consultar datos', err);
        setError(true);
      })
      .finally(() => {
        if (id === run.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, reload };
}
