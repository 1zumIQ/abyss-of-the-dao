import { packageSummarySchema } from '@daoyuan/domain/mod-content/primitives';
import { publicReleaseRelationProjectionItemSchema } from '@daoyuan/registry/domain/contracts';

/** The core dependency the fixture lists: a short range, or one whose prerelease tag runs 60 letters unbroken. */
export const coreDependencies = {
  short: publicReleaseRelationProjectionItemSchema.parse({
    targetId: 'daoyuan.core',
    range: '>=5.2.0 <6.0.0',
    interpretedTargetId: null,
  }),
  long: publicReleaseRelationProjectionItemSchema.parse({
    targetId: 'daoyuan.core',
    range: `>=5.2.0-${'abcdefghij'.repeat(6)} <6.0.0`,
    interpretedTargetId: null,
  }),
} as const;

export function isCoreDependencyRange(value: string | null): value is keyof typeof coreDependencies {
  return value !== null && Object.hasOwn(coreDependencies, value);
}

/** The default summary, and a 119-character one written as a link whose last path segment has no break opportunity. */
export const summaries = {
  short: packageSummarySchema.parse('测试用小鲸鱼'),
  link: packageSummarySchema.parse(
    'Install guide: https://workshop.example/guides/CharacterCardSetupWalkthroughForWorldbookEntriesOpeningPresetsAndScripts',
  ),
} as const;

/** The fixture stands in for Previewer's install action, so it owns the button's copy. */
export const fixtureInstallLabel = { en: 'Install', zh: '安装' } as const;
