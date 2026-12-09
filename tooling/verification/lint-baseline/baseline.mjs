/**
 * Lint ratchets: rules whose existing violations are recorded per workspace
 * and may only go down. Each workspace keeps its counts in a
 * `lint-baseline.json` at its root, keyed by rule and then by the file's path
 * relative to that root:
 *
 *   { "daoyuan-effect/no-patched-time": { "src/clock.test.ts": 3 } }
 *
 * A ratchet rule reports nothing while a file has exactly its recorded count.
 * More violations report every site (the rule cannot tell which one is new);
 * fewer, or an entry for a file with none, report a stale baseline. Entries
 * for files that are gone or outside the workspace's lint targets are checked
 * by `checkBaselineEntries`, which the lint runner calls, because no rule ever
 * visits them. `pnpm lint:baseline` prunes stale entries; see
 * docs/development/native-linting.md.
 *
 * Files outside every workspace (root files such as `playwright.config.ts`,
 * which E2E's lint reaches) have no baseline: their violations always fail,
 * and a `lint-baseline.json` at the repository root is rejected.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const baselineFileName = 'lint-baseline.json';
const pruneCommand = 'pnpm lint:baseline';

const defaultRepoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** Workspace patterns from pnpm-workspace.yaml, such as `e2e` and `apps/*`. */
export function workspacePatterns(repoRoot = defaultRepoRoot) {
  const manifest = readFileSync(path.join(repoRoot, 'pnpm-workspace.yaml'), 'utf8');
  const block = manifest.match(/^packages:\n((?:[ \t]+-[^\n]*\n)+)/mu)?.[1] ?? '';
  return [...block.matchAll(/-\s*['"]?([^'"\n]+?)['"]?\s*$/gmu)].map((match) => match[1]);
}

/**
 * The workspace that owns a repository-relative POSIX path: the listed
 * workspace directory containing it, or `.` for root files such as
 * `playwright.config.ts`. A file belongs to one baseline whichever workspace's
 * lint command reaches it.
 */
export function owningWorkspace(relativePath, patterns, repoRoot = defaultRepoRoot) {
  const segments = relativePath.split('/');
  for (const pattern of patterns) {
    const parts = pattern.split('/');
    if (segments.length <= parts.length) continue;
    const candidate = parts.map((part, index) => (part === '*' ? segments[index] : part));
    if (!candidate.every((part, index) => part === segments[index])) continue;
    const dir = candidate.join('/');
    if (existsSync(path.join(repoRoot, dir, 'package.json'))) return dir;
  }
  return '.';
}

/** Parses a baseline file's text; an invalid shape is an error, never an empty baseline. */
function parseBaseline(text, source) {
  const value = JSON.parse(text);
  const fail = (detail) => {
    throw new Error(`${source}: ${detail}. Regenerate it with \`${pruneCommand}\`.`);
  };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('expected an object keyed by rule');
  for (const [rule, files] of Object.entries(value)) {
    if (files === null || typeof files !== 'object' || Array.isArray(files)) fail(`"${rule}" must map files to counts`);
    for (const [file, count] of Object.entries(files)) {
      if (!Number.isInteger(count) || count < 1) fail(`"${rule}" › "${file}" must be a positive integer`);
    }
  }
  return value;
}

/** Serializes a baseline with sorted keys, so regenerating it is deterministic. */
export function formatBaseline(baseline) {
  const sorted = {};
  for (const rule of Object.keys(baseline).sort()) {
    const files = Object.keys(baseline[rule]).sort();
    if (files.length === 0) continue;
    sorted[rule] = Object.fromEntries(files.map((file) => [file, baseline[rule][file]]));
  }
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

export function readBaseline(workspaceDir) {
  const file = path.join(workspaceDir, baselineFileName);
  if (!existsSync(file)) return {};
  return parseBaseline(readFileSync(file, 'utf8'), file);
}

function createBaselineLookup(repoRoot = defaultRepoRoot) {
  let patterns;
  const baselines = new Map();
  return (filename) => {
    const relative = path.relative(repoRoot, filename).split(path.sep).join('/');
    if (relative.startsWith('../') || path.isAbsolute(relative)) return { counts: {}, key: relative };
    patterns ??= workspacePatterns(repoRoot);
    const workspace = owningWorkspace(relative, patterns, repoRoot);
    if (workspace === '.') return { counts: {}, key: relative, workspace };
    if (!baselines.has(workspace)) baselines.set(workspace, readBaseline(path.join(repoRoot, workspace)));
    const key = workspace === '.' ? relative : relative.slice(workspace.length + 1);
    return { counts: baselines.get(workspace), key, workspace };
  };
}

const defaultLookup = createBaselineLookup();

/**
 * Disable directives that name `ruleId`, as line ranges. A site a directive
 * covers is reported at once (so Oxlint suppresses it and counts the
 * directive as used) and never counts against the baseline.
 */
function directiveCover(comments, ruleId) {
  const lines = new Set();
  const ranges = [];
  let openedAt = null;
  const names = (text, directive) => {
    const rest = text.slice(directive.length).split(/\s--\s/u)[0].trim();
    return rest === '' || rest.split(/[\s,]+/u).includes(ruleId);
  };
  for (const comment of comments) {
    const text = comment.value.trim();
    const line = comment.loc.start.line;
    if (text.startsWith('oxlint-disable-next-line')) {
      if (names(text, 'oxlint-disable-next-line')) lines.add(comment.loc.end.line + 1);
    } else if (text.startsWith('oxlint-disable-line')) {
      if (names(text, 'oxlint-disable-line')) lines.add(line);
    } else if (text.startsWith('oxlint-disable')) {
      if (openedAt === null && names(text, 'oxlint-disable')) openedAt = line;
    } else if (text.startsWith('oxlint-enable') && openedAt !== null && names(text, 'oxlint-enable')) {
      ranges.push([openedAt, line]);
      openedAt = null;
    }
  }
  if (openedAt !== null) ranges.push([openedAt, Infinity]);
  return (line) => lines.has(line) || ranges.some(([start, end]) => line > start && line < end);
}

const ratchetSchema = [{
  type: 'object',
  properties: {
    // `false` reports every site and ignores lint-baseline.json; the baseline command collects with it.
    baseline: { type: 'boolean' },
  },
  additionalProperties: false,
}];

/**
 * Wraps a rule so its violations are held to the owning workspace's
 * baseline. `create(context, report)` registers visitors and calls
 * `report(descriptor)` for each violation instead of `context.report`.
 */
export function ratchetRule({ meta, create }, options = {}) {
  const lookup = options.lookup ?? defaultLookup;
  return {
    meta: {
      ...meta,
      schema: ratchetSchema,
      messages: {
        ...meta.messages,
        overBaseline: '{{message}} This file has {{count}} such sites; {{baselineFile}} allows {{allowed}}. Fix the new one; the baseline only goes down.',
        staleBaseline: 'Stale baseline: {{baselineFile}} allows {{allowed}} `{{rule}}` violations in this file, which now has {{count}}. Run `{{command}}` to prune it.',
      },
    },
    create(context) {
      const useBaseline = context.options[0]?.baseline !== false;
      const ruleId = context.id;
      const pending = [];
      let covered;
      const report = (descriptor) => {
        if (!useBaseline) {
          context.report(descriptor);
          return;
        }
        covered ??= directiveCover(context.sourceCode.getAllComments(), ruleId);
        if (covered(descriptor.node.loc.start.line)) context.report(descriptor);
        else pending.push(descriptor);
      };
      const visitors = create(context, report);
      if (!useBaseline) return visitors;
      const exitProgram = visitors['Program:exit'];
      return {
        ...visitors,
        'Program:exit'(node) {
          exitProgram?.(node);
          const { counts, key, workspace } = lookup(context.filename);
          const allowed = counts[ruleId]?.[key] ?? 0;
          const baselineFile = workspace === undefined || workspace === '.'
            ? baselineFileName
            : `${workspace}/${baselineFileName}`;
          if (pending.length > allowed && allowed === 0) {
            for (const descriptor of pending) context.report(descriptor);
          } else if (pending.length > allowed) {
            for (const descriptor of pending) {
              const message = meta.messages[descriptor.messageId]
                .replace(/\{\{(\w+)\}\}/gu, (_, name) => String(descriptor.data?.[name] ?? ''));
              context.report({
                node: descriptor.node,
                messageId: 'overBaseline',
                data: { message, count: String(pending.length), allowed: String(allowed), baselineFile },
              });
            }
          } else if (pending.length < allowed) {
            context.report({
              node,
              messageId: 'staleBaseline',
              data: {
                baselineFile,
                allowed: String(allowed),
                count: String(pending.length),
                rule: ruleId,
                command: pruneCommand,
              },
            });
          }
        },
      };
    },
  };
}

/** Whether a workspace-relative file lies within one of the lint command's targets. */
function withinTargets(file, targets) {
  return targets.some((target) => {
    const normalized = target.replace(/\/+$/u, '').replace(/^\.\//u, '');
    return normalized === '.' || file === normalized || file.startsWith(`${normalized}/`);
  });
}

/**
 * Baseline entries no rule visit can check: files that no longer exist, and
 * files outside this lint command's targets (`targets` are the command's
 * positional arguments, relative to `workspaceDir`). Returns one message per
 * stale entry.
 */
export function checkBaselineEntries(workspaceDir, targets, repoRoot = defaultRepoRoot) {
  const baseline = readBaseline(workspaceDir);
  const problems = [];
  if (existsSync(path.join(repoRoot, baselineFileName))) {
    problems.push(`${baselineFileName} at the repository root is not allowed: files outside a workspace cannot be baselined. Fix their violations and delete it.`);
  }
  const relativeTargets = targets.map((target) => path.relative(workspaceDir, path.resolve(workspaceDir, target))
    .split(path.sep).join('/') || '.');
  for (const [rule, files] of Object.entries(baseline)) {
    for (const file of Object.keys(files)) {
      const absolute = path.join(workspaceDir, file);
      const reason = !existsSync(absolute) || !statSync(absolute).isFile()
        ? 'no longer exists'
        : withinTargets(file, relativeTargets) ? null : 'is not linted by this workspace';
      if (reason !== null) {
        problems.push(`Stale baseline: ${baselineFileName} lists \`${rule}\` violations in ${file}, which ${reason}. Run \`${pruneCommand}\` to prune it.`);
      }
    }
  }
  return problems;
}

