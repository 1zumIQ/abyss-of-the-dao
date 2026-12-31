import { packageSummarySchema } from '@daoyuan/domain/mod-content/primitives';
import { publicReleaseRelationProjectionItemSchema } from '@daoyuan/registry/domain/contracts';

export const coverUrl = 'data:image/webp;base64,UklGRjYDAABXRUJQVlA4ICoDAACwHQCdASqWAMgAPpFEnEulo6KhpHDpkLASCWlu3lFw5X1dmwDtY8xI7rAHygVnJ7YzErx5PidRO0Tnd9GZMfa2fyUS1vBtNOtP2mnV46OMc7/fR0kMVI49uNm0FPKdLCS3F2mWDuucv49DB94BuV9BceAiXV4qY62Fs2Zc6b8/97YP1HyWqMkNn+74Cz+ZqYLL/Oif/Co5g/hV37usJiMX7caoh0NAkdWVXi/8fmNIDJZXUZPxzIGzeQqr7hzCSqmdwCDNVlm3mpGxLiLSXaMuSx3VpBY4oITz0aHQFNcZA+FaNLRWSWL0G0aP9HKDK3ZFsXCgaRAA/vacM4j5V60T3062DtRWGuSC/FlNZQjvfOdtHkwF8FfdpDIa7XOKpKDsufs6uqcbD+Yn3xTMzzsmnXOytAChAiyrUgHFhfEDVBmpNjXmyukdcGgK1woXzrE22UX7Hcy0YNLULquzQPMlux6g+twnZiXyvfqIF+yToAd4aSpncoR/xjEZpDNNfiWPB37iu5YtYGUXFd4iQwg3FexdkKcBe5vsmn766rJSfhs3wAMPpN8VGw7Ak6EFADnAEA34V/v6/cXVCSCZBOV0zFYjCNLMpsJUIruCYbVRJyA3cvOrnMJhxtjnncsGIMEkjH+GAkYkUx1vhL3RkC0km85i6bNYeVi4MwQ9oLXY/LVvY304rW3wkEwlkGRc7+pJGajDJO02BOoh2JsDRax0PQL3hXOguaZg46zpk2HqVXiBfUEwDHdILan/DZR9u/9jspEqDm6DrX0r/PusTw02YJ5nPCUIg6TvdNnRalmUpo/JzeYCUrnOw30LsSgOhXdF0w58xKyHWuzxOw05mxVd82mLsX5cXuHYD5YQRcUADFfvs5lpNMeojty7aFOz++6hB8Zlq9SjwQbTcEN7mA6wLX2YJGfmzeo4gEAYvhmMsCsNWk1ytVumqy7KRgFay1yrMD+YYKGsStIsmFB7QMG+bEr1dE8Cc1qlvwsfrQEJAJBop8GiueOvE8lXtUygYTbTSMwbmy0eKSnjYfpffGAEAHyndmRnRXhXToAAXTuGnIiAAAUcAAAAAAA=';

/** What the entry's text says below its image. */
export const textAfterImage = '附图之后的正文。';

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

export const packageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.character_01a09038b611709b8f4e3e157aa49c2d';
export const entryId = 'entry_018f0000-0000-7000-8000-000000000002';
export const displayName = '铸魂之材 · 工匠遗留的一箱手制器具';
export const galleryUrl = 'https://assets.example/gallery.webp';
export const historyIdentity = { packageId, version: '1.0.1', availability: 'yanked', documentSha256: 'b'.repeat(64) } as const;
