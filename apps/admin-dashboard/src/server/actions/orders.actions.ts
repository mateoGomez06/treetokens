'use server';

import { z } from 'zod';

import type { OrderSummary } from '../application/ports/order.reader';
import { getContainer } from '../container';
import { requirePermission } from '../session';

const MAX_RESULTS = 50;

const SearchTextSchema = z
  .string()
  .trim()
  .min(3, 'Escribe al menos 3 caracteres.')
  .max(255, 'El texto es demasiado largo.');

export interface SearchState {
  /** Null while nothing has been searched. */
  readonly orders: readonly OrderSummary[] | null;
  readonly hasMore: boolean;
  readonly text: string;
  readonly error: string | null;
}

export async function searchOrders(_previous: SearchState, form: FormData): Promise<SearchState> {
  await requirePermission('orders.view');

  const input = SearchTextSchema.safeParse(form.get('texto'));
  if (!input.success) {
    const error = input.error.issues[0]?.message ?? 'Revisa el texto.';
    return { orders: null, hasMore: false, text: String(form.get('texto') ?? ''), error };
  }
  try {
    const page = await getContainer().orders.search(input.data, MAX_RESULTS);
    return { orders: page.orders, hasMore: page.next !== null, text: input.data, error: null };
  } catch (error: unknown) {
    // The text can be a buyer's email, so it is not logged.
    console.error('Falló la búsqueda de órdenes:', error instanceof Error ? error.message : error);
    return {
      orders: null,
      hasMore: false,
      text: input.data,
      error: 'No pudimos buscar. Intenta de nuevo.',
    };
  }
}
