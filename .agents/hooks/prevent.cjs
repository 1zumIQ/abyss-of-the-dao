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

// Words that only introduce or wrap the command that follows them.
const PREFIX_WORDS = new Set(['!', '{', '}', 'if', 'then', 'elif', 'else', 'while', 'until', 'do']);
const WRAPPER_COMMANDS = new Set(['sudo', 'doas', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'timeout', 'xargs']);
const SHELL_COMMANDS = new Set(['sh', 'bash', 'zsh', 'dash']);
const SEGMENT_SEPARATORS = new Set([';', '&', '|', '\n']);
const HEREDOC_OPERATOR = /^<<(-?)[ \t]*(['"]?)([A-Za-z0-9_.-]+)\2/;
const MAX_SHELL_DEPTH = 3;

/**
 * Checks if the given command line attempts to execute any forbidden command.
 * @param {string} commandLine 
 * @param {number} [depth] Nesting level of `sh -c` scripts being checked.
 * @returns {string|null} The name of the blocked command if found, otherwise null.
 */
function checkBlockedCommand(commandLine, depth = 0) {
  for (const words of splitCommandSegments(commandLine)) {
    const blocked = findBlockedExecutable(words, depth);
    if (blocked) return blocked;
  }
  return null;
}

/**
 * Splits a shell command line into simple commands, each a list of words.
 * Newlines, `;`, `&`, `|`, subshells, `$(...)` and backticks start new
 * commands; quotes group words; comments and heredoc bodies are skipped.
 * @param {string} commandLine
 * @returns {string[][]}
 */
function splitCommandSegments(commandLine) {
  const segments = [];
  // Commands interrupted by a $(...) or backtick substitution.
  const outer = [];
  const modes = ['shell'];
  const heredocs = [];
  let words = [];
  let word = '';
  let inWord = false;

  const endWord = () => {
    if (!inWord) return;
    words.push(word);
    word = '';
    inWord = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length) segments.push(words);
    words = [];
  };
  const openSubstitution = mode => {
    outer.push({ words, word });
    words = [];
    word = '';
    inWord = false;
    modes.push(mode);
  };
  const closeSubstitution = () => {
    endSegment();
    ({ words, word } = outer.pop());
    // The substitution's output continues the outer word.
    inWord = true;
    modes.pop();
  };
  const skipHeredocBodies = newlineIndex => {
    let position = newlineIndex + 1;
    for (const { delimiter, stripTabs } of heredocs.splice(0)) {
      while (position < commandLine.length) {
        let lineEnd = commandLine.indexOf('\n', position);
        if (lineEnd === -1) lineEnd = commandLine.length;
        const line = commandLine.slice(position, lineEnd);
        position = lineEnd + 1;
        if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
      }
    }
    return position - 1;
  };

  for (let i = 0; i < commandLine.length; i++) {
    const ch = commandLine[i];
    const next = commandLine[i + 1];
    const mode = modes[modes.length - 1];

    if (mode === 'single') {
      if (ch === "'") modes.pop();
      else word += ch;
      continue;
    }

    if (mode === 'double') {
      if (ch === '"') {
        modes.pop();
      } else if (ch === '\\') {
        word += next ?? '';
        i++;
      } else if (ch === '$' && next === '(') {
        i++;
        openSubstitution('substitution');
      } else if (ch === '`') {
        openSubstitution('backtick');
      } else {
        word += ch;
      }
      continue;
    }

    if (ch === '\\') {
      // A backslash-newline continues the line.
      if (next !== '\n') {
        word += next ?? '';
        inWord = true;
      }
      i++;
    } else if (ch === "'" || ch === '"') {
      modes.push(ch === "'" ? 'single' : 'double');
      inWord = true;
    } else if (ch === '#' && !inWord) {
      while (i + 1 < commandLine.length && commandLine[i + 1] !== '\n') i++;
    } else if (ch === '<' && HEREDOC_OPERATOR.test(commandLine.slice(i))) {
      const [operator, dash, , delimiter] = HEREDOC_OPERATOR.exec(commandLine.slice(i));
      endWord();
      heredocs.push({ delimiter, stripTabs: dash === '-' });
      i += operator.length - 1;
    } else if (ch === '\n') {
      endSegment();
      if (heredocs.length) i = skipHeredocBodies(i);
    } else if (SEGMENT_SEPARATORS.has(ch)) {
      endSegment();
    } else if (ch === '$' && next === '(') {
      i++;
      openSubstitution('substitution');
    } else if (ch === '`') {
      if (mode === 'backtick') closeSubstitution();
      else openSubstitution('backtick');
    } else if (ch === '(') {
      endSegment();
      modes.push('subshell');
    } else if (ch === ')') {
      if (mode === 'substitution') {
        closeSubstitution();
      } else {
        endSegment();
        if (mode === 'subshell') modes.pop();
      }
    } else if (/\s/.test(ch)) {
      endWord();
    } else {
      word += ch;
      inWord = true;
    }
  }

  // Unterminated quotes or substitutions still yield the words read so far.
  endSegment();
  while (outer.length) {
    ({ words, word } = outer.pop());
    inWord = word !== '';
    endSegment();
  }
  return segments;
}

/**
 * Resolves the executable of one simple command past assignments, prefix
 * words and wrappers such as `env` or `sudo`, and checks `sh -c` scripts.
 * @param {string[]} words
 * @param {number} depth
 * @returns {string|null}
 */
function findBlockedExecutable(words, depth) {
  let afterWrapper = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (PREFIX_WORDS.has(word) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) continue;
    if (afterWrapper && (word.startsWith('-') || /^\d+(\.\d+)?[smhd]?$/.test(word))) continue;

    const name = word.slice(word.lastIndexOf('/') + 1);
    if (WRAPPER_COMMANDS.has(name)) {
      afterWrapper = true;
      continue;
    }
    if (Object.hasOwn(BLOCKED_COMMANDS, name)) return name;

    if (SHELL_COMMANDS.has(name) && depth < MAX_SHELL_DEPTH) {
      const scriptFlag = words.findIndex((arg, index) => index > i && /^-[a-z]*c[a-z]*$/.test(arg));
      if (scriptFlag !== -1 && words[scriptFlag + 1] !== undefined) {
        return checkBlockedCommand(words[scriptFlag + 1], depth + 1);
      }
    }
    return null;
  }
  return null;
}
