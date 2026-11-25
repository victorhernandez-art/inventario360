import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

type Tone = 'blue' | 'green' | 'orange' | 'red' | 'gray';

export function StatCard({ icon, label, value, tone = 'blue', to }: { icon: ReactNode; label: string; value: string; tone?: Tone; to?: string }) {
  const body = (
    <>
      <div className={`ico tone-${tone}`}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <div className="label">{label}</div>
        <div className="value">{value}</div>
      </div>
    </>
  );
  return to ? (
    <Link to={to} className="stat" style={{ textDecoration: 'none', color: 'inherit' }}>
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}

export function QuickAction({ icon, label, tone = 'blue', to, onClick }: { icon: ReactNode; label: string; tone?: Tone; to?: string; onClick?: () => void }) {
  const body = (
    <>
      <div className={`ico tone-${tone}`}>{icon}</div>
      {label}
    </>
  );
  return to ? (
    <Link to={to}>{body}</Link>
  ) : (
    <button type="button" onClick={onClick}>
      {body}
    </button>
  );
}

export function KpiRow({ label, value, tone }: { label: string; value: ReactNode; tone?: Tone }) {
  return (
    <div className="kpi">
      <span className="muted">{label}</span>
      <span className="v" style={tone ? { color: `var(--${tone === 'blue' ? 'blue' : tone})` } : undefined}>
        {value}
      </span>
    </div>
  );
}
