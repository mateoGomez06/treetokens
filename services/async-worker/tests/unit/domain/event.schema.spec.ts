import { parseNotice } from '../../../src/domain/schemas/event.schema';

const event = {
  compensation_id: '0198f7a0-0000-7000-8000-000000000001',
  merchant_id: '0198f7a0-0000-7000-8000-000000000002',
  is_test: false,
  external_order_id: 'ORD-1042',
};

const encode = (value: unknown): string =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64');

describe('parseNotice', () => {
  it('reads the event inside a Pub/Sub envelope and ignores the fields Google adds', () => {
    const notice = parseNotice({
      message: { data: encode(event), messageId: '7', message_id: '7', attributes: { a: 'b' } },
      subscription: 'projects/p/subscriptions/s',
      deliveryAttempt: 2,
    });
    expect(notice).toEqual({ ok: true, messageId: '7', event });
  });

  it('keeps the message id of an unreadable event', () => {
    const notice = parseNotice({ message: { data: encode('not json'), messageId: '7' } });
    expect(notice).toMatchObject({ ok: false, messageId: '7' });
  });

  it.each([
    ['a plain string', 'hello'],
    ['no body', undefined],
    ['an envelope without data', { message: {} }],
    ['an unknown field in the event', { message: { data: encode({ ...event, extra: 1 }) } }],
    ['an invalid id', { message: { data: encode({ ...event, compensation_id: '1' }) } }],
  ])('rejects %s', (_name, body) => {
    expect(parseNotice(body)).toMatchObject({ ok: false, messageId: null });
  });
});
