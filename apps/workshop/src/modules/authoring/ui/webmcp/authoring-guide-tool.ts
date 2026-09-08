'use client';

import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';

import {
  emptyInputSchema,
  readToolAnnotations,
  safely,
  throwIfAborted,
  WorkshopWebMcpError,
} from './draft-tool-runtime';

export function createAuthoringGuideTool(): WebMcpTool {
  return createWebMcpTool({
    name: 'daoyuan.workshop.read_authoring_guide',
    title: '阅读道渊 MOD 创作指南',
    description: '开始创作道渊 MOD 时先阅读本指南，了解原作调研、世界书编写和草稿操作顺序。指南提供 MVU 字段与上游 API 文档链接。',
    inputSchema: emptyInputSchema,
    annotations: readToolAnnotations(),
    execute: (_input, { signal }) => safely('无法读取 MOD 创作指南。', async () => {
      throwIfAborted(signal);
      const url = new URL('/workshop/authoring-guide.md', window.location.origin);
      const response = await fetch(url, {
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'text/markdown' },
        signal,
      });
      const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
      if (
        !response.ok
        || response.redirected
        || (response.url !== '' && response.url !== url.href)
        || mediaType !== 'text/markdown'
      ) {
        throw new WorkshopWebMcpError('AUTHORING_GUIDE_UNAVAILABLE', 'MOD 创作指南暂时不可用。');
      }
      const markdown = await response.text();
      throwIfAborted(signal);
      if (!markdown.trim()) {
        throw new WorkshopWebMcpError('AUTHORING_GUIDE_UNAVAILABLE', 'MOD 创作指南暂时不可用。');
      }
      return { markdown };
    }),
  });
}
