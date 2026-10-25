'use server';

import { headers } from 'next/headers';
import type { CreateSharePayload, CreateShareResult } from '@daoyuan/sharing/domain';
import { createShareLinkForRequest } from '@/modules/catalog/sharing/server';

export type { CreateSharePayload } from '@daoyuan/sharing/domain';

export async function createShareAction(payload: CreateSharePayload): Promise<CreateShareResult> {
  return createShareLinkForRequest(payload, await headers());
}
