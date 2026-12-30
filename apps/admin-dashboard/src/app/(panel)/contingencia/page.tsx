import type { Metadata } from 'next';

import { FailureBoard } from '@/components/FailureBoard';
import { PageLinks, StatusTabs } from '@/components/ListNavigation';
import { formatInt } from '@/lib/format';
import { readParams } from '@/lib/panel-url';
import { loadFailureList } from '@/server/queries/failures.query';

export const metadata: Metadata = { title: 'Contingencia' };

const PATH = '/contingencia';

const EMPTY_TEXTS = {
  pendientes: 'No hay órdenes por resolver.',
  resueltos: 'Todavía no se ha resuelto ninguna.',
  todos: 'Ninguna orden ha fallado.',
} as const;

export default async function FailuresPage({ searchParams }: PageProps<'/contingencia'>) {
  const params = readParams(await searchParams);
  const { view, isFirstPage, pending, page } = await loadFailureList(params);

  return (
    <>
      <header>
        <h1 className="font-headline text-[22px] font-bold tracking-tight">Contingencia</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Órdenes que el sistema no pudo terminar solo y necesitan a una persona.
        </p>
      </header>
      <FailureBoard
        emptyText={EMPTY_TEXTS[view]}
        failures={page.failures}
        pageLinks={
          <PageLinks isFirstPage={isFirstPage} next={page.next} params={params} path={PATH} />
        }
        params={params}
        retryableCount={pending.retryable}
        tabs={
          <StatusTabs
            params={params}
            path={PATH}
            tabs={[
              {
                estado: undefined,
                label: `Por resolver (${formatInt(pending.total)})`,
                isActive: view === 'pendientes',
              },
              { estado: 'resueltos', label: 'Resueltas', isActive: view === 'resueltos' },
              { estado: 'todos', label: 'Todas', isActive: view === 'todos' },
            ]}
          />
        }
      />
    </>
  );
}
