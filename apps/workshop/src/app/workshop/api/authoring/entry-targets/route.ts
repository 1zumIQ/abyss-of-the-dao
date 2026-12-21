import { workshopReplacementReadHttpHandlers } from '../_lib/replacement-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = workshopReplacementReadHttpHandlers.listReplacementTargets;
