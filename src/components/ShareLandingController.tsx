'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { normalizeVersionKey, type VersionKey } from '../config/versions';
import {
  buildCleanGalleryPath,
  buildDirectShareModalPath,
  buildShortShareModalPath,
  hasShareLandingParams,
  parseShareLandingSearchParams,
} from '../domain/shareLandingRoute';
import { normalizeShareLandingPayload } from '../domain/share';
import { getShareAction } from '../app/actions/share';

const SHARE_EXPIRED_TOAST = '分享链接已过期';
const MODAL_NAVIGATION_OPTIONS = { scroll: false } as const;

type ShareLandingControllerProps = {
  onToast: (message: string) => void;
};

type ShortShareResolution =
  | { kind: 'expired' }
  | { kind: 'invalid' }
  | { kind: 'retryable' }
  | { kind: 'success'; name: string; version: VersionKey };

function isGalleryLandingPath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return segments.length === 1 && !!normalizeVersionKey(segments[0]);
}

export function ShareLandingController({ onToast }: ShareLandingControllerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const completedKeyRef = useRef('');
  const shortShareRequestRef = useRef<{
    key: string;
    promise: Promise<ShortShareResolution>;
  } | null>(null);

  useEffect(() => {
    if (!pathname || !isGalleryLandingPath(pathname)) return;

    const params = new URLSearchParams(searchParams.toString());
    if (!hasShareLandingParams(params)) return;

    const key = `${pathname}?${params.toString()}`;
    if (completedKeyRef.current === key) return;

    let cancelled = false;
    const cleanBackgroundPath = buildCleanGalleryPath(pathname, params);

    async function resolveShortShare(shareId: string): Promise<ShortShareResolution> {
      try {
        const result = await getShareAction(shareId);

        if ('expired' in result && result.expired) return { kind: 'expired' };
        if ('error' in result) return { kind: 'invalid' };

        const payload = normalizeShareLandingPayload(result);
        if (!payload?.version) return { kind: 'invalid' };

        return {
          kind: 'success',
          name: payload.name,
          version: payload.version,
        };
      } catch {
        return { kind: 'retryable' };
      }
    }

    function shortShareRequest(shareId: string) {
      if (shortShareRequestRef.current?.key === key) {
        return shortShareRequestRef.current.promise;
      }

      const promise = resolveShortShare(shareId).catch((): ShortShareResolution => ({ kind: 'retryable' }));
      shortShareRequestRef.current = { key, promise };
      return promise;
    }

    async function handleLanding() {
      const parsed = parseShareLandingSearchParams(params);

      if (parsed.kind === 'none') return;

      if (parsed.kind === 'expired') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        onToast(SHARE_EXPIRED_TOAST);
        completedKeyRef.current = key;
        return;
      }

      if (parsed.kind === 'invalid') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        completedKeyRef.current = key;
        return;
      }

      if (parsed.kind === 'direct') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(buildDirectShareModalPath(parsed), MODAL_NAVIGATION_OPTIONS);
        completedKeyRef.current = key;
        return;
      }

      const resolution = await shortShareRequest(parsed.shareId);
      if (cancelled) return;

      if (resolution.kind === 'expired') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        onToast(SHARE_EXPIRED_TOAST);
        completedKeyRef.current = key;
        return;
      }

      if (resolution.kind === 'invalid') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        completedKeyRef.current = key;
        return;
      }

      if (resolution.kind === 'success') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(
          buildShortShareModalPath({
            shareId: parsed.shareId,
            version: resolution.version,
            name: resolution.name,
          }),
          MODAL_NAVIGATION_OPTIONS,
        );
        completedKeyRef.current = key;
      }
    }

    void handleLanding();

    return () => {
      cancelled = true;
    };
  }, [onToast, pathname, router, searchParams]);

  return null;
}
