'use server';

import { headers } from 'next/headers';
import type { CreateSharePayload, CreateShareResult } from '@/modules/catalog/sharing/domain';
import { createShareLinkForRequest } from '@/modules/catalog/sharing/server';

export type { CreateSharePayload } from '@/modules/catalog/sharing/domain';

export async function createShareAction(payload: CreateSharePayload): Promise<CreateShareResult> {
  return createShareLinkForRequest(payload, await headers());
}
