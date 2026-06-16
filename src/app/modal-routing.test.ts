import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('modal route navigation', () => {
  it('keeps character card navigation on client route push for intercepted modal routes', () => {
    const characterCardSource = readFileSync(resolve(process.cwd(), 'src/components/CharacterCard.tsx'), 'utf8');
    const galleryClientSource = readFileSync(resolve(process.cwd(), 'src/components/GalleryClient.tsx'), 'utf8');

    expect(characterCardSource).toContain('onOpen');
    expect(characterCardSource).toContain('event.preventDefault();');
    expect(galleryClientSource).toContain('characterPath(');
    expect(galleryClientSource).toContain('router.push(');
  });

  it('keeps ordinary gallery character modals in the root slot only', () => {
    const rootModalDefaultPath = resolve(process.cwd(), 'src/app/@modal/default.tsx');
    const rootModalCatchAllPath = resolve(process.cwd(), 'src/app/@modal/[...catchAll]/page.tsx');
    const rootModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/page.tsx');
    const rootModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx');
    const versionLayoutPath = resolve(process.cwd(), 'src/app/[version]/layout.tsx');
    const versionModalRootPath = resolve(process.cwd(), 'src/app/[version]/@modal');

    expect(existsSync(rootModalDefaultPath)).toBe(true);
    expect(existsSync(rootModalCatchAllPath)).toBe(true);
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('CharacterModalShell');
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(rootModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
    expect(readFileSync(versionLayoutPath, 'utf8')).not.toContain('modal');
    expect(existsSync(versionModalRootPath)).toBe(false);
  });

  it('keeps changelog character links canonical and query-free', () => {
    const changelogPagePath = resolve(process.cwd(), 'src/app/changelog/page.tsx');
    const changelogSource = readFileSync(changelogPagePath, 'utf8');
    const changelogLinkPath = resolve(process.cwd(), 'src/components/ChangelogCharacterLink.tsx');

    expect(changelogSource).toContain('function characterPathWithModal');
    expect(existsSync(changelogLinkPath)).toBe(true);
    expect(changelogSource).toContain('ChangelogCharacterLink');
    expect(changelogSource).toContain('/changelog/(..)${version}/characters/');
    expect(changelogSource).toContain('as: canonicalPath');
    expect(changelogSource).toContain('...characterPathWithModal(');
    expect(changelogSource).not.toContain('modalVersion=');
    expect(changelogSource).not.toContain('modalSequenceVersion=');
  });

  it('mounts a changelog-specific modal slot without request-time search params', () => {
    const changelogLayoutPath = resolve(process.cwd(), 'src/app/changelog/layout.tsx');
    const changelogModalDefaultPath = resolve(process.cwd(), 'src/app/changelog/@modal/default.tsx');
    const changelogModalIndexPath = resolve(process.cwd(), 'src/app/changelog/@modal/page.tsx');
    const changelogModalCatchAllPath = resolve(process.cwd(), 'src/app/changelog/@modal/[...catchAll]/page.tsx');
    const changelogModalPagePath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/characters/[name]/page.tsx');
    const changelogModalLoadingPath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/characters/[name]/loading.tsx');

    expect(readFileSync(changelogLayoutPath, 'utf8')).toContain('modal');
    expect(existsSync(changelogModalDefaultPath)).toBe(true);
    expect(existsSync(changelogModalIndexPath)).toBe(true);
    expect(readFileSync(changelogModalIndexPath, 'utf8')).toContain('return null');
    expect(existsSync(changelogModalCatchAllPath)).toBe(true);
    const pageSource = readFileSync(changelogModalPagePath, 'utf8');
    expect(pageSource).toContain('generateStaticParams');
    expect(pageSource).toContain('@modal/(.)[version]/characters/[name]/page');
    expect(pageSource).not.toContain('getVersionDataset');
    expect(pageSource).not.toContain('getChangelogCharacterNavigationEntries');
    expect(pageSource).not.toContain('routeNavigationEntries');
    expect(pageSource).not.toContain('closeToPath="/changelog"');
    expect(pageSource).not.toContain('searchParams');
    expect(readFileSync(changelogModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
  });
});
