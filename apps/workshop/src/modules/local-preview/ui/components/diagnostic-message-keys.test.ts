import { describe, expect, it } from 'vitest';
import { translate, type Locale } from '@daoyuan/i18n/core';

import type { LocalPreviewDiagnosticOverlayItemV1 } from '@/modules/local-preview/view-model';
import { localPreviewDiagnosticItemMessageKeys } from './diagnostic-message-keys';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';

function copy(item: Pick<LocalPreviewDiagnosticOverlayItemV1, 'code' | 'titleVariant'>, locale: Locale = 'en') {
  const keys = localPreviewDiagnosticItemMessageKeys(item);
  return {
    title: translate(localPreviewGraphMessages, locale, keys.title),
    description: translate(localPreviewGraphMessages, locale, keys.description),
  };
}

describe('local preview diagnostic copy', () => {
  it('explains that incomplete installation content is restored after confirming the proposal', () => {
    const { title, description } = copy({ code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED' });
    expect(title).toContain("installation content incomplete");
    expect(description).toContain("before applying");
    expect(description).toContain("will be restored");
    expect(description).not.toMatch(/previous.*unfinished/i);
  });

  it.each(['en', 'zh'] as const)('narrows the locator title from candidate evidence in %s', (locale) => {
    const code = 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS';
    const general = copy({ code }, locale).title;
    const mismatch = copy({ code, titleVariant: 'id-name-mismatch' }, locale).title;
    const multiple = copy({ code, titleVariant: 'multiple-candidates' }, locale).title;
    expect(new Set([general, mismatch, multiple]).size).toBe(3);
    expect(mismatch).toContain(locale === 'en' ? 'ID and name differ' : 'ID 与名称不一致');
    expect(copy({ code, titleVariant: 'id-name-mismatch' }, locale).description).toBe(copy({ code }, locale).description);
    if (locale === 'en') {
      expect(copy({ code }).description).toMatch(/read.*again/i);
      expect(copy({ code }).description).not.toContain("manual confirmation");
    }
  });

  it.each(['en', 'zh'] as const)('explains why saving to Tavern is unavailable in %s', (locale) => {
    const { title, description } = copy({ code: 'TAVERN_APPLY_SOURCE_UNVERIFIED' }, locale);
    expect(title).toContain(locale === 'en' ? 'Cannot save' : '无法保存');
    expect(description).toMatch(locale === 'en' ? /read the character again/i : /重新读取角色/u);
  });

  it('does not describe ownership internals for ambiguous installations', () => {
    expect(copy({ code: 'TAVERN_OWNERSHIP_AMBIGUOUS' }).description).not.toContain('ownership');
  });

  it.each(['CARD_COMPONENT_SELECTION_INVALID', 'TAVERN_COMPONENT_SELECTION_INVALID'] as const)(
    '%s explains complete host recovery', (code) => {
      const { description } = copy({ code });
      expect(description).toContain("complete backup");
      expect(description).toContain("additional binding");
      expect(description).toMatch(/read.*again/i);
      expect(description).not.toMatch(/reapply|apply again/iu);
    },
  );

  it('does not prescribe a host upgrade for an unverified version', () => {
    const { description } = copy({ code: 'TAVERN_RUNTIME_VERSION_UNVERIFIED' });
    expect(description).toContain("Tavern Helper");
    expect(description).toMatch(/read.*again/i);
    expect(description).not.toContain("Update SillyTavern");
  });
});
