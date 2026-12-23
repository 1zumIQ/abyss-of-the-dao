'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useWorkshopWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';

/**
 * Shows a link into the Workshop on a stored page once the Wiki admits
 * browsing. It asks when the reader reaches the link, so a page view that
 * ends above it costs no request.
 */
export function WorkshopBrowsingGate({ children }: { children: ReactNode }) {
  const place = useRef<HTMLSpanElement>(null);
  const [reached, setReached] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) setReached(true);
    });
    if (place.current) observer.observe(place.current);
    return () => observer.disconnect();
  }, []);
  return useWorkshopWikiVisibility(reached) ? children : <span ref={place} />;
}
