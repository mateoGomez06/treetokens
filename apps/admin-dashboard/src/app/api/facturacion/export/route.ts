import type { NextRequest } from 'next/server';

import { readParams } from '@/lib/panel-url';
import { exportMovements } from '@/server/queries/billing.query';

function explain(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const params = readParams(Object.fromEntries(request.nextUrl.searchParams));
    const file = await exportMovements(params);
    if (file === null) {
      return explain('Tu sesión se cerró. Entra al panel y descarga el archivo de nuevo.', 401);
    }
    return new Response(file.content, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${file.fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    console.error(
      'Falló la descarga de movimientos:',
      error instanceof Error ? error.message : 'error desconocido',
    );
    return explain('No pudimos preparar el archivo. Intenta de nuevo en un momento.', 503);
  }
}
