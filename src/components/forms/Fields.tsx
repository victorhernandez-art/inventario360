import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useId } from 'react';

interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string | null;
  children: (id: string) => ReactNode;
}

function FieldShell({ label, hint, error, children }: FieldShellProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <span className="error">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
  trailing?: ReactNode;
}

export function TextField({ label, value, onChange, hint, error, trailing, ...rest }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(id) => (
        <div className="row" style={{ gap: 8 }}>
          <input id={id} className={`input ${error ? 'has-error' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
          {trailing}
        </div>
      )}
    </FieldShell>
  );
}

interface MoneyFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
}

/** Captura importes como texto; la conversión a centavos se hace con `parseMoney`. */
export function MoneyField({ label, value, onChange, hint, error, ...rest }: MoneyFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(id) => (
        <div className="input-group">
          <span className="prefix">$</span>
          <input
            id={id}
            inputMode="decimal"
            className={`input with-prefix ${error ? 'has-error' : ''}`}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
            placeholder="0.00"
            {...rest}
          />
        </div>
      )}
    </FieldShell>
  );
}

interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
}

export function NumberField({ label, value, onChange, hint, error, ...rest }: NumberFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(id) => (
        <input
          id={id}
          inputMode="decimal"
          className={`input ${error ? 'has-error' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
          {...rest}
        />
      )}
    </FieldShell>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  hint?: string;
  error?: string | null;
}

export function SelectField({ label, value, onChange, options, hint, error, ...rest }: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(id) => (
        <select id={id} className={`input ${error ? 'has-error' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  );
}

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
}

export function TextAreaField({ label, value, onChange, hint, error, ...rest }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(id) => <textarea id={id} className={`input ${error ? 'has-error' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />}
    </FieldShell>
  );
}

export function SwitchRow({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch-row">
      <div>
        <div className="bold">{label}</div>
        {description && <div className="muted small">{description}</div>}
      </div>
      <span className="switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span />
      </span>
    </label>
  );
}
