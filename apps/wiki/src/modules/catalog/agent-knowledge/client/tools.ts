import {
  agentKnowledgeReadInputSchema,
  agentKnowledgeSearchPageInputSchema,
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
  WIKI_AGENT_KNOWLEDGE_READ_DESCRIPTION,
  WIKI_AGENT_KNOWLEDGE_READ_TITLE,
  WIKI_AGENT_KNOWLEDGE_SEARCH_DESCRIPTION,
  WIKI_AGENT_KNOWLEDGE_SEARCH_TITLE,
  type WikiAgentKnowledgeFetch,
} from '@daoyuan/catalog/agent-knowledge';
import {
  createWebMcpTool,
  type WebMcpTool,
} from '@daoyuan/webmcp/registration';

export type WikiAgentKnowledgeToolOptions = Readonly<{
  origin: string;
  fetch?: WikiAgentKnowledgeFetch;
}>;

const KNOWLEDGE_TOOL_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  untrustedContentHint: true,
});

export function createWikiAgentKnowledgeTools(
  options: WikiAgentKnowledgeToolOptions,
): readonly WebMcpTool[] {
  return [
    createWebMcpTool({
      name: 'daoyuan.wiki.search',
      title: WIKI_AGENT_KNOWLEDGE_SEARCH_TITLE,
      description: WIKI_AGENT_KNOWLEDGE_SEARCH_DESCRIPTION,
      inputSchema: agentKnowledgeSearchPageInputSchema,
      annotations: KNOWLEDGE_TOOL_ANNOTATIONS,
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
      annotations: KNOWLEDGE_TOOL_ANNOTATIONS,
      execute: (input, { signal }) => readWikiAgentKnowledge(
        input,
        options,
        signal,
      ),
    }),
  ];
}
