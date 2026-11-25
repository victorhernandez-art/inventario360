import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Flashlight, Keyboard, Search, X } from 'lucide-react';
import { checkScanner, openAppSettings, startScanning, type ScanHandle } from '../../services/scanner/scannerService';
import type { CodeType } from '../../types';
import { useBackHandler } from '../../hooks/useBackHandler';
import { beepError, beepSuccess, primeAudio } from '../../utils/sound';
import { Banner } from '../common/Feedback';
import { Button } from '../common/Button';

interface Props {
  title: string;
  /** Devolver alse indica que el código no se pudo usar (suena el tono de error). */
  onCode: (code: string, type: CodeType) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
  children?: ReactNode;
}

type State = 'starting' | 'ready' | 'denied' | 'unsupported' | 'error';

/** Un mismo código solo se vuelve a leer si dejó de verse al menos este tiempo (evita sumar de más sin querer). */
const DUPLICATE_WINDOW_MS = 1200;

/** Cámara a pantalla completa con lectura continua de códigos y búsqueda manual como alternativa. */
export function ScannerOverlay({ title, onCode, onClose, children }: Props) {
  const [state, setState] = useState<State>('starting');
  const [manual, setManual] = useState('');
  const [showManual, setShowManual] = useState(false);
  const handle = useRef<ScanHandle | null>(null);
  const last = useRef({ code: '', at: 0 });
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  useBackHandler(onClose);

  useEffect(() => {
    let cancelled = false;
    primeAudio();
    (async () => {
      const availability = await checkScanner();
      if (cancelled) return;
      if (availability !== 'ready') {
        setState(availability);
        setShowManual(true);
        return;
      }
      try {
        const h = await startScanning((code, type) => {
          const now = Date.now();
          const repeated = code === last.current.code && now - last.current.at < DUPLICATE_WINDOW_MS;
          last.current = { code, at: now }; // mientras el código siga a la vista no se repite
          if (repeated) return;
          navigator.vibrate?.(60);
          void Promise.resolve(onCodeRef.current(code, type))
            .then((ok) => (ok === false ? beepError() : beepSuccess()))
            .catch(() => beepError());
        });
        if (cancelled) {
          await h.stop();
          return;
        }
        handle.current = h;
        document.documentElement.classList.add('scanner-active');
        document.body.classList.add('scanner-active');
        setState('ready');
      } catch {
        if (!cancelled) {
          setState('error');
          setShowManual(true);
        }
      }
    })();
    return () => {
      cancelled = true;
      document.documentElement.classList.remove('scanner-active');
      document.body.classList.remove('scanner-active');
      void handle.current?.stop();
      handle.current = null;
    };
  }, []);

  const submitManual = () => {
    const code = manual.trim();
    if (!code) return;
    setManual('');
    primeAudio();
    void Promise.resolve(onCodeRef.current(code, 'OTHER')).then((ok) => (ok === false ? beepError() : beepSuccess()));
  };

  const host = document.querySelector('.app-shell') ?? document.body;
  const unavailable = state !== 'ready' && state !== 'starting';

  return createPortal(
    <div
      className="scanner-overlay"
      style={unavailable ? { background: 'var(--bg)', pointerEvents: 'auto' } : state === 'starting' ? { background: '#0b1226', pointerEvents: 'auto' } : undefined}
    >
      <div className="scanner-top" style={unavailable ? { background: 'var(--blue)' } : undefined}>
        <strong style={{ flex: 1, fontSize: 18 }}>{title}</strong>
        {state === 'ready' && (
          <button className="icon-btn" aria-label="Linterna" onClick={() => void handle.current?.toggleTorch()}>
            <Flashlight size={22} />
          </button>
        )}
        <button className="icon-btn" aria-label="Cerrar escáner" onClick={onClose}>
          <X size={22} />
        </button>
      </div>

      {state === 'ready' && <div className="scanner-frame" />}
      {state === 'starting' && <div style={{ color: '#fff', textAlign: 'center' }}>Iniciando cámara…</div>}

      <div className="scanner-bottom" style={unavailable ? { background: 'transparent', color: 'var(--text)', flex: 1, justifyContent: 'flex-start' } : undefined}>
        {state === 'denied' && (
          <Banner tone="warn">
            No tienes permiso de cámara para INVENTARIO 360. Puedes activarlo en los ajustes del teléfono o escribir el código manualmente.
            <div className="mt">
              <Button small variant="secondary" onClick={() => void openAppSettings()}>
                Abrir ajustes
              </Button>
            </div>
          </Banner>
        )}
        {state === 'unsupported' && (
          <Banner tone="info">El escáner de cámara no está disponible en este dispositivo. Usa la búsqueda manual por código.</Banner>
        )}
        {state === 'error' && <Banner tone="error">No se pudo iniciar la cámara. Revisa los permisos o usa la búsqueda manual.</Banner>}

        {children}

        {showManual ? (
          <form
            className="row"
            style={{ marginTop: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              submitManual();
            }}
          >
            <input className="input grow" placeholder="Escribe el código" value={manual} onChange={(e) => setManual(e.target.value)} autoFocus={unavailable} />
            <Button type="submit" icon={<Search size={20} />} aria-label="Buscar código" />
          </form>
        ) : (
          <Button variant="outline" icon={<Keyboard size={20} />} onClick={() => setShowManual(true)} style={{ marginTop: 8 }}>
            Escribir código manualmente
          </Button>
        )}
      </div>
    </div>,
    host,
  );
}
