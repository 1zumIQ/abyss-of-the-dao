/**
 * Script Review's Sandbox runner: runs one analysis tool over one source text
 * and prints one JSON result. Node runs this file as it is (erasable syntax
 * only) inside the Sandbox image, whose copy must stay identical; it never
 * executes the analysed code itself.
 */
import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { fileURLToPath } from 'node:url';

import { AstAnalyser, DefaultCollectableSet } from '@nodesecure/js-x-ray';
import { parse } from 'acorn';
import { webcrack } from 'webcrack';

import type {
  ScriptReviewRunnerEnvelope,
  ScriptReviewRunnerJob,
  ScriptReviewRunnerOutput,
  ScriptReviewRunnerSpan,
} from '@daoyuan/script-review/workflow/sandbox';

/** The protocol version this runner reads and writes; its Envelope type fails to compile on any other. */
const PROTOCOL_VERSION = 1;
/** Derived code per script, in UTF-16 units, that keeps each result and stored view within Durable Object RPC limits. */
const MAX_OUTPUT_LENGTH = 8 * 1024 * 1024;
const INDICATOR_KINDS = ['url', 'ip', 'dependency'] as const;
// Positions and raw spellings: formatting and quoting never make output useful.
const IGNORED_AST_KEYS = new Set(['start', 'end', 'raw']);

type Position = readonly [number, number];
type Span = readonly [Position, Position];

function toolVersion(name: string): string {
  const manifest = findPackageJSON(name, import.meta.url);
  if (manifest === undefined) throw new Error(`${name} is not installed`);
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
}

function isSpan(location: unknown): location is Span {
  return Array.isArray(location) && Array.isArray(location[0]) && typeof location[0][0] === 'number';
}

/** JS-X-Ray spans, without its line-0 placeholder for findings about the whole file. */
function spansOf(location: unknown): ScriptReviewRunnerSpan[] {
  const spans = isSpan(location) ? [location] : Array.isArray(location) ? location.filter(isSpan) : [];
  return spans
    .filter(([[line]]) => line > 0)
    .map(([[startLine, startColumn], [endLine, endColumn]]) => ({
      start: { line: startLine, column: startColumn },
      end: { line: endLine, column: endColumn },
    }));
}

function scan(code: string): ScriptReviewRunnerOutput {
  const indicators = INDICATOR_KINDS.map((kind) => new DefaultCollectableSet(kind));
  let report: ReturnType<AstAnalyser['analyse']>;
  try {
    report = new AstAnalyser({ sensitivity: 'aggressive', collectables: indicators }).analyse(code);
  } catch (error) {
    // The parser's error extends SyntaxError: code it cannot read leaves that script unanalysed.
    if (error instanceof SyntaxError) return { ok: false, reason: 'parse_failed' };
    throw error;
  }
  return {
    ok: true,
    operation: 'scan',
    version: toolVersion('@nodesecure/js-x-ray'),
    warnings: report.warnings.map((warning) => ({
      kind: warning.kind,
      value: warning.value,
      severity: warning.severity,
      spans: spansOf(warning.location),
    })),
    indicators: indicators.flatMap((set) => set.toJSON().entries.map((entry) => ({
      kind: set.type as (typeof INDICATOR_KINDS)[number],
      value: entry.value,
      spans: entry.locations.flatMap(({ location }) => spansOf(location)),
    }))).filter(({ spans }) => spans.length > 0),
  };
}

function parseModule(code: string): unknown {
  try {
    return parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  } catch {
    return null;
  }
}

/** Whether two programs have the same syntax tree, apart from positions and raw spellings. */
function sameProgram(left: string, right: string): boolean {
  const before = parseModule(left);
  const after = parseModule(right);
  if (before === null || after === null) return false;
  // Iterative, since long operator chains nest deeper than the call stack allows.
  const pending: [unknown, unknown][] = [[before, after]];
  while (pending.length > 0) {
    const [a, b] = pending.pop()!;
    if (a === b) continue;
    if (a instanceof RegExp || b instanceof RegExp) {
      // A literal's `regex` field carries the pattern and flags.
      if (!(a instanceof RegExp && b instanceof RegExp)) return false;
      continue;
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a).filter((key) => !IGNORED_AST_KEYS.has(key));
    const otherKeys = Object.keys(b).filter((key) => !IGNORED_AST_KEYS.has(key));
    if (keys.length !== otherKeys.length) return false;
    for (const key of keys) {
      if (!Object.hasOwn(b, key)) return false;
      pending.push([(a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]]);
    }
  }
  return true;
}

async function deobfuscate(code: string): Promise<ScriptReviewRunnerOutput> {
  const result = await webcrack(code);
  const modules = result.bundle === undefined ? [] : [...result.bundle.modules.values()].map((module) => module.code);
  const changed = modules.length > 0 || !sameProgram(code, result.code);
  return {
    ok: true,
    operation: 'deobfuscate',
    version: toolVersion('webcrack'),
    code: changed ? result.code : null,
    modules,
  };
}

/** Runs one job; tool errors become results, so only a crash ends the runner without one. */
export async function runScriptReviewJob(job: ScriptReviewRunnerJob): Promise<ScriptReviewRunnerOutput> {
  let output: ScriptReviewRunnerOutput;
  try {
    output = job.operation === 'scan' ? scan(job.code) : await deobfuscate(job.code);
  } catch {
    return { ok: false, reason: 'tool_failed' };
  }
  if (output.ok && output.operation === 'deobfuscate') {
    const length = (output.code?.length ?? 0) + output.modules.reduce((total, module) => total + module.length, 0);
    if (length > MAX_OUTPUT_LENGTH) return { ok: false, reason: 'output_too_large' };
  }
  return output;
}

/** The job a protocol Envelope carries, or `null` for anything else, such as a job of another version. */
export function readScriptReviewJob(input: string): ScriptReviewRunnerJob | null {
  let envelope: unknown;
  try {
    envelope = JSON.parse(input) as unknown;
  } catch {
    return null;
  }
  if (typeof envelope !== 'object' || envelope === null || !('schemaVersion' in envelope) || !('data' in envelope)) {
    return null;
  }
  const { schemaVersion, data } = envelope;
  if (schemaVersion !== PROTOCOL_VERSION || typeof data !== 'object' || data === null) return null;
  if (!('operation' in data) || !('code' in data)) return null;
  const { operation, code } = data;
  return (operation === 'scan' || operation === 'deobfuscate') && typeof code === 'string' ? { operation, code } : null;
}

async function main(): Promise<void> {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  const job = readScriptReviewJob(input);
  // A rejected job still gets an answer, which the Worker reads as a protocol error rather than a tool failure.
  const output: ScriptReviewRunnerOutput = job === null ? { ok: false, reason: 'job_rejected' } : await runScriptReviewJob(job);
  const envelope: ScriptReviewRunnerEnvelope<ScriptReviewRunnerOutput> = { schemaVersion: PROTOCOL_VERSION, data: output };
  process.stdout.write(JSON.stringify(envelope));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
