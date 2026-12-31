import { expect, type Page } from '@playwright/test';
import * as z from 'zod';

/**
 * Tavern Helper records embedded-script consent per character identity: 4.9.x keys
 * `script.enabled/popuped.characters` by character name, 4.11+ by avatar filename.
 * The shared opening fixture pre-approves its own cards under both keys, so a card
 * imported to exercise the real consent path needs a run-unique name and avatar.
 */
export type HelperCharacterIdentity = { avatar: string; name: string };

const consentLists = z.object({
  enabled: z.object({ characters: z.array(z.string()) }),
  popuped: z.object({ characters: z.array(z.string()) }),
});
const escapeRegExp = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/-]/gu, '\\$&');

/**
 * Fails immediately, instead of at the dialog timeout, when stored consent would suppress Helper's prompt.
 * Without a name, only the avatar key is checked: for a card imported under a name the fixture pre-approves.
 */
export async function expectHelperConsentPending(page: Page, identity: Pick<HelperCharacterIdentity, 'avatar'> & Partial<HelperCharacterIdentity>) {
  const stored = consentLists.parse(await page.evaluate(() => (
    Reflect.get(window, 'SillyTavern').getContext().extensionSettings.tavern_helper?.script
  )));
  const recorded = [...stored.enabled.characters, ...stored.popuped.characters]
    .filter(key => key === identity.avatar || key === identity.name);
  expect(recorded, 'Helper consent is already recorded for this card; import it under a run-unique name.').toEqual([]);
}

/**
 * Waits for Helper's embedded-script prompt for exactly this card, which the caller's
 * character selection opens, answers it, and waits for it to close. Helper 4.11+
 * translates the prompt with the page locale; 4.9.x always shows the Chinese source.
 */
export async function answerHelperScriptConsent(page: Page, identity: HelperCharacterIdentity, answer: 'confirm' | 'cancel') {
  const heading = consentHeading(page, identity);
  await expect(heading).toBeVisible();
  await answerVisibleConsent(page, heading, answer);
}

/**
 * For a card imported under a name the fixture pre-approves: Helper 4.11+ keys consent by the
 * fresh avatar and asks, 4.9.x keys it by the approved name and does not. Answers the prompt if
 * it opens within `timeout`.
 */
export async function answerHelperScriptConsentIfAsked(
  page: Page,
  identity: HelperCharacterIdentity,
  answer: 'confirm' | 'cancel',
  timeout = 15000,
) {
  const heading = consentHeading(page, identity);
  const asked = await heading.waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  if (asked) await answerVisibleConsent(page, heading, answer);
}

function consentHeading(page: Page, identity: HelperCharacterIdentity) {
  const keys = [identity.avatar, identity.name].map(escapeRegExp).join('|');
  return page.getByRole('heading', {
    name: new RegExp(`^(?:角色卡 '(?:${keys})' 中包含酒馆助手可用的嵌入式脚本|Character '(?:${keys})' contains embedded scripts available for Tavern Helper)$`, 'u'),
  });
}

async function answerVisibleConsent(page: Page, heading: ReturnType<typeof consentHeading>, answer: 'confirm' | 'cancel') {
  const button = answer === 'confirm' ? /^(?:确认|Confirm)$/u : /^(?:取消|Cancel)$/u;
  await page.getByRole('dialog').filter({ has: heading }).getByRole('button', { name: button }).click();
  await expect(heading).not.toBeVisible();
}
