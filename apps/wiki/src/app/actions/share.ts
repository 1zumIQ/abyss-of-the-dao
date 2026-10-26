'use server';

import { headers } from 'next/headers';
import type { CreateSharePayload, CreateShareResult } from '@daoyuan/sharing/domain';
import { createShareLinkForRequest } from '@/platform/sharing';

export type { CreateSharePayload } from '@daoyuan/sharing/domain';

export async function createShareAction(payload: CreateSharePayload): Promise<CreateShareResult> {
  return createShareLinkForRequest(payload, await headers());
}
