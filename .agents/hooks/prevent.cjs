#!/usr/bin/env node

// A safeguard against using the wrong package manager by accident. It covers
// the command shapes agents commonly produce, not deliberate evasion.

// Map of forbidden commands to their specific suggestions or reasons
const BLOCKED_COMMANDS = {
  npm: "Please use 'pnpm' instead.",
  yarn: "Please use 'pnpm' instead.",
  bun: "Please use 'pnpm' instead.",
  npx: "Please use 'pnpm dlx' or 'pnpm exec' instead."
};

// Words that may come before the real executable.
const WRAPPER_COMMANDS = new Set(['sudo', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'xargs']);
const SHELL_KEYWORDS = new Set(['!', '{', 'if', 'then', 'elif', 'else', 'while', 'until', 'do']);
const SHELL_COMMANDS = new Set(['sh', 'bash', 'zsh', 'dash']);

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
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reasonText
      }
    };
    console.log(JSON.stringify(response));
    process.exit(0);
  }

  // Silent success is the documented no-op allow path.
  process.exit(0);
});

/**
 * Checks if the given command line attempts to execute any forbidden command.
 * @param {string} commandLine
 * @param {number} [depth] Nesting level of `sh -c` and `eval` scripts.
 * @returns {string|null} The name of the blocked command if found, otherwise null.
 */
function checkBlockedCommand(commandLine, depth = 0) {
  for (const words of splitCommands(stripHeredocBodies(commandLine))) {
    const blocked = findBlockedExecutable(words, depth);
    if (blocked) return blocked;
  }
  return null;
}

/**
 * Removes heredoc bodies, which are input data such as commit messages.
 * @param {string} commandLine
 * @returns {string}
 */
function stripHeredocBodies(commandLine) {
  return commandLine.replace(/(?<!<)<<(?!<)-?[ \t]*(['"]?)([\w.-]+)\1([^\n]*)\n[\s\S]*?^\t*\2$/gm, '$3');
}

/**
 * Splits a command line into commands, each a list of words. Newlines, `;`,
 * `&`, `|`, parentheses, `$(` and backticks separate commands; quoted text
 * stays inside one word.
 * @param {string} commandLine
 * @returns {string[][]}
 */
function splitCommands(commandLine) {
  const commands = [];
  let words = [];
  let word = '';
  let quote = null;

  const endWord = () => {
    if (word) words.push(word);
    word = '';
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };

  for (let i = 0; i < commandLine.length; i++) {
    const ch = commandLine[i];
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '\\') {
      // A backslash-newline continues the line.
      if (commandLine[i + 1] !== '\n') word += commandLine[i + 1] ?? '';
      i++;
    } else if (';&|\n()`'.includes(ch)) {
      endCommand();
    } else if (ch === '$' && commandLine[i + 1] === '(') {
      endCommand();
      i++;
    } else if (/\s/.test(ch)) {
      endWord();
    } else {
      word += ch;
    }
  }
  endCommand();
  return commands;
}

/**
 * Finds the executable of one command past assignments, keywords and common
 * wrappers, and checks the scripts given to `sh -c` and `eval`.
 * @param {string[]} words
 * @param {number} depth
 * @returns {string|null}
 */
function findBlockedExecutable(words, depth) {
  let afterWrapper = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (SHELL_KEYWORDS.has(word) || /^\w+=/.test(word)) continue;
    if (afterWrapper && word.startsWith('-')) continue;

    const name = word.slice(word.lastIndexOf('/') + 1);
    if (WRAPPER_COMMANDS.has(name)) {
      afterWrapper = true;
      continue;
    }
    if (Object.hasOwn(BLOCKED_COMMANDS, name)) return name;

    if (depth < 2 && name === 'eval') return checkBlockedCommand(words.slice(i + 1).join(' '), depth + 1);
    if (depth < 2 && SHELL_COMMANDS.has(name)) {
      const scriptFlag = words.findIndex((arg, index) => index > i && /^-\w*c$/.test(arg));
      if (scriptFlag !== -1 && words[scriptFlag + 1]) return checkBlockedCommand(words[scriptFlag + 1], depth + 1);
    }
    return null;
  }
  return null;
}
