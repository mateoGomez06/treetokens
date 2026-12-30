import {
  formatCo2,
  formatCop,
  formatDateTime,
  formatDecimal,
  formatInt,
  maskEmail,
} from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { toOrderFilters } from '@/server/queries/order-filters';

const NOW = new Date('2026-12-30T15:00:00Z');

describe('format', () => {
  it('writes numbers as in Colombia', () => {
    expect(formatInt(1234567)).toBe('1.234.567');
    expect(formatCop(1000)).toBe('$1.000');
    expect(formatCop(-1000)).toBe('-$1.000');
    expect(formatDecimal(4012.356)).toBe('4.012,36');
  });

  it('writes kilograms, and tons from 1,000 kg', () => {
    expect(formatCo2(999.5)).toBe('999,5 kg');
    expect(formatCo2(12_500)).toBe('12,5 t');
  });

  it('shows the time of Colombia', () => {
    expect(formatDateTime(new Date('2027-01-01T04:30:00Z'))).toBe('31 dic 2026, 23:30');
  });

  it('hides most of the email', () => {
    expect(maskEmail('maria.gomez@example.com')).toBe('m•••@example.com');
    expect(maskEmail('sin-arroba')).toBe('•••');
  });
});

describe('address of a view', () => {
  it('keeps the known filters only', () => {
    const params = readParams({ mes: '2026-11', texto: 'ana@example.com', estado: ['a', 'b'] });

    expect(params).toEqual({ mes: '2026-11' });
    expect(panelHref('/compensaciones', params)).toBe('/compensaciones?mes=2026-11');
    expect(panelHref('/', { mes: '', ambiente: undefined })).toBe('/');
  });
});

describe('filters of the orders', () => {
  it('start with the real orders of the current month', () => {
    expect(toOrderFilters({}, NOW)).toEqual({
      month: { year: 2026, month: 12 },
      isTest: false,
      group: null,
      merchantCode: null,
      after: null,
    });
  });

  it('read a valid address', () => {
    const filters = toOrderFilters(
      { mes: '2026-10', ambiente: 'prueba', estado: 'error', comercio: 'tienda-demo' },
      NOW,
    );

    expect(filters).toEqual({
      month: { year: 2026, month: 10 },
      isTest: true,
      group: 'error',
      merchantCode: 'tienda-demo',
      after: null,
    });
  });

  it('ignore a future month and a merchant code that cannot exist', () => {
    const filters = toOrderFilters({ mes: '2027-01', comercio: 'a\u0000b' }, NOW);

    expect(filters.month).toEqual({ year: 2026, month: 12 });
    expect(filters.merchantCode).toBeNull();
  });
});
