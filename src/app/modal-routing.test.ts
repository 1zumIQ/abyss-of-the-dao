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

  it('keeps the character modal mounted in slots that match root and version-level navigation', () => {
    const rootModalDefaultPath = resolve(process.cwd(), 'src/app/@modal/default.tsx');
    const rootModalCatchAllPath = resolve(process.cwd(), 'src/app/@modal/[...catchAll]/page.tsx');
    const rootModalPagePath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/page.tsx');
    const rootModalLoadingPath = resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx');
    const versionLayoutPath = resolve(process.cwd(), 'src/app/[version]/layout.tsx');
    const versionModalDefaultPath = resolve(process.cwd(), 'src/app/[version]/@modal/default.tsx');
    const versionModalCatchAllPath = resolve(process.cwd(), 'src/app/[version]/@modal/[...catchAll]/page.tsx');
    const versionModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/(.)characters/[name]/page.tsx');
    const versionModalLoadingPath = resolve(process.cwd(), 'src/app/[version]/@modal/(.)characters/[name]/loading.tsx');
    const crossVersionModalPagePath = resolve(process.cwd(), 'src/app/[version]/@modal/(..)[version]/characters/[name]/page.tsx');
    const crossVersionModalLoadingPath = resolve(process.cwd(), 'src/app/[version]/@modal/(..)[version]/characters/[name]/loading.tsx');
    const rootVersionModalPath = resolve(process.cwd(), 'src/app/[version]/@modal/(...)[version]');

    expect(existsSync(rootModalDefaultPath)).toBe(true);
    expect(existsSync(rootModalCatchAllPath)).toBe(true);
    expect(readFileSync(rootModalPagePath, 'utf8')).toContain('CharacterModalShell');
    expect(readFileSync(rootModalLoadingPath, 'utf8')).toContain('CharacterModalLoadingState');
    expect(readFileSync(versionLayoutPath, 'utf8')).toContain('modal');
    expect(existsSync(versionModalDefaultPath)).toBe(true);
    expect(existsSync(versionModalCatchAllPath)).toBe(true);
    expect(readFileSync(versionModalPagePath, 'utf8')).toContain('@modal/(.)[version]/characters/[name]/page');
    expect(readFileSync(versionModalLoadingPath, 'utf8')).toContain('@modal/(.)[version]/characters/[name]/loading');
    expect(readFileSync(crossVersionModalPagePath, 'utf8')).toContain('@modal/(.)[version]/characters/[name]/page');
    expect(readFileSync(crossVersionModalLoadingPath, 'utf8')).toContain('@modal/(.)[version]/characters/[name]/loading');
    expect(existsSync(rootVersionModalPath)).toBe(false);
  });
});
