import type { FastifyInstance } from 'fastify';

export interface HealthRouteDeps {
  readonly checkDatabase: () => Promise<boolean>;
}

export function registerHealthRoute(app: FastifyInstance, deps: HealthRouteDeps): void {
  app.get('/health', async (_request, reply) => {
    const isHealthy = await deps.checkDatabase();
    return reply.code(isHealthy ? 200 : 503).send({
      status: isHealthy ? 'ok' : 'degraded',
      database: isHealthy ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });
}
