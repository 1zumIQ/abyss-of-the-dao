import {
  Children,
  isValidElement,
  type ReactNode,
} from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const isAgentFriendlyEnabled = vi.hoisted(() => vi.fn());
const webMcpComponent = vi.hoisted(() => vi.fn(() => null));

vi.mock('#publishing/agent-friendly', () => ({ isAgentFriendlyEnabled }));
vi.mock(
  '@/modules/catalog/agent-knowledge/client/WikiAgentKnowledgeWebMcp',
  () => ({ WikiAgentKnowledgeWebMcp: webMcpComponent }),
);
vi.mock('next/font/google', () => ({
  Noto_Sans_SC: () => ({ variable: '--font-sans' }),
  Noto_Serif_SC: () => ({ variable: '--font-serif' }),
}));

import RootLayout from './layout';

function findWebMcpProps(node: ReactNode): Readonly<{ enabled: boolean }> | null {
  if (!isValidElement(node)) return null;
  if (node.type === webMcpComponent) {
    return node.props as Readonly<{ enabled: boolean }>;
  }
  const props = node.props as Readonly<{ children?: ReactNode }>;
  for (const child of Children.toArray(props.children)) {
    const result = findWebMcpProps(child);
    if (result) return result;
  }
  return null;
}

describe('Wiki root Agent knowledge registration composition', () => {
  beforeEach(() => {
    isAgentFriendlyEnabled.mockReset();
  });

  it('wires root WebMCP registration only when Agent-friendly publishing is enabled', () => {
    isAgentFriendlyEnabled.mockReturnValue(true);

    const root = RootLayout({ children: null });

    expect(findWebMcpProps(root)).toEqual({ enabled: true });
  });

  it('fails closed for disabled or invalid Agent-friendly configuration', () => {
    isAgentFriendlyEnabled.mockReturnValueOnce(false);
    expect(findWebMcpProps(RootLayout({ children: null }))).toEqual({
      enabled: false,
    });

    isAgentFriendlyEnabled.mockImplementationOnce(() => {
      throw new Error('invalid flag');
    });
    expect(findWebMcpProps(RootLayout({ children: null }))).toEqual({
      enabled: false,
    });
  });
});
