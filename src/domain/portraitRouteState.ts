import type { VersionKey } from '@/modules/catalog/versioning';
import {
  hasFemalePortraitVariant,
  normalizePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '@/modules/catalog/character/domain';
import { characterPath } from '@/modules/catalog/character/routes';

export type PortraitRouteState = {
  activeVariant: PortraitVariant;
  explicitVariant?: PortraitVariant;
  currentUrlPortrait?: string;
  normalizedUrlPortrait?: PortraitVariant;
  needsPortraitPreferenceHydration?: boolean;
};

type ResolvePortraitRouteStateInput = {
  character: CharacterRecord;
  currentUrlPortrait?: string;
  fallbackPortrait?: PortraitVariant;
  fallbackShouldShare?: boolean;
  isPortraitHydrated?: boolean;
  waitForPreferenceHydration?: boolean;
};

export function currentPortraitSearchParam(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return new URLSearchParams(window.location.search).get('portrait') ?? undefined;
}

export function resolvePortraitRouteState({
  character,
  currentUrlPortrait,
  fallbackPortrait,
  fallbackShouldShare = Boolean(fallbackPortrait),
  isPortraitHydrated = true,
  waitForPreferenceHydration = false,
}: ResolvePortraitRouteStateInput): PortraitRouteState {
  const normalizedUrlPortrait = normalizePortraitVariant(currentUrlPortrait);

  if (hasFemalePortraitVariant(character)) {
    if (!normalizedUrlPortrait && waitForPreferenceHydration && !isPortraitHydrated) {
      return {
        activeVariant: 'male',
        currentUrlPortrait,
        normalizedUrlPortrait,
        needsPortraitPreferenceHydration: true,
      };
    }

    const activeVariant = normalizedUrlPortrait ?? fallbackPortrait ?? 'male';
    return {
      activeVariant,
      explicitVariant: normalizedUrlPortrait ?? (fallbackShouldShare ? fallbackPortrait : undefined),
      currentUrlPortrait,
      normalizedUrlPortrait,
    };
  }

  if (character.gender === '男') {
    const requested = normalizedUrlPortrait ?? (fallbackShouldShare ? fallbackPortrait : undefined);
    const nextPortrait = requested === 'female' ? 'male' : requested;
    return {
      activeVariant: 'male',
      explicitVariant: nextPortrait,
      currentUrlPortrait,
      normalizedUrlPortrait: nextPortrait,
    };
  }

  return {
    activeVariant: 'male',
    currentUrlPortrait,
    normalizedUrlPortrait: undefined,
  };
}

export function resolvePortraitRouteStateFromLocation(
  input: Omit<ResolvePortraitRouteStateInput, 'currentUrlPortrait'>,
): PortraitRouteState {
  if (typeof window === 'undefined') {
    return {
      activeVariant: input.fallbackPortrait ?? 'male',
      explicitVariant: input.fallbackShouldShare ? input.fallbackPortrait : undefined,
    };
  }

  return resolvePortraitRouteState({
    ...input,
    currentUrlPortrait: currentPortraitSearchParam(),
  });
}

export function replacePortraitSearchParam(portrait: PortraitVariant | undefined) {
  if (typeof window === 'undefined') return;
  const nextUrl = new URL(window.location.href);
  if (portrait) {
    nextUrl.searchParams.set('portrait', portrait);
  } else {
    nextUrl.searchParams.delete('portrait');
  }
  window.history.replaceState(window.history.state, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
}

export function characterPathWithPortrait(
  version: VersionKey,
  name: string,
  portrait: PortraitVariant | undefined,
): import('next').Route {
  const path = characterPath(version, name);
  if (!portrait) return path as import('next').Route;
  const params = new URLSearchParams();
  params.set('portrait', portrait);
  return `${path}?${params.toString()}` as import('next').Route;
}
