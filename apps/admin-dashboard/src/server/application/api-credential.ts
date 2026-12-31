import { randomBytes } from 'node:crypto';

const KEY_BYTES = 12;
const SECRET_BYTES = 32;
const MAX_CODE_LENGTH = 10;

/** What a shop needs to send orders. The secret exists only here and in the shop. */
export interface ApiCredential {
  readonly apiKey: string;
  readonly secret: string;
  readonly isTest: boolean;
}

/** The code only helps a person to recognize the key: what makes it unique is random. */
export function createApiCredential(merchantCode: string, isTest: boolean): ApiCredential {
  const kind = isTest ? 'test' : 'live';
  const name = merchantCode.replace(/[^a-z0-9]/gi, '').slice(0, MAX_CODE_LENGTH);
  return {
    apiKey: `sta_${kind}_${name}_${randomBytes(KEY_BYTES).toString('hex')}`,
    secret: `sk_${kind}_${randomBytes(SECRET_BYTES).toString('hex')}`,
    isTest,
  };
}
