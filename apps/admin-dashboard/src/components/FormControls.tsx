import type { InputHTMLAttributes, ReactNode } from 'react';

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}

export function TextField({ id, label, hint, ...input }: TextFieldProps) {
  const hintId = `${id}-ayuda`;
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold text-ink-secondary" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={hint === undefined ? undefined : hintId}
        className="h-11 w-full rounded-xl border border-slate-300 bg-canvas px-3.5 text-sm transition-colors focus:border-forest focus:bg-white focus:outline-none focus:ring-2 focus:ring-mint-soft"
        id={id}
        name={id}
        {...input}
      />
      {hint !== undefined && (
        <p className="mt-1.5 text-xs text-ink-secondary" id={hintId}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({
  children,
  pending,
}: {
  readonly children: ReactNode;
  readonly pending: boolean;
}) {
  return (
    <button
      className="h-11 w-full rounded-full bg-forest text-sm font-semibold text-white transition-colors hover:bg-forest-dark disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  disabled = false,
  onClick,
}: {
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      className="h-11 rounded-full border border-slate-300 bg-white px-5 text-sm font-semibold transition-colors hover:bg-surface-hover disabled:opacity-60"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

export function FormError({ children }: { readonly children: ReactNode }) {
  return (
    <p className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink" role="alert">
      {children}
    </p>
  );
}

export function FormNotice({ children }: { readonly children: ReactNode }) {
  return (
    <div className="rounded-xl bg-mint px-3.5 py-3 text-sm text-mint-ink" role="status">
      {children}
    </div>
  );
}
