// Small building blocks the screens share: cards, headings, badges, notices, buttons, fields, key/value rows, chips and
// a stepper. Colours come from the theme's CSS variables (src/lib/theme.ts cssVars, src/theme/kit.css), so the same
// markup follows every theme in light and dark.
import type { CSSProperties, ReactNode } from 'react';
import { IonButton, IonIcon, IonInput, IonSpinner, IonTextarea } from '@ionic/react';
import { icon } from '../lib/icons';

export function Card({ children, tone, className = '', testId }: { children: ReactNode; tone?: 'surface'; className?: string; testId?: string }) {
  return <section className={`kit-card${tone === 'surface' ? ' kit-card--surface' : ''} ${className}`} data-testid={testId}>{children}</section>;
}

export const H1 = ({ children }: { children: ReactNode }) => <h1 className="kit-h1">{children}</h1>;
export const H2 = ({ children }: { children: ReactNode }) => <h2 className="kit-h2">{children}</h2>;
export const H3 = ({ children }: { children: ReactNode }) => <h3 className="kit-h3">{children}</h3>;
export const Muted = ({ children, small }: { children: ReactNode; small?: boolean }) => <p className={`kit-muted${small ? ' kit-small' : ''}`}>{children}</p>;
export const Body = ({ children }: { children: ReactNode }) => <p className="kit-body">{children}</p>;
export const Mono = ({ children }: { children: ReactNode }) => <code className="kit-mono">{children}</code>;

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'wait' | 'live' }) {
  return <span className={`kit-badge kit-badge--${tone}`}>{children}</span>;
}

/** A notice: info (the theme's soft tint) or error (red). */
export function Alert({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' }) {
  return <div className={`kit-alert kit-alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function Button({ title, onClick, variant = 'primary', small, busy, disabled, iconName, iconEnd, testId, label }: {
  title: string; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'onDark' | 'danger'; small?: boolean; busy?: boolean;
  disabled?: boolean; iconName?: string; iconEnd?: string; testId?: string; label?: string;
}) {
  const fill = variant === 'primary' || variant === 'danger' ? 'solid' : variant === 'ghost' ? 'clear' : 'outline';
  return (
    <IonButton
      className={`kit-button kit-button--${variant}`}
      expand={small ? undefined : 'block'}
      size={small ? 'small' : 'default'}
      fill={fill}
      // Solid buttons take Ionic's colour; outline and clear ones take the kit's link colour (src/theme/kit.css), which
      // stays readable on dark screens.
      color={variant === 'danger' ? 'danger' : variant === 'primary' ? 'primary' : undefined}
      disabled={disabled || busy}
      onClick={onClick}
      data-testid={testId}
      aria-label={label}
    >
      {busy ? <IonSpinner name="crescent" slot="start" /> : iconName ? <IonIcon icon={icon(iconName)} slot="start" aria-hidden="true" /> : null}
      {title}
      {iconEnd && !busy ? <IonIcon icon={icon(iconEnd)} slot="end" aria-hidden="true" /> : null}
    </IonButton>
  );
}

export function Field({ label, value, onChange, type = 'text', multiline, maxLength, autocomplete, inputMode, onEnter }: {
  label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'email' | 'password' | 'url' | 'number';
  multiline?: boolean; maxLength?: number; autocomplete?: 'name' | 'email' | 'off' | 'url'; inputMode?: 'text' | 'email' | 'numeric' | 'url';
  onEnter?: () => void;
}) {
  if (multiline) {
    return (
      <IonTextarea className="kit-field" mode="md" label={label} labelPlacement="stacked" fill="outline" value={value} maxlength={maxLength}
        autoGrow rows={3} onIonInput={(e) => onChange(String(e.detail.value ?? ''))} />
    );
  }
  return (
    // Ionic draws outlined fields in its Material style only: the same field on both platforms.
    <IonInput
      className="kit-field"
      mode="md"
      label={label}
      labelPlacement="stacked"
      fill="outline"
      type={type}
      value={value}
      maxlength={maxLength}
      autocomplete={autocomplete}
      inputmode={inputMode}
      autocapitalize={type === 'email' || type === 'url' || type === 'password' ? 'off' : 'words'}
      autocorrect="off"
      onIonInput={(e) => onChange(String(e.detail.value ?? ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onEnter) onEnter();
      }}
    />
  );
}

export function KeyValue({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="kit-kv">
      {rows.map(([k, v]) => (
        <div key={k} className="kit-kv__row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="kit-loading" role="status">
      <IonSpinner name="crescent" />
      <span>{text}</span>
    </div>
  );
}

/** A day, a time or a session to pick. */
export function Chip({ label, sub, selected, disabled, strike, onClick, ariaLabel, style }: {
  label: string; sub?: string; selected?: boolean; disabled?: boolean; strike?: boolean; onClick?: () => void; ariaLabel?: string; style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      className={`kit-chip${selected ? ' kit-chip--on' : ''}${strike ? ' kit-chip--strike' : ''}`}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={ariaLabel}
      onClick={onClick}
      style={style}
    >
      {sub ? <span className="kit-chip__sub">{sub}</span> : null}
      <span>{label}</span>
    </button>
  );
}

export function Stepper({ label, value, display, step = 1, min, max, onChange }: {
  label: string; value: number; display?: string; step?: number; min: number; max: number; onChange: (v: number) => void;
}) {
  return (
    <div className="kit-stepper">
      <span className="kit-stepper__label">{label}</span>
      <div className="kit-stepper__controls">
        <button type="button" aria-label={`${label}: less`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
        <span className="kit-stepper__value" aria-live="polite">{display ?? value}</span>
        <button type="button" aria-label={`${label}: more`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
      </div>
    </div>
  );
}

/** A row in a list: title, subtitle and actions on the right (wrapping under on narrow screens). */
export function ListRow({ title, subtitle, children, onClick }: { title: string; subtitle?: string; children?: ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <div className="kit-row__text">
        <span className="kit-row__title">{title}</span>
        {subtitle ? <span className="kit-row__sub">{subtitle}</span> : null}
      </div>
      {children ? <div className="kit-row__actions">{children}</div> : null}
    </>
  );
  return onClick ? (
    <button type="button" className="kit-row kit-row--button" onClick={onClick}>{body}<IonIcon icon={icon('chevron-right')} aria-hidden="true" /></button>
  ) : (
    <div className="kit-row">{body}</div>
  );
}

export function Ico({ name, band }: { name: string; band?: boolean }) {
  return <span className={`kit-ico${band ? ' kit-ico--band' : ''}`}><IonIcon icon={icon(name)} aria-hidden="true" /></span>;
}
