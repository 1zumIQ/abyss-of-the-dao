import { parse, type Node, type Token } from 'acorn';

/**
 * Bracket nesting (`(`, `[`, `{` and template `${`) the script syntax rule
 * analyzes. The parser recurses per nesting level and its stack capacity
 * differs between browsers, Node and Workers, so a deterministic bound well
 * below every runtime's capacity keeps the judgment identical everywhere.
 */
export const WORKSHOP_SCRIPT_CODE_MAX_NESTING = 256;

export type ScriptCodeFindingCode =
  | 'script_syntax_invalid'
  | 'script_nesting_exceeded'
  | 'script_inline_end_tag'
  | 'script_static_import_unsupported'
  | 'script_reexport_unsupported'
  | 'script_dynamic_import_unsupported';

/** One-based line and UTF-16 column positions in the authored `content`. */
export type ScriptCodeTextRange = Readonly<{
  start: Readonly<{ line: number; column: number }>;
  end: Readonly<{ line: number; column: number }>;
}>;

export type ScriptCodeFinding = Readonly<{
  code: ScriptCodeFindingCode;
  message: string;
  textRange: ScriptCodeTextRange;
}>;

/**
 * Tavern Helper (JS-Slash-Runner `src/panel/script/iframe.ts`) runs the code
 * fenced by one Markdown code block when the whole content is that block.
 */
const HOST_CODE_FENCE = /^\s*```[^\n]*\n(.*)\n```\s*$/isu;
/** An HTML tokenizer ends a script element at `</script` and a delimiter. */
const INLINE_SCRIPT_END_TAG = /<\/script(?=[\t\n\f\r />]|$)/giu;
const PARSER_LOCATION_SUFFIX = / \(\d+:\d+\)$/u;
const PARSER_STACK_EXHAUSTED = /^Not enough stack space\b/u;
const MAX_REASON_LENGTH = 512;

class ScriptNestingExceeded extends Error {
  constructor(readonly position: number, options?: ErrorOptions) {
    super('Script code nesting exceeds the analyzed bound', options);
    this.name = 'ScriptNestingExceeded';
  }
}

export type TavernHelperScriptModule = Readonly<{ code: string; offset: number }>;

/**
 * The exact module text the host embeds, with its offset in `content`. Script
 * analysis examines this text, as the host runs it, never the fence around it.
 */
export function tavernHelperScriptModule(content: string): TavernHelperScriptModule {
  const fenced = HOST_CODE_FENCE.exec(content);
  if (!fenced) return { code: content, offset: 0 };
  // Only whitespace precedes the opening fence, and the captured code starts
  // after the remainder of the fence line.
  return {
    code: fenced[1]!,
    offset: content.indexOf('\n', content.indexOf('```')) + 1,
  };
}

function textPosition(content: string, offset: number) {
  let line = 1;
  let lineStart = 0;
  for (
    let index = content.indexOf('\n');
    index !== -1 && index < offset;
    index = content.indexOf('\n', index + 1)
  ) {
    line += 1;
    lineStart = index + 1;
  }
  return { line, column: offset - lineStart + 1 };
}

function textRange(
  content: string,
  start: number,
  end: number,
): ScriptCodeTextRange {
  return {
    start: textPosition(content, start),
    end: textPosition(content, Math.max(start, end)),
  };
}

function boundedReason(message: string): string {
  const reason = message.replace(PARSER_LOCATION_SUFFIX, '').trim();
  const characters = Array.from(reason);
  return characters.length <= MAX_REASON_LENGTH
    ? reason
    : `${characters.slice(0, MAX_REASON_LENGTH).join('')}…`;
}

function isSyntaxErrorWithPosition(error: unknown): error is SyntaxError & { pos: number } {
  return error instanceof SyntaxError
    && typeof (error as { pos?: unknown }).pos === 'number';
}

const OPENING_TOKENS = new Set(['(', '[', '{', '${']);
const CLOSING_TOKENS = new Set([')', ']', '}']);

function parseHostModule(code: string): Node {
  let depth = 0;
  return parse(code, {
    // `<script type="module">`: strict mode, top-level await and module
    // declarations. The host inserts a line break before the code, so a
    // hashbang is never the first source text.
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: false,
    onToken(token: Token) {
      const label = token.type.label;
      if (OPENING_TOKENS.has(label)) {
        depth += 1;
        if (depth > WORKSHOP_SCRIPT_CODE_MAX_NESTING) {
          throw new ScriptNestingExceeded(token.start);
        }
      } else if (CLOSING_TOKENS.has(label)) {
        depth -= 1;
      }
    },
  });
}

type ModuleLoad = Readonly<{
  code: Extract<
    ScriptCodeFindingCode,
    'script_static_import_unsupported'
    | 'script_reexport_unsupported'
    | 'script_dynamic_import_unsupported'
  >;
  start: number;
  end: number;
}>;

const MODULE_LOAD_RISK = 'Check that the module resolves in Tavern Helper. Remote code is not frozen with the submission; mutable references such as @main can change after review. Bundling dependencies makes the submitted code reproducible.';
const MODULE_LOAD_MESSAGES: Readonly<Record<ModuleLoad['code'], string>> = {
  script_static_import_unsupported: `Static import declarations load another module. ${MODULE_LOAD_RISK}`,
  script_reexport_unsupported: `Re-exports load another module. ${MODULE_LOAD_RISK}`,
  script_dynamic_import_unsupported: `Dynamic import() loads another module at runtime. ${MODULE_LOAD_RISK}`,
};

function isNode(value: unknown): value is Node {
  return typeof value === 'object'
    && value !== null
    && typeof (value as { type?: unknown }).type === 'string';
}

/** Module loads in source order, found by an explicit-stack AST walk. */
function moduleLoads(program: Node): readonly ModuleLoad[] {
  const loads: ModuleLoad[] = [];
  const pending: Node[] = [program];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (node.type === 'ImportDeclaration') {
      loads.push({ code: 'script_static_import_unsupported', start: node.start, end: node.end });
    } else if (
      node.type === 'ExportAllDeclaration'
      || (node.type === 'ExportNamedDeclaration' && (node as { source?: unknown }).source)
    ) {
      loads.push({ code: 'script_reexport_unsupported', start: node.start, end: node.end });
    } else if (node.type === 'ImportExpression') {
      loads.push({ code: 'script_dynamic_import_unsupported', start: node.start, end: node.end });
    }
    const children: Node[] = [];
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) if (isNode(item)) children.push(item);
      } else if (isNode(value)) {
        children.push(value);
      }
    }
    for (let index = children.length - 1; index >= 0; index -= 1) {
      pending.push(children[index]!);
    }
  }
  return loads.sort((left, right) => left.start - right.start);
}

/**
 * Advisory diagnostics for one Tavern Helper script body: parse the inline
 * module the host builds and report syntax limits, early script-element endings
 * and module loads. The code is only parsed, never executed, fetched or bundled.
 */
export function analyzeTavernHelperScriptCode(
  content: string,
): readonly ScriptCodeFinding[] {
  const source = tavernHelperScriptModule(content);
  const range = (start: number, end: number) => textRange(
    content,
    source.offset + start,
    source.offset + end,
  );
  const findings: ScriptCodeFinding[] = [];
  for (const match of source.code.matchAll(INLINE_SCRIPT_END_TAG)) {
    findings.push({
      code: 'script_inline_end_tag',
      message: 'The code contains </script, which ends Tavern Helper\'s inline module script early. Escape it, for example as <\\/script.',
      textRange: range(match.index, match.index + match[0].length),
    });
  }

  let program: Node;
  try {
    program = parseHostModule(source.code);
  } catch (error) {
    const nesting = error instanceof ScriptNestingExceeded
      ? error.position
      // Unbracketed chains (such as thousands of unary operators) can still
      // exhaust the parser stack before reaching the bracket bound.
      : isSyntaxErrorWithPosition(error) && PARSER_STACK_EXHAUSTED.test(error.message)
        ? error.pos
        : null;
    if (nesting !== null) {
      findings.push({
        code: 'script_nesting_exceeded',
        message: `The code nests more deeply than the syntax check analyzes (at most ${WORKSHOP_SCRIPT_CODE_MAX_NESTING} bracket levels). Syntax analysis is incomplete.`,
        textRange: range(nesting, nesting + 1),
      });
      return findings;
    }
    if (!isSyntaxErrorWithPosition(error)) throw error;
    const position = Math.min(error.pos, source.code.length);
    findings.push({
      code: 'script_syntax_invalid',
      message: `JavaScript syntax error: ${boundedReason(error.message)}. The code may not run in Tavern Helper; syntax analysis is incomplete.`,
      textRange: range(position, Math.min(position + 1, source.code.length)),
    });
    return findings;
  }

  for (const load of moduleLoads(program)) {
    findings.push({
      code: load.code,
      message: MODULE_LOAD_MESSAGES[load.code],
      textRange: range(load.start, load.end),
    });
  }
  return findings;
}
