import {
  CompensationRequestSchema,
  ExternalOrderIdParamSchema,
} from '../../../src/domain/schemas/compensation.schema';

describe('CompensationRequestSchema (Zod .strict())', () => {
  const validBasePayload = {
    external_order_id: 'ORD-1042',
    amount_customer_cop: 500,
    customer: {
      first_name: 'Juan',
      last_name: 'Pérez',
      email: 'juan@correo.com',
    },
  };

  it('accepts valid payload and applies defaults bonos_quantity=1 and certificate_language="es"', () => {
    const result = CompensationRequestSchema.safeParse(validBasePayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.bonos_quantity).toBe(1);
      expect(result.data.certificate_language).toBe('es');
      expect(result.data.customer.country).toBeUndefined();
    }
  });

  it('normalizes optional country to uppercase ISO-3166-1 alpha-2 and accepts English certificates', () => {
    const result = CompensationRequestSchema.safeParse({
      ...validBasePayload,
      bonos_quantity: 3,
      certificate_language: 'en',
      customer: {
        ...validBasePayload.customer,
        country: 'co',
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.bonos_quantity).toBe(3);
      expect(result.data.certificate_language).toBe('en');
      expect(result.data.customer.country).toBe('CO');
    }
  });

  it('rejects unknown root fields such as items, sku, or cost_merchant_cop', () => {
    const withItems = CompensationRequestSchema.safeParse({
      ...validBasePayload,
      items: [{ sku: 'SKU-1' }],
    });
    expect(withItems.success).toBe(false);

    const withServerCost = CompensationRequestSchema.safeParse({
      ...validBasePayload,
      cost_merchant_cop: 100,
    });
    expect(withServerCost.success).toBe(false);
  });

  it('rejects unknown nested fields inside customer object', () => {
    const withExtraCustomer = CompensationRequestSchema.safeParse({
      ...validBasePayload,
      customer: {
        ...validBasePayload.customer,
        phone: '+573001112233',
      },
    });
    expect(withExtraCustomer.success).toBe(false);
  });

  it('rejects invalid numeric amounts (<= 0 or float), bonos_quantity < 1, invalid email, or unsupported language', () => {
    expect(
      CompensationRequestSchema.safeParse({ ...validBasePayload, amount_customer_cop: 0 }).success,
    ).toBe(false);
    expect(
      CompensationRequestSchema.safeParse({ ...validBasePayload, amount_customer_cop: -500 })
        .success,
    ).toBe(false);
    expect(
      CompensationRequestSchema.safeParse({ ...validBasePayload, amount_customer_cop: 500.5 })
        .success,
    ).toBe(false);
    expect(
      CompensationRequestSchema.safeParse({ ...validBasePayload, bonos_quantity: 0 }).success,
    ).toBe(false);
    expect(
      CompensationRequestSchema.safeParse({ ...validBasePayload, certificate_language: 'fr' })
        .success,
    ).toBe(false);
    expect(
      CompensationRequestSchema.safeParse({
        ...validBasePayload,
        customer: { ...validBasePayload.customer, email: 'not-an-email' },
      }).success,
    ).toBe(false);
  });

  it('validates external_order_id path param strictly', () => {
    expect(ExternalOrderIdParamSchema.safeParse({ external_order_id: 'ORD-1042' }).success).toBe(
      true,
    );
    expect(ExternalOrderIdParamSchema.safeParse({ external_order_id: '   ' }).success).toBe(false);
    expect(
      ExternalOrderIdParamSchema.safeParse({ external_order_id: 'ORD-1', extra: 'no' }).success,
    ).toBe(false);
  });
});
