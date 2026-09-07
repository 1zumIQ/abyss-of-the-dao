import { readWorkshopOpeningDirectoryHttp } from '@/modules/registry/server/opening-directory-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = readWorkshopOpeningDirectoryHttp;
