import { SpeedInsights } from '@vercel/speed-insights/next';

import { VercelWikiAnalytics } from './VercelWikiAnalytics';

export function WikiPlatformAnalytics() {
  return (
    <>
      <SpeedInsights />
      <VercelWikiAnalytics />
    </>
  );
}
