import agentFriendlyPolicy from '#publishing/agent-friendly';

const enabled = agentFriendlyPolicy.isAgentFriendlyEnabled(process.env);
console.log(`Agent-friendly Markdown is ${enabled ? 'enabled' : 'disabled'}.`);
