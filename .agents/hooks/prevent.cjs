#!/usr/bin/env node

// Map of forbidden commands to their specific suggestions or reasons
const BLOCKED_COMMANDS = {
  npm: "Please use 'pnpm' instead.",
  yarn: "Please use 'pnpm' instead.",
  bun: "Please use 'pnpm' instead.",
  npx: "Please use 'pnpm dlx' or 'pnpm exec' instead."
};

let inputData = '';
process.stdin.on('data', chunk => {
  inputData += chunk;
});

process.stdin.on('end', () => {
  let blockedCommand = null;
  let commandLine = '';

  try {
    if (inputData.trim()) {
      const input = JSON.parse(inputData);

      // Safely extract CommandLine from various potential JSON paths
      commandLine =
        (input.toolCall && input.toolCall.args && input.toolCall.args.CommandLine) ||
        (input.tool_input && input.tool_input.CommandLine) ||
        (input.tool_input && input.tool_input.command) ||
        (input.toolInput && input.toolInput.CommandLine) ||
        (input.toolInput && input.toolInput.command) ||
        (input.args && input.args.CommandLine) ||
        input.CommandLine ||
        input.command ||
        '';

      blockedCommand = checkBlockedCommand(commandLine);
    }
  } catch (err) {
    console.error('Error parsing hook input in prevent.cjs:', err);
  }

  if (blockedCommand) {
    const suggestion = BLOCKED_COMMANDS[blockedCommand] || "Please use 'pnpm' instead.";
    const reasonText = `The command '${blockedCommand}' is forbidden in this project. ${suggestion} (Attempted command: "${commandLine}")`;
    const response = {
      decision: 'deny',
      reason: reasonText,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reasonText
      }
    };
    console.log(JSON.stringify(response));
    process.exit(0);
  }

  // Defer or allow other commands
  const response = {
    decision: 'allow',
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow'
    }
  };
  console.log(JSON.stringify(response));
  process.exit(0);
});

/**
 * Checks if the given command line attempts to execute any forbidden command.
 * @param {string} commandLine 
 * @returns {string|null} The name of the blocked command if found, otherwise null.
 */
function checkBlockedCommand(commandLine) {
  const trimmed = commandLine.trim();
  if (!trimmed) return null;

  // Split by command separators (e.g. ;, &&, ||, |) to check each chained command
  const subcommands = trimmed.split(/[;&|]+/);

  for (let cmd of subcommands) {
    cmd = cmd.trim();
    if (!cmd) continue;

    // Tokenize the command by whitespace
    const tokens = cmd.split(/\s+/);
    if (tokens.length === 0) continue;

    let commandExecutable = tokens[0];

    // Check if running via sudo
    if (commandExecutable === 'sudo' && tokens.length > 1) {
      commandExecutable = tokens[1];
    }

    // Check if the command executable is in the blocked list
    if (commandExecutable in BLOCKED_COMMANDS) {
      return commandExecutable;
    }
  }

  return null;
}
