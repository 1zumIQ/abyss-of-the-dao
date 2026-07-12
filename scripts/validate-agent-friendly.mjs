import agentFriendlyPolicy from '../src/config/agent-friendly.cjs';

const enabled = agentFriendlyPolicy.isAgentFriendlyEnabled();
console.log(`Agent-friendly Markdown is ${enabled ? 'enabled' : 'disabled'}.`);
