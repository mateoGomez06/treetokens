import { type ParsedNotice, parseNotice } from '../../domain/schemas/event.schema';
import { sanitizeErrorDetail } from '../../domain/error-detail';
import type { DlqEventRepository } from '../ports/dlq-event.repository';
import type { Logger } from '../ports/logger';
import type { ProcessCompensationUseCase } from './process-compensation.use-case';

export interface HandleNoticeDeps {
  readonly processCompensation: ProcessCompensationUseCase;
  readonly dlqEvents: DlqEventRepository;
  readonly logger: Logger;
}

/** The notice only says which order to look at: everything else is read from the database. */
export class HandleNoticeUseCase {
  private readonly deps: HandleNoticeDeps;

  public constructor(deps: HandleNoticeDeps) {
    this.deps = deps;
  }

  public async execute(body: unknown): Promise<void> {
    const notice = parseNotice(body);
    if (!notice.ok) {
      await recordInvalidNotice(this.deps, body, notice, notice.reason);
      return;
    }
    const outcome = await this.deps.processCompensation.execute(notice.event.compensation_id);
    if (outcome === 'NOT_FOUND') {
      await recordInvalidNotice(this.deps, body, notice, 'The compensation does not exist');
    }
  }
}

export async function recordInvalidNotice(
  deps: Pick<HandleNoticeDeps, 'dlqEvents' | 'logger'>,
  body: unknown,
  notice: ParsedNotice,
  reason: string,
): Promise<void> {
  await deps.dlqEvents.recordInvalidNotice({
    messageId: notice.messageId,
    rawBody: JSON.stringify(body) ?? '',
    reason: sanitizeErrorDetail(reason),
  });
  deps.logger.error({ message_id: notice.messageId }, 'Invalid notice sent to contingency');
}
