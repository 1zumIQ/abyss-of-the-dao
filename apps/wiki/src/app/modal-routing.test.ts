import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('modal route navigation', () => {
  it('keeps character card navigation on client route push for intercepted modal routes', () => {
    const characterCardSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/ui/CharacterCard.tsx'), 'utf8');
    const galleryClientSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/client/GalleryClient.tsx'), 'utf8');
    const galleryModalOpeningSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/modal-opening/use-gallery-modal-opening.ts'), 'utf8');
    const routeModalCoordinatorSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/modal/client/RouteModalCoordinator.tsx'), 'utf8');
    const routeModalCoordinatorProviderSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/modal/ui/RouteModalCoordinatorProvider.tsx'), 'utf8');

    expect(characterCardSource).toContain('onOpen');
    expect(characterCardSource).toContain('routeTarget');
    expect(characterCardSource).toContain('<IntentPrefetchLink');
    expect(characterCardSource).toContain('event.preventDefault();');
    expect(galleryClientSource).toContain('useGalleryModalOpening');
    expect(galleryModalOpeningSource).toContain('characterPath(');
    expect(galleryModalOpeningSource).toContain('openRouteModal({');
    expect(routeModalCoordinatorSource).toContain('router.push(input.targetRoute.href');
    expect(routeModalCoordinatorSource).toContain('RouteModalOpeningContext');
    expect(routeModalCoordinatorProviderSource).toContain('useRouteModalOpeningState');
    expect(routeModalCoordinatorProviderSource).toContain('CharacterModalLoadingState');
  });

  it('keeps ordinary gallery character modals in one root-level static slot', () => {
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
    const galleryModalPagePath = resolve(process.cwd(), 'src/app/@modal/modal/[version]/characters/[name]/page.tsx');
    const galleryModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/modal/[version]/characters/[name]/loading.tsx');
    const oldVersionModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/characters/[name]/page.tsx');
    const sameVersionInterceptPath = resolve(process.cwd(), 'src/app/[version]/@modal/(.)characters/[name]/page.tsx');
    const crossVersionInterceptPath = resolve(process.cwd(), 'src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx');

    expect(readFileSync(rootLayoutPath, 'utf8')).toContain('RouteModalCoordinatorProvider');
    expect(existsSync(rootModalDefaultPath)).toBe(true);
    expect(existsSync(rootModalCatchAllPath)).toBe(true);
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('ModalCharacterRouteView');
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('resolveModalCharacterPage');
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(rootModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
    expect(existsSync(versionCatchAllPath)).toBe(false);
    expect(existsSync(versionLoreCatchAllPath)).toBe(true);
    expect(readFileSync(versionLayoutPath, 'utf8')).not.toContain('modal');
    expect(existsSync(versionModalBackgroundHelperPath)).toBe(false);
    expect(existsSync(versionModalBackgroundCharacterPath)).toBe(false);
    expect(existsSync(versionModalBackgroundLorePath)).toBe(false);
    expect(existsSync(versionModalDefaultPath)).toBe(false);
    expect(existsSync(versionModalCatchAllPath)).toBe(false);
    expect(existsSync(oldVersionModalPagePath)).toBe(false);
    expect(readFileSync(galleryModalPagePath, 'utf8')).toContain('resolveModalCharacterPage');
    expect(readFileSync(galleryModalPagePath, 'utf8')).toContain('getAllModalCharacterRouteParams');
    expect(readFileSync(galleryModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(galleryModalLoadingPath, 'utf8')).toContain('@/modules/catalog/modal/loading');
    expect(existsSync(sameVersionInterceptPath)).toBe(false);
    expect(existsSync(crossVersionInterceptPath)).toBe(false);
  });

  it('keeps changelog character links canonical and query-free', () => {
    const changelogPagePath = resolve(process.cwd(), 'src/app/changelog/page.tsx');
    const changelogTimelinePath = resolve(process.cwd(), 'src/modules/catalog/changelog/ui/ChangelogTimeline.tsx');
    const changelogPageSource = readFileSync(changelogPagePath, 'utf8');
    const changelogSource = readFileSync(changelogTimelinePath, 'utf8');
    const changelogLinkPath = resolve(process.cwd(), 'src/modules/catalog/changelog/modal-opening/ChangelogCharacterLink.tsx');
    const changelogLinkSource = readFileSync(changelogLinkPath, 'utf8');
    const changelogResolverPath = resolve(process.cwd(), 'src/modules/catalog/changelog/modal-opening/changelog-route-resolver.ts');
    const changelogResolverSource = readFileSync(changelogResolverPath, 'utf8');

    expect(changelogPageSource).toContain('ChangelogTimeline');
    expect(changelogPageSource).toContain('@/modules/catalog/changelog/ui');
    expect(changelogPageSource).toContain('@/modules/catalog/changelog/server');
    expect(changelogSource).toContain('function characterPathWithModal');
    expect(existsSync(changelogLinkPath)).toBe(true);
    expect(changelogSource).toContain('ChangelogCharacterLink');
    expect(changelogLinkSource).toContain('IntentPrefetchLink');
    expect(changelogLinkSource).not.toContain('IntersectionObserver');
    expect(changelogSource).toContain('resolveChangelogModalRoute(canonicalPath)');
    expect(changelogResolverSource).toContain('/changelog/(..)${route.version}/characters/');
    expect(changelogResolverSource).toContain('parseCanonicalModalRoute');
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
    expect(pageSource).toContain('@/modules/catalog/modal/server');
    expect(pageSource).toContain('ModalCharacterRouteView');
    expect(pageSource).toContain('resolveModalCharacterPage');
    expect(pageSource).not.toContain('@modal/(.)[version]/characters/[name]/page');
    expect(pageSource).not.toContain('getVersionDataset');
    expect(pageSource).not.toContain('getChangelogCharacterNavigationEntries');
    expect(pageSource).not.toContain('routeNavigationEntries');
    expect(pageSource).not.toContain('closeToPath="/changelog"');
    expect(pageSource).not.toContain('searchParams');
    expect(readFileSync(changelogModalLoadingPath, 'utf8')).toContain('@/modules/catalog/modal/loading');
    expect(readFileSync(changelogModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
  });

  it('clears the optimistic modal shell in layout effects before the committed modal paints', () => {
    const characterShellPath = resolve(process.cwd(), 'src/modules/catalog/modal/character/CharacterModalShell.tsx');
    const loreShellPath = resolve(process.cwd(), 'src/modules/catalog/modal/lore/LoreModalShell.tsx');
    const modalRouteSessionHookPath = resolve(process.cwd(), 'src/modules/catalog/modal/client/useModalRouteSession.ts');
    const characterShellSource = readFileSync(characterShellPath, 'utf8');
    const loreShellSource = readFileSync(loreShellPath, 'utf8');
    const modalRouteSessionHookSource = readFileSync(modalRouteSessionHookPath, 'utf8');

    expect(characterShellSource).toContain('useModalRouteSession');
    expect(loreShellSource).toContain('useModalRouteSession');
    expect(modalRouteSessionHookSource).toContain('useBrowserLayoutEffect');
    expect(modalRouteSessionHookSource).toContain('completeRouteModalOpen(modalRouteTarget.href, modalRouteTarget.displayPath);');
  });

  it('keeps modal route session primitives centralized in useModalRouteSession', () => {
    const characterShellSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/modal/character/CharacterModalShell.tsx'), 'utf8');
    const loreShellSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/modal/lore/LoreModalShell.tsx'), 'utf8');

    for (const shellSource of [characterShellSource, loreShellSource]) {
      expect(shellSource).not.toContain('readModalNavigationState');
      expect(shellSource).not.toContain('writeModalNavigationState');
      expect(shellSource).not.toContain('writeShareModalPendingTarget');
      expect(shellSource).not.toContain('buildNextModalNavigationSession');
    }
  });

  it('mounts lore entry modal routes in canonical, gallery, and changelog root slots', () => {
    const rootLoreModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/lore/[category]/[entry]/page.tsx');
    const rootLoreModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/lore/[category]/[entry]/loading.tsx');
    const galleryLoreModalPagePath = resolve(process.cwd(), 'src/app/@modal/modal/[version]/lore/[category]/[entry]/page.tsx');
    const galleryLoreModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/modal/[version]/lore/[category]/[entry]/loading.tsx');
    const oldVersionLoreModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/modal/[modalVersion]/lore/[category]/[entry]/page.tsx');
    const changelogLoreModalPagePath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/lore/[category]/[entry]/page.tsx');
    const changelogLoreModalLoadingPath = resolve(process.cwd(), 'src/app/changelog/@modal/(..)[version]/lore/[category]/[entry]/loading.tsx');

    expect(readFileSync(rootLoreModalPagePath, 'utf8')).toContain('ModalLoreRouteView');
    expect(readFileSync(rootLoreModalPagePath, 'utf8')).toContain('resolveModalLorePage');
    expect(readFileSync(rootLoreModalPagePath, 'utf8')).toContain('getAllLoreEntryRouteParams');
    expect(readFileSync(rootLoreModalPagePath, 'utf8')).not.toContain('searchParams');
    expect(readFileSync(rootLoreModalLoadingPath, 'utf8')).toContain('LoreModalLoadingState');
    expect(existsSync(oldVersionLoreModalPagePath)).toBe(false);
    expect(readFileSync(galleryLoreModalPagePath, 'utf8')).toContain('resolveModalLorePage');
    expect(readFileSync(galleryLoreModalPagePath, 'utf8')).toContain('getAllLoreEntryRouteParams');
    expect(readFileSync(galleryLoreModalPagePath, 'utf8')).toContain('generateStaticParams');
    expect(readFileSync(galleryLoreModalLoadingPath, 'utf8')).toContain('@/modules/catalog/modal/loading');
    const changelogLoreModalPageSource = readFileSync(changelogLoreModalPagePath, 'utf8');
    expect(changelogLoreModalPageSource).toContain('@/modules/catalog/modal/server');
    expect(changelogLoreModalPageSource).toContain('ModalLoreRouteView');
    expect(changelogLoreModalPageSource).toContain('resolveModalLorePage');
    expect(changelogLoreModalPageSource).not.toContain('@modal/(.)[version]/lore/[category]/[entry]/page');
    expect(changelogLoreModalPageSource).not.toContain('searchParams');
    expect(readFileSync(changelogLoreModalLoadingPath, 'utf8')).toContain('@/modules/catalog/modal/loading');
    expect(readFileSync(changelogLoreModalLoadingPath, 'utf8')).toContain('LoreModalLoadingState');
  });
});
