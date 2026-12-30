import { findPasswordProblem } from '@/server/domain/access-policy';
import { toCertificate } from '@/server/domain/certificate';
import { toFailureCause } from '@/server/domain/failure-cause';
import { describeStep, parseFailureView } from '@/server/domain/failure-state';
import {
  addMonths,
  currentMonth,
  formatMonthKey,
  formatMonthName,
  listMonths,
  parseMonth,
  toUtcRange,
} from '@/server/domain/month';
import { parseOrderGroup } from '@/server/domain/order-state';
import { encodeCursor, parseCursor } from '@/server/domain/page-cursor';
import { can, isStaffRole } from '@/server/domain/permissions';

describe('month', () => {
  it('follows the clock of Colombia', () => {
    expect(currentMonth(new Date('2027-01-01T04:59:59Z'))).toEqual({ year: 2026, month: 12 });
    expect(currentMonth(new Date('2027-01-01T05:00:00Z'))).toEqual({ year: 2027, month: 1 });
  });

  it('covers from midnight of day 1 to midnight of the next day 1', () => {
    expect(toUtcRange({ year: 2026, month: 12 })).toEqual({
      from: new Date('2026-12-01T05:00:00Z'),
      to: new Date('2027-01-01T05:00:00Z'),
    });
  });

  it.each([undefined, '', '2026-13', '2026-1', '0001-01', 'diciembre'])(
    'rejects %s in the address',
    (value) => expect(parseMonth(value)).toBeNull(),
  );

  it('crosses the year in both directions', () => {
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
  });

  it('lists the months with data, newest first', () => {
    const months = listMonths({ year: 2026, month: 11 }, { year: 2027, month: 1 });

    expect(months.map(formatMonthKey)).toEqual(['2027-01', '2026-12', '2026-11']);
    expect(months.map(formatMonthName)).toEqual([
      'Enero 2027',
      'Diciembre 2026',
      'Noviembre 2026',
    ]);
  });
});

describe('password rules', () => {
  const email = 'ana@example.com';

  it('accept a long phrase', () => {
    expect(findPasswordProblem('una frase larga', email)).toBeNull();
  });

  it.each([
    ['short', 'corta', /12 caracteres/],
    ['longer than bcrypt can read', 'ñandú '.repeat(12), /demasiado larga/],
    ['repeated', 'aaaaaaaaaaaaaaa', /distintos/],
    ['made with the email', 'ANA@example.com-2026', /tu correo/],
  ])('reject one that is %s', (_case, password, reason) => {
    expect(findPasswordProblem(password, email)).toMatch(reason);
  });
});

describe('certificate', () => {
  it('opens only https links', () => {
    expect(toCertificate('https://ct.example.com/a.pdf', false)).toEqual({
      kind: 'AVAILABLE',
      url: 'https://ct.example.com/a.pdf',
    });
    expect(toCertificate('javascript:alert(1)', false).kind).toBe('NOT_READY');
    expect(toCertificate('no es un enlace', false).kind).toBe('NOT_READY');
    expect(toCertificate(null, false).kind).toBe('NOT_READY');
  });

  it('marks the simulated ones instead of linking to nowhere', () => {
    expect(toCertificate('https://certificados.invalid/a.pdf', false).kind).toBe('SIMULATED');
    expect(toCertificate(null, true).kind).toBe('SIMULATED');
  });
});

describe('failure cause', () => {
  it.each([
    ['PURCHASE_OUTCOME_UNKNOWN: timeout', /No se sabe si el bono se compró/],
    ['CLIMATETRADE_HTTP_500: x', /ClimateTrade rechazó/],
    ['BREVO_HTTP_401', /el correo no salió/],
    ['ALGO_NUEVO', /no reconocido/],
    ['texto suelto', /no reconocido/],
  ])('explains %s', (error, text) => {
    expect(toFailureCause(error).text).toMatch(text);
  });

  it('leaves out the detail, which can hold data of the provider', () => {
    expect(JSON.stringify(toFailureCause('BREVO_HTTP_400: ana@example.com'))).not.toContain('ana');
  });
});

describe('failures waiting for a person', () => {
  it.each([
    [undefined, 'pendientes'],
    ['inventado', 'pendientes'],
    ['resueltos', 'resueltos'],
    ['todos', 'todos'],
  ])("the address '%s' shows %s", (value, view) => {
    expect(parseFailureView(value)).toBe(view);
  });

  it.each([
    ['PURCHASE', 'Compra del bono'],
    ['EMAIL', 'Envío del correo'],
    [null, 'Lectura del aviso'],
  ])('names the step %s', (step, name) => {
    expect(describeStep(step)).toBe(name);
  });
});

describe('page cursor', () => {
  const cursor = {
    createdAt: '2026-12-10T15:00:00.123456Z',
    id: '01900000-0000-7000-8000-000000000000',
  };

  it('survives the trip through the address', () => {
    expect(parseCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it.each([undefined, '', "'; DROP TABLE users", `2026-99-10T15:00:00.123456Z_${cursor.id}`])(
    'rejects %s',
    (value) => expect(parseCursor(value)).toBeNull(),
  );
});

describe('permissions', () => {
  it('only know the STA roles', () => {
    expect(['SUPERADMIN', 'STA_OPERATOR', 'MERCHANT_ADMIN', 'MERCHANT_VIEWER'].filter(isStaffRole))
      .toEqual(['SUPERADMIN', 'STA_OPERATOR']);
    expect(can('STA_OPERATOR', 'orders.view')).toBe(true);
  });

  it('ignore an unknown order group', () => {
    expect(parseOrderGroup('error')).toBe('error');
    expect(parseOrderGroup('otro')).toBeNull();
  });
});
