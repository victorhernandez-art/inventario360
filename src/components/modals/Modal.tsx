import { useCallback, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useBackHandler } from '../../hooks/useBackHandler';
import { Button } from '../common/Button';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  center?: boolean;
}

/** Hoja inferior (o diálogo centrado) con cierre mediante el botón "atrás" de Android. */
export function Modal({ title, onClose, children, footer, center }: ModalProps) {
  useBackHandler(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${center ? 'center' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn flat" aria-label="Cerrar" onClick={onClose}>
            <X size={22} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

/** Devuelve `confirm()` (promesa) y el elemento del diálogo que debe renderizarse en la pantalla. */
export function useConfirm(): [(opts: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setOpts(o);
      }),
    [],
  );

  const close = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOpts(null);
  };

  const element = opts ? (
    <Modal
      title={opts.title}
      center
      onClose={() => close(false)}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            {opts.cancelLabel ?? 'Cancelar'}
          </Button>
          <Button variant={opts.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
            {opts.confirmLabel ?? 'Aceptar'}
          </Button>
        </>
      }
    >
      <div className="muted" style={{ lineHeight: 1.5 }}>
        {opts.message}
      </div>
    </Modal>
  ) : null;

  return [confirm, element];
}
