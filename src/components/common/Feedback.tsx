import type { ReactNode } from 'react';

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Cargando" />;
}

interface EmptyProps {
  icon: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, text, action }: EmptyProps) {
  return (
    <div className="empty">
      <div className="art">{icon}</div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Banner({ tone, icon, children }: { tone: 'info' | 'warn' | 'error' | 'ok'; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={`banner ${tone}`}>
      {icon}
      <div style={{ flex: 1 }}>{children}</div>
    </div>
  );
}

export function Badge({ tone, children }: { tone: 'blue' | 'green' | 'orange' | 'red' | 'gray'; children: ReactNode }) {
  return <span className={`badge tone-${tone}`}>{children}</span>;
}

export function ErrorBox({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="empty">
      <h3>No se pudo cargar la información</h3>
      <p>Intenta de nuevo. Si el problema continúa, cierra y vuelve a abrir la aplicación.</p>
      {onRetry && (
        <button className="btn secondary" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  );
}
