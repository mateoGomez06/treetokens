import { canonicalJson, computePayloadHash } from '../../../src/domain/crypto/canonical-json';

describe('canonical-json & computePayloadHash', () => {
  it('produces identical canonical JSON regardless of object key ordering', () => {
    const payloadA = {
      external_order_id: 'ORD-1042',
      amount_customer_cop: 500,
      bonos_quantity: 1,
      certificate_language: 'es',
      customer: {
        first_name: 'Juan',
        last_name: 'Pérez',
        email: 'juan@correo.com',
        country: 'CO',
      },
    };

    const payloadB = {
      customer: {
        country: 'CO',
        email: 'juan@correo.com',
        last_name: 'Pérez',
        first_name: 'Juan',
      },
      certificate_language: 'es',
      bonos_quantity: 1,
      amount_customer_cop: 500,
      external_order_id: 'ORD-1042',
    };

    expect(canonicalJson(payloadA)).toBe(canonicalJson(payloadB));
    expect(computePayloadHash(payloadA)).toBe(computePayloadHash(payloadB));
    expect(computePayloadHash(payloadA)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produces distinct SHA-256 hashes when any value changes', () => {
    const base = {
      external_order_id: 'ORD-1042',
      amount_customer_cop: 500,
      bonos_quantity: 1,
      certificate_language: 'es',
      customer: {
        first_name: 'Juan',
        last_name: 'Pérez',
        email: 'juan@correo.com',
      },
    };

    const alteredAmount = { ...base, amount_customer_cop: 600 };
    const alteredEmail = {
      ...base,
      customer: { ...base.customer, email: 'other@correo.com' },
    };

    expect(computePayloadHash(base)).not.toBe(computePayloadHash(alteredAmount));
    expect(computePayloadHash(base)).not.toBe(computePayloadHash(alteredEmail));
  });

  it('handles arrays, null values, and omits undefined properties deterministically', () => {
    const withUndefined = {
      b: [2, { z: 1, a: 2 }, null],
      a: 1,
      optional: undefined,
    };
    const withoutUndefined = {
      a: 1,
      b: [2, { a: 2, z: 1 }, null],
    };

    expect(canonicalJson(withUndefined)).toBe('{"a":1,"b":[2,{"a":2,"z":1},null]}');
    expect(computePayloadHash(withUndefined)).toBe(computePayloadHash(withoutUndefined));
  });
});
