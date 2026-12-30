import Fastify, { type FastifyInstance } from 'fastify';

import { registerHealthRoute } from './routes/health.route';

export interface BuildServerDeps {
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  readonly checkDatabase: () => Promise<boolean>;
}

/**
 * The service is private: in the cloud only Pub/Sub, Cloud Scheduler and the admin panel can
 * invoke it (role run.invoker), and Google checks their identity before the request gets here.
 */
export function buildServer(deps: BuildServerDeps): FastifyInstance {
  const app = Fastify({
    logger: {
      level: deps.logLevel,
      redact: { paths: ['req.headers.authorization'], censor: '[REDACTED]' },
    },
  });

  // An unreadable notice must reach its handler to be stored in contingency. Rejecting it
  // here would only make Pub/Sub deliver it again.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string' }, (_request, body: string, done) => {
    try {
      done(null, JSON.parse(body));
    } catch {
      done(null, body);
    }
  });

  registerHealthRoute(app, { checkDatabase: deps.checkDatabase });
  return app;
}
