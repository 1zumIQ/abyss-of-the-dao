'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  buildCleanGalleryPath,
  buildDirectShareModalPath,
  buildShortShareModalPath,
  hasShareLandingParams,
  parseShareLandingSearchParams,
} from '../domain/shareLandingRoute';
import { normalizeShareLandingPayload } from '../domain/share';

const SHARE_EXPIRED_TOAST = '分享链接已过期';

type ShareLandingControllerProps = {
  onToast: (message: string) => void;
};

export function ShareLandingController({ onToast }: ShareLandingControllerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const handledKeyRef = useRef('');

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (!pathname || !hasShareLandingParams(params)) return;

    const key = `${pathname}?${params.toString()}`;
    if (handledKeyRef.current === key) return;
    handledKeyRef.current = key;

    let cancelled = false;
    const cleanBackgroundPath = buildCleanGalleryPath(pathname, params);

    async function handleLanding() {
      const parsed = parseShareLandingSearchParams(params);

      if (parsed.kind === 'none') return;

      if (parsed.kind === 'expired') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        onToast(SHARE_EXPIRED_TOAST);
        return;
      }

      if (parsed.kind === 'invalid') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        return;
      }

      if (parsed.kind === 'direct') {
        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(buildDirectShareModalPath(parsed));
        return;
      }

      try {
        const response = await fetch(`/api/share?id=${encodeURIComponent(parsed.shareId)}&format=json`);
        if (cancelled) return;

        if (response.status === 410) {
          window.history.replaceState(null, '', cleanBackgroundPath);
          onToast(SHARE_EXPIRED_TOAST);
          return;
        }

        if (!response.ok) return;

        const payload = normalizeShareLandingPayload(await response.json());
        if (!payload?.version) {
          window.history.replaceState(null, '', cleanBackgroundPath);
          return;
        }

        window.history.replaceState(null, '', cleanBackgroundPath);
        router.push(
          buildShortShareModalPath({
            shareId: parsed.shareId,
            version: payload.version,
            name: payload.name,
          }),
        );
      } catch {
        return;
      }
    }

    void handleLanding();

    return () => {
      cancelled = true;
    };
  }, [onToast, pathname, router, searchParams]);

  return null;
}
