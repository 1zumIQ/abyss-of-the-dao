import { describe, expect, it } from 'vitest';

import { CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES, resolveCloudflareAccountCredentials } from './target';

type Name = typeof CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES[number];
type Slot = Readonly<{ value: string | undefined; valid: boolean }>;

// Every state one variable can be in, with distinctive values so a leak is visible.
const SLOTS: Readonly<Record<Name, Readonly<Record<string, readonly Slot[]>>>> = {
  CLOUDFLARE_ACCOUNT_ID: {
    environment: [
      { value: undefined, valid: false },
      { value: '', valid: false },
      { value: 'env-account-not-hex', valid: false },
      { value: 'e'.repeat(32), valid: true },
    ],
    file: [
      { value: undefined, valid: false },
      { value: '', valid: false },
      { value: 'file-account-not-hex', valid: false },
      { value: 'f'.repeat(32), valid: true },
    ],
  },
  CLOUDFLARE_API_TOKEN: {
    environment: [
      { value: undefined, valid: false },
      { value: '', valid: false },
      { value: 'env-token-secret-value', valid: true },
    ],
    file: [
      { value: undefined, valid: false },
      { value: '', valid: false },
      { value: 'file-token-secret-value', valid: true },
    ],
  },
};

function* combinations() {
  const [account, token] = CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES;
  for (const accountEnvironment of SLOTS[account].environment!) {
    for (const accountFile of SLOTS[account].file!) {
      for (const tokenEnvironment of SLOTS[token].environment!) {
        for (const tokenFile of SLOTS[token].file!) {
          for (const fileExists of [true, false]) {
            yield {
              environment: { [account]: accountEnvironment, [token]: tokenEnvironment } as Record<Name, Slot>,
              file: fileExists ? { [account]: accountFile, [token]: tokenFile } as Record<Name, Slot> : null,
            };
          }
        }
      }
    }
  }
}

const values = (slots: Record<Name, Slot>) => Object.fromEntries(
  Object.entries(slots).filter(([, slot]) => slot.value !== undefined).map(([name, slot]) => [name, slot.value]),
);

describe('Cloudflare account credential resolution', () => {
  it('for every environment and file state, takes a set environment value first and names only invalid variables', () => {
    let cases = 0;
    for (const { environment, file } of combinations()) {
      cases += 1;
      // A set (non-empty) environment value decides; otherwise the file's.
      const chosen = (name: Name): Slot => (environment[name].value
        ? environment[name]
        : file?.[name].value ? file[name] : { value: undefined, valid: false });
      const missing = CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES.filter((name) => !chosen(name).valid);
      const resolve = () => resolveCloudflareAccountCredentials(values(environment), file && values(file), '.env.cloudflare.preview');
      if (missing.length === 0) {
        expect(resolve()).toEqual({
          accountId: chosen('CLOUDFLARE_ACCOUNT_ID').value,
          apiToken: chosen('CLOUDFLARE_API_TOKEN').value,
        });
        continue;
      }
      let thrown: unknown;
      try {
        resolve();
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({ status: 'blocked', missing });
      const text = JSON.stringify({ message: (thrown as Error).message, missing: (thrown as { missing: unknown }).missing });
      expect(text).not.toMatch(/secret-value|not-hex|e{32}|f{32}/u);
    }
    expect(cases).toBe(4 * 4 * 3 * 3 * 2);
  });
});
