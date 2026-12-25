import { ImageResponse } from 'next/og';
import logo from '@daoyuan/sharing/og/logo.png?inline';

import { createOgHandler } from '@/platform/sharing/og';

export const runtime = 'nodejs';

export const GET = createOgHandler({ ImageResponse, logo });
