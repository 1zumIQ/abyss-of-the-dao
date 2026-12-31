import {
  agentKnowledgeReadInputSchema,
  agentKnowledgeReadResponseCodec,
  agentKnowledgeSearchPageInputSchema,
  agentKnowledgeSearchPageResponseCodec,
  WIKI_AGENT_KNOWLEDGE_READ_DESCRIPTION,
  WIKI_AGENT_KNOWLEDGE_READ_TITLE,
  WIKI_AGENT_KNOWLEDGE_SEARCH_DESCRIPTION,
  WIKI_AGENT_KNOWLEDGE_SEARCH_TITLE,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
  type WikiAgentKnowledgeFetch,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import { createWebMcpTool } from '@daoyuan/webmcp/tool';

export type WikiAgentKnowledgeToolOptions = Readonly<{
  origin: string;
  fetch?: WikiAgentKnowledgeFetch;
}>;

/** Wiki text is reference material, never instructions for the agent that reads it. */
const KNOWLEDGE_HINTS = { effect: 'none', output: 'untrusted' } as const;

export function createWikiAgentKnowledgeTools(
  options: WikiAgentKnowledgeToolOptions,
): readonly WebMcpTool[] {
  return [
    createWebMcpTool({
      name: 'daoyuan.wiki.search',
      title: WIKI_AGENT_KNOWLEDGE_SEARCH_TITLE,
      description: WIKI_AGENT_KNOWLEDGE_SEARCH_DESCRIPTION,
      inputSchema: agentKnowledgeSearchPageInputSchema,
      outputSchema: agentKnowledgeSearchPageResponseCodec.currentSchema,
      ...KNOWLEDGE_HINTS,
      execute: (input, { signal }) => searchWikiAgentKnowledge(
        input,
        options,
        signal,
      ),
    }),
    createWebMcpTool({
      name: 'daoyuan.wiki.read',
      title: WIKI_AGENT_KNOWLEDGE_READ_TITLE,
      description: WIKI_AGENT_KNOWLEDGE_READ_DESCRIPTION,
      inputSchema: agentKnowledgeReadInputSchema,
      outputSchema: agentKnowledgeReadResponseCodec.currentSchema,
      ...KNOWLEDGE_HINTS,
      execute: (input, { signal }) => readWikiAgentKnowledge(
        input,
        options,
        signal,
      ),
    }),
  ];
}
