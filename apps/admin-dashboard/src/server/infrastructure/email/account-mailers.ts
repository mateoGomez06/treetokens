import type { AccountMailer } from '../../application/ports/account-mailer';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 15_000;

const SUBJECT = 'Crea tu contraseña del panel de Treetokens';

type PasswordLinkMessage = Parameters<AccountMailer['sendPasswordLink']>[0];

export interface BrevoAccountMailerOptions {
  readonly apiKey: string;
  readonly sender: { readonly name: string; readonly email: string };
  readonly fetchFn?: typeof fetch;
}

/** `url` is built by the panel with a base64url code, so it has nothing to escape. */
function buildHtml(url: string): string {
  return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f4f6f4;font-family:Arial,Helvetica,sans-serif;color:#1d2b22;">
    <div style="max-width:560px;margin:0 auto;padding:32px;background:#ffffff;border-radius:8px;">
      <p style="margin:0 0 16px;font-size:16px;">Hola:</p>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.5;">Usa este botón para crear tu contraseña del panel de Treetokens. Sirve una sola vez y vence en 24 horas.</p>
      <p style="margin:0 0 24px;">
        <a href="${url}" style="display:inline-block;padding:12px 24px;background:#1f6b3f;color:#ffffff;text-decoration:none;border-radius:6px;font-size:16px;">Crear mi contraseña</a>
      </p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#55635a;">Si no lo pediste, ignora este correo: tu contraseña sigue igual.</p>
    </div>
  </body>
</html>`;
}

export class BrevoAccountMailer implements AccountMailer {
  public constructor(private readonly options: BrevoAccountMailerOptions) {}

  public async sendPasswordLink({ to, url }: PasswordLinkMessage): Promise<void> {
    const response = await (this.options.fetchFn ?? fetch)(BREVO_URL, {
      method: 'POST',
      headers: {
        'api-key': this.options.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: this.options.sender,
        to: [{ email: to }],
        subject: SUBJECT,
        htmlContent: buildHtml(url),
        textContent: `Crea tu contraseña del panel de Treetokens (sirve una sola vez y vence en 24 horas):\n\n${url}\n\nSi no lo pediste, ignora este correo.`,
        tags: ['treetokens-panel-access'],
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Brevo respondió ${response.status} al enviar un enlace de contraseña`);
    }
  }
}

/** Local work: the developer opens the link from the console. The settings forbid it elsewhere. */
export class ConsoleAccountMailer implements AccountMailer {
  public async sendPasswordLink({ url }: PasswordLinkMessage): Promise<void> {
    console.info(`\nEnlace para crear la contraseña (correo simulado):\n${url}\n`);
  }
}
