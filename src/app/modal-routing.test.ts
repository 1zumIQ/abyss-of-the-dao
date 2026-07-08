import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('modal route navigation', () => {
  it('keeps character card navigation on client route push for intercepted modal routes', () => {
    const characterCardSource = readFileSync(resolve(process.cwd(), 'src/components/CharacterCard.tsx'), 'utf8');
    const galleryClientSource = readFileSync(resolve(process.cwd(), 'src/components/GalleryClient.tsx'), 'utf8');
    const galleryModalOpeningSource = readFileSync(resolve(process.cwd(), 'src/components/gallery/useGalleryModalOpening.ts'), 'utf8');
    const routeModalCoordinatorSource = readFileSync(resolve(process.cwd(), 'src/components/RouteModalCoordinator.tsx'), 'utf8');

    expect(characterCardSource).toContain('onOpen');
    expect(characterCardSource).toContain('routeTarget');
    expect(characterCardSource).toContain('<Link');
    expect(characterCardSource).toContain('event.preventDefault();');
    expect(galleryClientSource).toContain('useGalleryModalOpening');
    expect(galleryModalOpeningSource).toContain('characterPath(');
    expect(galleryModalOpeningSource).toContain('openRouteModal({');
    expect(routeModalCoordinatorSource).toContain('router.push(input.targetRoute.href');
    expect(routeModalCoordinatorSource).toContain('CharacterModalLoadingState');
  });

  it('keeps ordinary gallery character modals scoped to the background version slot', () => {
    const rootLayoutPath = resolve(process.cwd(), 'src/app/layout.tsx');
    const rootModalDefaultPath = resolve(process.cwd(), 'src/app/@modal/default.tsx');
    const rootModalCatchAllPath = resolve(process.cwd(), 'src/app/@modal/[...catchAll]/page.tsx');
    const rootModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/page.tsx');
    const rootModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx');
    const versionCatchAllPath = resolve(process.cwd(), 'src/app/[version]/[...catchAll]/page.tsx');
    const versionLoreCatchAllPath = resolve(process.cwd(), 'src/app/[version]/lore/[...catchAll]/page.tsx');
    const versionLayoutPath = resolve(process.cwd(), 'src/app/[version]/layout.tsx');
    const versionModalBackgroundHelperPath = resolve(process.cwd(), 'src/app/[version]/modal/ModalBackgroundGallery.tsx');
    const versionModalBackgroundCharacterPath = resolve(process.cwd(), 'src/app/[version]/modal/[modalVersion]/characters/[name]/page.tsx');
    const versionModalBackgroundLorePath = resolve(process.cwd(), 'src/app/[version]/modal/[modalVersion]/lore/[category]/[entry]/page.tsx');
    const versionModalDefaultPath = resolve(process.cwd(), 'src/app/[version]/@modal/default.tsx');
    const versionModalCatchAllPath = resolve(process.cwd(), 'src/app/[version]/@modal/[...catchAll]/page.tsx');
    const versionModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/characters/[name]/page.tsx');
    const versionModalLoadingPath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/characters/[name]/loading.tsx');
    const sameVersionInterceptPath = resolve(process.cwd(), 'src/app/[version]/@modal/(.)characters/[name]/page.tsx');
    const crossVersionInterceptPath = resolve(process.cwd(), 'src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx');

    expect(readFileSync(rootLayoutPath, 'utf8')).toContain('RouteModalCoordinatorProvider');
    expect(existsSync(rootModalDefaultPath)).toBe(true);
    expect(existsSync(rootModalCatchAllPath)).toBe(true);
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('CharacterModalShell');
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(rootModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
    expect(existsSync(versionCatchAllPath)).toBe(false);
    expect(existsSync(versionLoreCatchAllPath)).toBe(true);
    expect(readFileSync(versionLayoutPath, 'utf8')).toContain('modal');
    expect(existsSync(versionModalBackgroundHelperPath)).toBe(false);
    expect(existsSync(versionModalBackgroundCharacterPath)).toBe(false);
    expect(existsSync(versionModalBackgroundLorePath)).toBe(false);
    expect(existsSync(versionModalDefaultPath)).toBe(true);
    expect(existsSync(versionModalCatchAllPath)).toBe(true);
    expect(readFileSync(versionModalPagePath, 'utf8')).toContain('generateCharacterStaticParams');
    expect(readFileSync(versionModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(versionModalLoadingPath, 'utf8')).toContain('@modal/(.)[version]/characters/[name]/loading');
    expect(existsSync(sameVersionInterceptPath)).toBe(false);
    expect(existsSync(crossVersionInterceptPath)).toBe(false);
  });

  it('keeps changelog character links canonical and query-free', () => {
    const changelogPagePath = resolve(process.cwd(), 'src/app/changelog/page.tsx');
    const changelogTimelinePath = resolve(process.cwd(), 'src/components/ChangelogTimeline.tsx');
    const changelogPageSource = readFileSync(changelogPagePath, 'utf8');
    const changelogSource = readFileSync(changelogTimelinePath, 'utf8');
    const changelogLinkPath = resolve(process.cwd(), 'src/components/ChangelogCharacterLink.tsx');

    expect(changelogPageSource).toContain('ChangelogTimeline');
    expect(changelogSource).toContain('function characterPathWithModal');
    expect(existsSync(changelogLinkPath)).toBe(true);
    expect(changelogSource).toContain('ChangelogCharacterLink');
    expect(changelogSource).toContain('/changelog/(..)${version}/characters/');
    expect(changelogSource).toContain('as: canonicalPath');
    expect(changelogSource).toContain('characterPathWithModal(');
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

    const changelogLayoutSource = readFileSync(changelogLayoutPath, 'utf8');

    expect(changelogLayoutSource).toContain('modal');
    expect(changelogLayoutSource).not.toContain('getChangelogCharacterNavigationEntries');
    expect(changelogLayoutSource).not.toContain('characterSequenceEntries');
    expect(changelogLayoutSource).not.toContain('ModalInteractionProvider');
    expect(changelogLayoutSource).not.toContain('RouteModalCoordinatorProvider');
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

  it('clears the optimistic modal shell in layout effects before the committed modal paints', () => {
    const characterShellPath = resolve(process.cwd(), 'src/components/CharacterModalShell.tsx');
    const loreShellPath = resolve(process.cwd(), 'src/components/LoreModalShell.tsx');
    const modalRouteSessionHookPath = resolve(process.cwd(), 'src/components/useModalRouteSession.ts');
    const characterShellSource = readFileSync(characterShellPath, 'utf8');
    const loreShellSource = readFileSync(loreShellPath, 'utf8');
    const modalRouteSessionHookSource = readFileSync(modalRouteSessionHookPath, 'utf8');

    expect(characterShellSource).toContain('useModalRouteSession');
    expect(loreShellSource).toContain('useModalRouteSession');
    expect(modalRouteSessionHookSource).toContain('useBrowserLayoutEffect');
    expect(modalRouteSessionHookSource).toContain('completeRouteModalOpen(modalRouteTarget.href, modalRouteTarget.displayPath);');
  });

  it('keeps modal route session primitives centralized in useModalRouteSession', () => {
    const characterShellSource = readFileSync(resolve(process.cwd(), 'src/components/CharacterModalShell.tsx'), 'utf8');
    const loreShellSource = readFileSync(resolve(process.cwd(), 'src/components/LoreModalShell.tsx'), 'utf8');

    for (const shellSource of [characterShellSource, loreShellSource]) {
      expect(shellSource).not.toContain('readModalNavigationState');
      expect(shellSource).not.toContain('writeModalNavigationState');
      expect(shellSource).not.toContain('writeShareModalPendingTarget');
      expect(shellSource).not.toContain('buildNextModalNavigationSession');
    }
  });

  it('mounts lore entry modal routes in root, gallery, and changelog modal slots', () => {
    const rootLoreModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/lore/[category]/[entry]/page.tsx');
    const rootLoreModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/lore/[category]/[entry]/loading.tsx');
    const versionLoreModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/lore/[category]/[entry]/page.tsx');
    const versionLoreModalLoadingPath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/lore/[category]/[entry]/loading.tsx');
    const changelogLoreModalPagePath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/lore/[category]/[entry]/page.tsx');
    const changelogLoreModalLoadingPath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/lore/[category]/[entry]/loading.tsx');

    expect(readFileSync(rootLoreModalPagePath, 'utf8')).toContain('LoreModalShell');
    expect(readFileSync(rootLoreModalPagePath, 'utf8')).toContain('getAllLoreEntryRouteParams');
    expect(readFileSync(rootLoreModalPagePath, 'utf8')).not.toContain('searchParams');
    expect(readFileSync(rootLoreModalLoadingPath, 'utf8')).toContain('LoreModalLoadingState');
    expect(readFileSync(versionLoreModalPagePath, 'utf8')).toContain('generateLoreStaticParams');
    expect(readFileSync(versionLoreModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(versionLoreModalLoadingPath, 'utf8')).toContain('@modal/(.)[version]/lore/[category]/[entry]/loading');
    expect(readFileSync(changelogLoreModalPagePath, 'utf8')).toContain('@modal/(.)[version]/lore/[category]/[entry]/page');
    expect(readFileSync(changelogLoreModalPagePath, 'utf8')).not.toContain('searchParams');
    expect(readFileSync(changelogLoreModalLoadingPath, 'utf8')).toContain('LoreModalLoadingState');
  });
});
