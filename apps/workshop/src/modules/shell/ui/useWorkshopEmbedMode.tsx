'use client';

import type { ReactNode } from 'react';

import {
  getServerWorkshopRuntimeEnvironment,
  getWorkshopRuntimeEnvironment,
  resolveWorkshopRuntimeSurface,
  useWorkshopRuntimeEnvironment,
  type WorkshopRuntimeSurface,
} from '@/modules/local-preview/client';

export type WorkshopEmbedMode = WorkshopRuntimeSurface;

/**
 * Resolve the deployment surface that is hosting Workshop at runtime.
 *
 * In the Tavern iframe ("embed") the Workshop UI hosts inside a parent origin
 * driven by the Tavern controller. On the canonical Workshop site, or any other
 * top-level location, Workshop is "independent" and there is no parent bridge.
 *
 * The verdict never changes within a single session — a top-level tab never
 * becomes an iframe — so this is a stable client-derived fact rather than an
 * observed store. The callable form lets tests stub `window.parent` between
 * cases and read a fresh verdict without invalidating module state.
 */
export function resolveWorkshopEmbedMode(
  source: Pick<Window, 'parent'> | undefined =
    typeof window === 'undefined' ? undefined : window,
): WorkshopEmbedMode {
  return resolveWorkshopRuntimeSurface(source);
}

export function getWorkshopEmbedMode(): WorkshopEmbedMode {
  return getWorkshopRuntimeEnvironment().surface;
}

export function getServerWorkshopEmbedMode(): WorkshopEmbedMode {
  return getServerWorkshopRuntimeEnvironment().surface;
}

/**
 * Embed-versus-independent evaluation hook for shared Workshop UI.
 *
 * Defaults to "independent" during SSR markup (the Tavern iframe cannot run on
 * the server anyway) so hydration matches the canonical consumer page. On the
 * client iframe surface the reconciled "embed" verdict is read after mount.
 *
 * Reads the live verdict on every snapshot so tests that stub `window.parent`
 * between cases get a fresh response without invalidating module state.
 */
export function useWorkshopEmbedMode(): WorkshopEmbedMode {
  return useWorkshopRuntimeEnvironment().surface;
}

/**
 * Higher-level convenience: render different branches per deployment surface
 * without leaking iframe logic into every consumer. Keeps callers declarative
 * and makes the embed/independent fork easy to grep for in the codebase.
 */
export function WorkshopEmbedModeSwitch({
  embed,
  independent,
  fallback,
}: Readonly<{
  embed?: () => ReactNode;
  independent?: () => ReactNode;
  fallback?: ReactNode;
}>): ReactNode {
  const mode = useWorkshopEmbedMode();
  if (mode === 'embed' && embed) return embed();
  if (mode === 'independent' && independent) return independent();
  return fallback ?? null;
}
