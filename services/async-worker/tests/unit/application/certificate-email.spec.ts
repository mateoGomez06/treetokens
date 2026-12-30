import { buildCertificateEmail } from '../../../src/application/templates/certificate-email';

const input = {
  customerFirstName: 'María',
  customerLastName: 'Gómez',
  kgCo2: 1250,
  certificateUrl: 'https://certificates.mock.invalid/tx-1.pdf?a=1&b=2',
  language: 'es',
} as const;

describe('certificate email', () => {
  it('writes in Spanish with name, kg and certificate', () => {
    const email = buildCertificateEmail(input);
    expect(email.subject).toBe('[PRUEBA] Tu certificado de compensación de carbono');
    expect(email.html).toContain('Hola, María Gómez:');
    expect(email.html).toContain('1.250 kg de CO₂');
    expect(email.html).toContain('href="https://certificates.mock.invalid/tx-1.pdf?a=1&amp;b=2"');
    expect(email.text).toContain(input.certificateUrl);
  });

  it('writes in English', () => {
    const email = buildCertificateEmail({ ...input, language: 'en' });
    expect(email.subject).toBe('[PRUEBA] Your carbon offset certificate');
    expect(email.html).toContain('<html lang="en">');
    expect(email.html).toContain('1,250 kg of CO₂');
  });

  it('only lets the link break in the middle of a word', () => {
    const { html } = buildCertificateEmail(input);
    expect(html.match(/break-all/g)).toHaveLength(1);
    expect(html).toContain(
      '<span style="word-break:break-all;">https://certificates.mock.invalid/tx-1.pdf?a=1&amp;b=2</span>',
    );
  });

  it('shows code in the name as plain text', () => {
    const email = buildCertificateEmail({
      ...input,
      customerFirstName: '<script>alert(1)</script>',
      customerLastName: '"><img src=x onerror=alert(1)>',
    });
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<img');
    expect(email.subject).not.toContain('script');
  });
});
