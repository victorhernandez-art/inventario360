import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'green' | 'danger' | 'danger-soft';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  block?: boolean;
  small?: boolean;
  icon?: ReactNode;
  loading?: boolean;
}

const VARIANT_CLASS: Record<Variant, string> = {
  primary: '',
  secondary: 'secondary',
  ghost: 'ghost',
  outline: 'outline',
  green: 'green',
  danger: 'danger',
  'danger-soft': 'danger-soft',
};

export function Button({ variant = 'primary', block, small, icon, loading, children, className = '', disabled, type = 'button', ...rest }: ButtonProps) {
  const cls = ['btn', VARIANT_CLASS[variant], block ? 'block' : '', small ? 'small' : '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || loading} {...rest}>
      {loading ? <span className="spinner" style={{ width: 20, height: 20, margin: 0, borderWidth: 3 }} /> : icon}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  flat?: boolean;
}

export function IconButton({ label, flat, children, className = '', type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} title={label} className={`icon-btn ${flat ? 'flat' : ''} ${className}`} {...rest}>
      {children}
    </button>
  );
}
