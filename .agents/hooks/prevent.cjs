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
    const reasonText = blockedCommand === NESTING_LIMIT
      ? `Shell scripts nested more than ${MAX_SHELL_DEPTH} levels deep cannot be checked for npm, npx, yarn or bun. Flatten the command and use 'pnpm'. (Attempted command: "${commandLine}")`
      : `The command '${blockedCommand}' is forbidden in this project. ${suggestion} (Attempted command: "${commandLine}")`;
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
// Wrappers mapped to their options that take the next word as a value.
const WRAPPER_COMMANDS = new Map([
  ['sudo', new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-T', '-U', '--user', '--group', '--host', '--prompt', '--close-from', '--chdir', '--role', '--type', '--command-timeout', '--other-user'])],
  ['doas', new Set(['-u', '-C'])],
  // env -S and --split-string are handled by readEnvSplitString.
  ['env', new Set(['-u', '-C', '-P', '--unset', '--chdir'])],
  ['command', new Set()],
  ['builtin', new Set()],
  ['exec', new Set(['-a'])],
  ['nohup', new Set()],
  ['time', new Set(['-f', '-o', '--format', '--output'])],
  ['nice', new Set(['-n', '--adjustment'])],
  ['timeout', new Set(['-s', '-k', '--signal', '--kill-after'])],
  ['xargs', new Set(['-a', '-d', '-E', '-I', '-L', '-n', '-P', '-s', '--arg-file', '--delimiter', '--max-args', '--max-lines', '--max-procs', '--max-chars', '--replace'])]
]);
const SHELL_COMMANDS = new Set(['sh', 'bash', 'zsh', 'dash']);
const SEGMENT_SEPARATORS = new Set([';', '&', '|', '\n']);
const HEREDOC_OPERATOR = /^<<(-?)[ \t]*(\\?)(['"]?)([A-Za-z0-9_.-]+)\3/;
// A redirection word such as `>`, `2>>`, `&>`, `<&`, optionally with its target.
const REDIRECTION = /^(\d*|&)(>>?|<<<|<>|<|>&|<&|>\|)/;
const BARE_REDIRECTION = /^(\d*|&)(>>?|<<<|<>|<|>&|<&|>\|)$/;
const MAX_SHELL_DEPTH = 3;
// Returned for a nested script beyond MAX_SHELL_DEPTH, which is denied unchecked.
const NESTING_LIMIT = Symbol('nesting limit');

/**
 * Checks if the given command line attempts to execute any forbidden command.
 * @param {string} commandLine 
 * @param {number} [depth] Nesting level of `sh -c`, `eval` and `env -S` scripts being checked.
 * @returns {string|symbol|null} The name of the blocked command, NESTING_LIMIT, or null.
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
 * commands; quotes group words; comments are skipped, and so are heredoc
 * bodies unless a shell runs them or they hold substitutions.
 * @param {string} commandLine
 * @returns {string[][]}
 */
function splitCommandSegments(commandLine) {
  const segments = [];
  // Commands interrupted by a $(...) or backtick substitution.
  const outer = [];
  const modes = ['shell'];
  const heredocs = [];
  // Indexes of segments whose output a single `|` feeds to the next one.
  const pipedSegments = new Set();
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
  // Whether the heredoc's command, or one it pipes into, is a shell that
  // reads its script from stdin.
  const feedsShell = segmentIndex => {
    for (let index = segmentIndex; index < segments.length; index++) {
      if (readsScriptFromStdin(segments[index])) return true;
      if (!pipedSegments.has(index)) return false;
    }
    return false;
  };
  // Heredoc bodies are data, except that a shell reading one runs it as a
  // script and an unquoted delimiter still runs the body's $(...) and
  // backtick substitutions.
  const skipHeredocBodies = newlineIndex => {
    let position = newlineIndex + 1;
    for (const { delimiter, stripTabs, quoted, segmentIndex } of heredocs.splice(0)) {
      const body = [];
      while (position < commandLine.length) {
        let lineEnd = commandLine.indexOf('\n', position);
        if (lineEnd === -1) lineEnd = commandLine.length;
        const line = commandLine.slice(position, lineEnd);
        position = lineEnd + 1;
        if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
        body.push(line);
      }
      if (feedsShell(segmentIndex)) {
        segments.push(...splitCommandSegments(body.join('\n')));
        continue;
      }
      if (quoted) continue;
      // A substitution may span several body lines.
      for (const substitution of extractSubstitutions(body.join('\n'))) {
        segments.push(...splitCommandSegments(substitution));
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
    } else if (ch === '<' && !word.endsWith('<') && commandLine[i + 2] !== '<' && HEREDOC_OPERATOR.test(commandLine.slice(i))) {
      // `<<<` is a here-string, not a heredoc.
      const [operator, dash, backslash, quote, delimiter] = HEREDOC_OPERATOR.exec(commandLine.slice(i));
      endWord();
      // The heredoc's command is the segment being read, pushed at this index.
      heredocs.push({ delimiter, stripTabs: dash === '-', quoted: Boolean(backslash || quote), segmentIndex: segments.length });
      i += operator.length - 1;
    } else if (ch === '\n') {
      endSegment();
      if (heredocs.length) i = skipHeredocBodies(i);
    } else if (ch === '&' && (next === '>' || /[<>]$/.test(word))) {
      // `&>` and `>&` are redirections, not background separators.
      word += ch;
      inWord = true;
    } else if (SEGMENT_SEPARATORS.has(ch)) {
      endSegment();
      if (ch === '|' && next !== '|' && commandLine[i - 1] !== '|') pipedSegments.add(segments.length - 1);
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
 * Collects the scripts of the $(...) and backtick substitutions in text that
 * the shell expands, such as an unquoted heredoc body.
 * @param {string} text
 * @returns {string[]}
 */
function extractSubstitutions(text) {
  const substitutions = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
    } else if (ch === '$' && text[i + 1] === '(') {
      let depth = 1;
      let end = i + 2;
      for (; end < text.length && depth; end++) {
        if (text[end] === '(') depth++;
        else if (text[end] === ')') depth--;
      }
      substitutions.push(text.slice(i + 2, depth ? end : end - 1));
      i = end - 1;
    } else if (ch === '`') {
      let end = text.indexOf('`', i + 1);
      if (end === -1) end = text.length;
      substitutions.push(text.slice(i + 1, end));
      i = end;
    }
  }
  return substitutions;
}

/**
 * Reads the value of a GNU `env -S`/`--split-string` option, which env splits
 * into the command and its first arguments.
 * @param {string} word The option word.
 * @param {string|undefined} next The word after it.
 * @returns {{value: string, consumesNext: boolean}|null}
 */
function readEnvSplitString(word, next) {
  if (word === '-S' || word === '--split-string') return { value: next ?? '', consumesNext: true };
  if (/^-S./.test(word)) return { value: word.slice(2), consumesNext: false };
  if (word.startsWith('--split-string=')) return { value: word.slice('--split-string='.length), consumesNext: false };
  return null;
}

/**
 * Returns the command name of an executable word, without its directory.
 * @param {string} word
 * @returns {string}
 */
function commandName(word) {
  return word.slice(word.lastIndexOf('/') + 1);
}

/**
 * Locates the executable of one simple command past redirections,
 * assignments, prefix words and wrappers such as `env` or `sudo` with their
 * options. An `env -S` split string replaces the words being resolved.
 * @param {string[]} words
 * @param {number} depth
 * @returns {{words: string[], index: number, depth: number, tooDeep?: boolean}}
 *   The words resolved, the executable's index in them or -1, and the
 *   nesting depth reached.
 */
function locateExecutable(words, depth) {
  let wrapper = null;
  // Options of the wrapper being skipped whose value is the next word.
  let wrapperOptions = null;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (REDIRECTION.test(word)) {
      // A bare operator such as `>` takes the next word as its target.
      if (BARE_REDIRECTION.test(word)) i++;
      continue;
    }
    if (PREFIX_WORDS.has(word) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) continue;
    if (wrapperOptions && word.startsWith('-')) {
      const splitString = wrapper === 'env' ? readEnvSplitString(word, words[i + 1]) : null;
      if (splitString) {
        if (depth >= MAX_SHELL_DEPTH) return { words, index: -1, depth, tooDeep: true };
        const rest = words.slice(i + (splitString.consumesNext ? 2 : 1));
        return locateExecutable(['env', ...splitCommandSegments(splitString.value).flat(), ...rest], depth + 1);
      }
      if (word === '--') wrapperOptions = null;
      else if (wrapperOptions.has(word)) i++;
      continue;
    }
    if (wrapperOptions && /^\d+(\.\d+)?[smhd]?$/.test(word)) continue;

    const name = commandName(word);
    if (WRAPPER_COMMANDS.has(name)) {
      wrapper = name;
      wrapperOptions = WRAPPER_COMMANDS.get(name);
      continue;
    }
    return { words, index: i, depth };
  }
  return { words, index: -1, depth };
}

/**
 * Checks one simple command: its executable, the script of `sh -c`, and the
 * arguments of `eval`, which it runs as a shell command.
 * @param {string[]} words
 * @param {number} depth
 * @returns {string|symbol|null}
 */
function findBlockedExecutable(words, depth) {
  const located = locateExecutable(words, depth);
  if (located.tooDeep) return NESTING_LIMIT;
  if (located.index === -1) return null;

  const { index } = located;
  const resolved = located.words;
  const name = commandName(resolved[index]);
  if (Object.hasOwn(BLOCKED_COMMANDS, name)) return name;

  let script = null;
  if (name === 'eval') {
    script = resolved.slice(index + 1).join(' ');
  } else if (SHELL_COMMANDS.has(name)) {
    const scriptFlag = resolved.findIndex((arg, position) => position > index && /^-[a-z]*c[a-z]*$/.test(arg));
    if (scriptFlag !== -1 && resolved[scriptFlag + 1] !== undefined) script = resolved[scriptFlag + 1];
  }
  if (script === null) return null;
  if (located.depth >= MAX_SHELL_DEPTH) return NESTING_LIMIT;
  return checkBlockedCommand(script, located.depth + 1);
}

/**
 * Whether a simple command is a shell that reads its script from stdin: no
 * `-c` script and no script file operand, or an explicit `-s`.
 * @param {string[]} words
 * @returns {boolean}
 */
function readsScriptFromStdin(words) {
  const { words: resolved, index } = locateExecutable(words, 0);
  if (index === -1 || !SHELL_COMMANDS.has(commandName(resolved[index]))) return false;
  for (let i = index + 1; i < resolved.length; i++) {
    const arg = resolved[i];
    if (REDIRECTION.test(arg)) {
      if (BARE_REDIRECTION.test(arg)) i++;
      continue;
    }
    if (/^-[a-z]*c[a-z]*$/.test(arg)) return false;
    if (/^-[a-z]*s[a-z]*$/.test(arg)) return true;
    // After `--`, a following word is the script file.
    if (arg === '--') return resolved[i + 1] === undefined;
    // -o and -O take an option name.
    if (/^[-+][oO]$/.test(arg)) {
      i++;
      continue;
    }
    if (!arg.startsWith('-') && !arg.startsWith('+')) return false;
  }
  return true;
}
