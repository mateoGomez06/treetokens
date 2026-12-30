import type { CertificateLanguage } from '../../domain/entities/compensation';
import { escapeHtml } from '../../domain/html-escape';

export interface CertificateEmailInput {
  readonly customerFirstName: string;
  readonly customerLastName: string;
  readonly kgCo2: number;
  readonly certificateUrl: string;
  readonly language: CertificateLanguage;
}

export interface CertificateEmailContent {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

interface Copy {
  readonly locale: string;
  readonly subject: string;
  readonly greeting: (name: string) => string;
  readonly body: (kg: string) => string;
  readonly button: string;
  readonly linkHint: string;
  readonly closing: string;
}

const COPY: Readonly<Record<CertificateLanguage, Copy>> = {
  es: {
    locale: 'es-CO',
    subject: 'Tu certificado de compensación de carbono',
    greeting: (name) => `Hola, ${name}:`,
    body: (kg) =>
      `Con tu compra compensaste ${kg} kg de CO₂. Gracias por apoyar a Saving The Amazon.`,
    button: 'Ver mi certificado',
    linkHint: 'Si el botón no funciona, copia este enlace en tu navegador:',
    closing: 'Saving The Amazon',
  },
  en: {
    locale: 'en-US',
    subject: 'Your carbon offset certificate',
    greeting: (name) => `Hi ${name},`,
    body: (kg) =>
      `Your purchase offset ${kg} kg of CO₂. Thank you for supporting Saving The Amazon.`,
    button: 'View my certificate',
    linkHint: 'If the button does not work, copy this link into your browser:',
    closing: 'Saving The Amazon',
  },
};

/** This phase only runs in preproduction, so every subject says that it is a test. */
const SUBJECT_PREFIX = '[PRUEBA]';

export function buildCertificateEmail(input: CertificateEmailInput): CertificateEmailContent {
  const copy = COPY[input.language];
  const name = `${input.customerFirstName} ${input.customerLastName}`.trim();
  const kg = new Intl.NumberFormat(copy.locale).format(input.kgCo2);
  const safeUrl = escapeHtml(input.certificateUrl);

  const html = `<!DOCTYPE html>
<html lang="${input.language}">
  <body style="margin:0;padding:24px;background:#f4f6f4;font-family:Arial,Helvetica,sans-serif;color:#1d2b22;">
    <div style="max-width:560px;margin:0 auto;padding:32px;background:#ffffff;border-radius:8px;">
      <p style="margin:0 0 16px;font-size:16px;">${escapeHtml(copy.greeting(name))}</p>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.5;">${escapeHtml(copy.body(kg))}</p>
      <p style="margin:0 0 24px;">
        <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background:#1f6b3f;color:#ffffff;text-decoration:none;border-radius:6px;font-size:16px;">${escapeHtml(copy.button)}</a>
      </p>
      <p style="margin:0 0 24px;font-size:13px;line-height:1.5;color:#55635a;">${escapeHtml(copy.linkHint)}<br><span style="word-break:break-all;">${safeUrl}</span></p>
      <p style="margin:0;font-size:14px;">${escapeHtml(copy.closing)}</p>
    </div>
  </body>
</html>`;

  const text = [
    copy.greeting(name),
    copy.body(kg),
    `${copy.button}: ${input.certificateUrl}`,
    copy.closing,
  ].join('\n\n');

  return { subject: `${SUBJECT_PREFIX} ${copy.subject}`, html, text };
}
