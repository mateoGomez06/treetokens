import type { FastifyInstance } from 'fastify';

export interface HealthRouteDeps {
  readonly checkDatabase: () => Promise<boolean>;
}

export function registerHealthRoute(app: FastifyInstance, deps: HealthRouteDeps): void {
  app.get('/health', async (_request, reply) => {
    const isHealthy = await deps.checkDatabase();
    const timestamp = new Date().toISOString();

    if (isHealthy) {
      return reply.code(200).send({
        status: 'ok',
        database: 'connected',
        timestamp,
      });
    }

    return reply.code(503).send({
      status: 'degraded',
      database: 'disconnected',
      timestamp,
    });
  });
}
