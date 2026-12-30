/** The panel only runs in preproduction for now, and people must always see it. */
export function StageBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-2.5 py-1 text-xs font-semibold text-amber-ink">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
      Preproducción
    </span>
  );
}
