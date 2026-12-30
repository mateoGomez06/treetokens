import { parseNotice } from '../../domain/schemas/event.schema';
import type { CompensationRepository } from '../ports/compensation.repository';
import type { DlqEventRepository } from '../ports/dlq-event.repository';
import type { Logger } from '../ports/logger';
import { recordInvalidNotice } from './handle-notice.use-case';

export interface HandleDeadLetterDeps {
  readonly repository: CompensationRepository;
  readonly dlqEvents: DlqEventRepository;
  readonly logger: Logger;
}

/**
 * Notices Pub/Sub gave up on, for example because the worker was down. An order that
 * exists needs no contingency event: the sweep will process it.
 */
export class HandleDeadLetterUseCase {
  private readonly deps: HandleDeadLetterDeps;

  public constructor(deps: HandleDeadLetterDeps) {
    this.deps = deps;
  }

  public async execute(body: unknown): Promise<void> {
    const notice = parseNotice(body);
    if (!notice.ok) {
      await recordInvalidNotice(this.deps, body, notice, notice.reason);
      return;
    }
    if (!(await this.deps.repository.exists(notice.event.compensation_id))) {
      await recordInvalidNotice(this.deps, body, notice, 'The compensation does not exist');
    }
  }
}
