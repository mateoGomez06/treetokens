import { describeError, sanitizeErrorDetail } from '../../../src/domain/error-detail';

describe('error detail', () => {
  it('removes emails, NUL characters and excess length', () => {
    const detail = sanitizeErrorDetail(`{"email":["maria.gomez@example.com"]}\u0000${'x'.repeat(900)}`);
    expect(detail).toContain('{"email":["[email]"]}x');
    expect(detail).toHaveLength(500);
  });

  it('describes any thrown value', () => {
    expect(describeError(new Error('boom'))).toBe('boom');
    expect(describeError('plain')).toBe('plain');
    expect(describeError(Object.assign(new Error(''), { code: 'ECONNREFUSED' }))).toBe('ECONNREFUSED');
    expect(describeError(new TypeError(''))).toBe('TypeError');
  });
});
