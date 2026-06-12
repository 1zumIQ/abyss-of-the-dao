import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { App } from '../App';

export default function Page() {
  return (
    <>
      <App />
      <SpeedInsights />
      <Analytics />
    </>
  );
}
