// @vitest-environment node

import { describe, expect, it } from 'vitest';

type SegmentModule = Readonly<{
  dynamic?: unknown;
  dynamicParams?: unknown;
  generateStaticParams?: unknown;
  revalidate?: unknown;
}>;

/**
 * Public routes whose content comes from the catalog. They revalidate within
 * the freshness target of "KV consistency and ISR" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md. Routes over a
 * compiled parameter domain (versions, Lore categories) reject other values
 * without storing them; detail routes render new entries on demand. The Lore
 * entry page renders inside a Suspense boundary, so its static params read the
 * request's catalog instead.
 */
const compiledDomainRoutes: Record<string, () => Promise<SegmentModule>> = {
  gallery: () => import('./[locale]/(route-modal)/[version]/(gallery)/page'),
  loreIndex: () => import('./[locale]/[version]/lore/page'),
  loreCategory: () => import('./[locale]/[version]/lore/[category]/page'),
  // Rendered inside a Suspense boundary: its static params read the request's catalog.
  loreEntry: () => import('./[locale]/[version]/lore/[category]/[entry]/page'),
  fortunes: () => import('./[locale]/[version]/fortunes/page'),
  fortuneDescriptions: () => import('./api/v1/catalog/[version]/fortunes/descriptions/route'),
};

const onDemandRoutes: Record<string, () => Promise<SegmentModule>> = {
  character: () => import('./[locale]/[version]/characters/[name]/page'),
  embedCharacter: () => import('./[locale]/embed/[version]/characters/[name]/page'),
  embedLore: () => import('./[locale]/embed/[version]/lore/[category]/[entry]/page'),
  markdownCharacter: () => import('./md/[version]/characters/[name]/route'),
  markdownLore: () => import('./md/[version]/lore/[category]/[entry]/route'),
  negotiatedCharacter: () => import('./md/negotiated/[version]/characters/[name]/route'),
  negotiatedLore: () => import('./md/negotiated/[version]/lore/[category]/[entry]/route'),
  // Workshop Datasets have no compiled domain: lists and details alike render on demand.
  workshopPackage: () => import('./[locale]/(route-modal)/packages/[packageId]/page'),
  workshopLoreIndex: () => import('./[locale]/packages/[packageId]/lore/page'),
  workshopLoreCategory: () => import('./[locale]/packages/[packageId]/lore/[category]/page'),
  workshopCharacter: () => import('./[locale]/characters/workshop/[entryId]/page'),
  workshopLore: () => import('./[locale]/lore/workshop/[entryId]/page'),
  embedWorkshopCharacter: () => import('./[locale]/embed/characters/workshop/[entryId]/page'),
  embedWorkshopLore: () => import('./[locale]/embed/lore/workshop/[entryId]/page'),
};

const directoryRoutes: Record<string, () => Promise<SegmentModule>> = {
  changelog: () => import('./[locale]/(route-modal)/changelog/page'),
  markdownSitemap: () => import('./sitemap.md/route'),
  sitemap: () => import('./sitemap'),
};

const modalSlots: Record<string, () => Promise<SegmentModule>> = {
  interceptedCharacter: () => import('./[locale]/(route-modal)/@modal/(.)[version]/characters/[name]/page'),
  interceptedLore: () => import('./[locale]/(route-modal)/@modal/(.)[version]/lore/[category]/[entry]/page'),
  modalCharacter: () => import('./[locale]/(route-modal)/@modal/modal/[version]/characters/[name]/page'),
  modalLore: () => import('./[locale]/(route-modal)/@modal/modal/[version]/lore/[category]/[entry]/page'),
  interceptedWorkshopCharacter: () => import('./[locale]/(route-modal)/@modal/(.)characters/workshop/[entryId]/page'),
  interceptedWorkshopLore: () => import('./[locale]/(route-modal)/@modal/(.)lore/workshop/[entryId]/page'),
  modalWorkshopCharacter: () => import('./[locale]/(route-modal)/@modal/modal/characters/workshop/[entryId]/page'),
  modalWorkshopLore: () => import('./[locale]/(route-modal)/@modal/modal/lore/workshop/[entryId]/page'),
};

/**
 * A route handler's 404 is never stored, so a stored Markdown copy of a
 * Workshop entry that left its Dataset would stay. These render per request.
 */
const perRequestRoutes: Record<string, () => Promise<SegmentModule>> = {
  markdownWorkshopCharacter: () => import('./md/characters/workshop/[entryId]/route'),
  markdownWorkshopLore: () => import('./md/lore/workshop/[entryId]/route'),
  negotiatedWorkshopCharacter: () => import('./md/negotiated/characters/workshop/[entryId]/route'),
  negotiatedWorkshopLore: () => import('./md/negotiated/lore/workshop/[entryId]/route'),
};

describe('catalog route segment config', () => {
  it.each(Object.entries(perRequestRoutes))('%s is rendered per request and never stored', async (_name, load) => {
    const route = await load();
    expect(route.dynamic).toBe('force-dynamic');
    expect(route.revalidate).toBeUndefined();
  });

  it.each(Object.entries(compiledDomainRoutes))('%s revalidates finitely over a compiled domain', async (_name, load) => {
    const route = await load();
    expect(route).toMatchObject({ dynamic: 'force-static', dynamicParams: false, revalidate: 300 });
    expect(route.generateStaticParams).toBeTypeOf('function');
  });

  it.each(Object.entries(onDemandRoutes))('%s revalidates finitely and renders on demand', async (_name, load) => {
    const route = await load();
    expect(route).toMatchObject({ dynamic: 'force-static', revalidate: 300 });
    expect(route.dynamicParams).toBeUndefined();
    expect(route.generateStaticParams).toBeUndefined();
  });

  it.each(Object.entries(directoryRoutes))('%s revalidates finitely', async (_name, load) => {
    expect(await load()).toMatchObject({ revalidate: 300 });
  });

  it.each(Object.entries(modalSlots))('%s renders on demand', async (_name, load) => {
    const slot = await load();
    expect(slot.generateStaticParams).toBeUndefined();
    expect(slot.dynamicParams).toBeUndefined();
  });
});
