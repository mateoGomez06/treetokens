import type { ReactNode } from 'react';

interface DetailCardProps {
  readonly title: string;
  readonly children: ReactNode;
}

/** Group of facts about one thing. Holds `DetailRow`. */
export function DetailCard({ title, children }: DetailCardProps) {
  return (
    <section className="rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card">
      <h2 className="mb-2 font-headline text-sm font-semibold">{title}</h2>
      <dl className="divide-y divide-slate-100 text-sm">{children}</dl>
    </section>
  );
}

interface DetailRowProps {
  readonly label: string;
  readonly children: ReactNode;
}

export function DetailRow({ label, children }: DetailRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-2">
      <dt className="shrink-0 text-ink-secondary">{label}</dt>
      <dd className="break-all text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

interface RawDataProps {
  readonly title: string;
  readonly data: unknown;
  readonly note?: string;
}

/** Closed by default: it only helps to investigate. */
export function RawData({ title, data, note }: RawDataProps) {
  return (
    <details className="rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card">
      <summary className="cursor-pointer font-headline text-sm font-semibold">{title}</summary>
      <pre className="mt-3 overflow-x-auto rounded-xl bg-graphite p-3 font-mono text-[11px] leading-relaxed text-emerald-200">
        {JSON.stringify(data, null, 2)}
      </pre>
      {note !== undefined && <p className="mt-2 text-xs text-ink-secondary">{note}</p>}
    </details>
  );
}
