import {
  workshopConfigurationReadRetired,
  workshopConfigurationReadRetiredHead,
  workshopConfigurationWriteRetired,
} from './_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(_request: Request): Response {
  return workshopConfigurationReadRetired();
}

export function HEAD(_request: Request): Response {
  return workshopConfigurationReadRetiredHead();
}

export function POST(_request: Request): Response {
  return workshopConfigurationWriteRetired();
}
