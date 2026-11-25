import { useEffect, useState, type ReactNode } from 'react';
import { displayUrl } from '../../services/files/capacitorFileStore';

/** Miniatura de una fotografía local; muestra `fallback` cuando no hay imagen. */
export function Thumb({ path, fallback, large }: { path: string | null | undefined; fallback: ReactNode; large?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (path) {
      displayUrl(path)
        .then((u) => alive && setUrl(u))
        .catch(() => alive && setUrl(null));
    }
    return () => {
      alive = false;
    };
  }, [path]);

  return <div className={`thumb ${large ? 'lg' : ''}`}>{url ? <img src={url} alt="" onError={() => setUrl(null)} /> : fallback}</div>;
}

export function useLocalImage(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (path) {
      displayUrl(path)
        .then((u) => alive && setUrl(u))
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [path]);
  return url;
}
