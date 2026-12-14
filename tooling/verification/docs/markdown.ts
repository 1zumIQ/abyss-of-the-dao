import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';

/**
 * Checks of the repository's Markdown against the files and scripts it names,
 * so a moved document, a renamed heading or a removed command fails a test
 * instead of leaving prose that points nowhere.
 */

export type DocumentationFinding = Readonly<{ file: string; line: number; message: string }>;

/** Every tracked or new, unignored file. Ignored local files never satisfy a reference. */
export function listRepositoryFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).split('\0').filter((file) => file !== '' && existsSync(resolve(root, file)));
}

/** Skills copied from another repository and pinned by hash keep their upstream bytes. */
export function vendoredSkillDirectories(root: string): string[] {
  const lock = resolve(root, 'skills-lock.json');
  if (!existsSync(lock)) return [];
  const { skills = {} } = JSON.parse(readFileSync(lock, 'utf8')) as { skills?: Record<string, unknown> };
  return Object.keys(skills).map((name) => `.agents/skills/${name}/`);
}

/** Replaces fenced blocks and code spans with spaces, keeping every line and column. */
function blankCode(markdown: string): string {
  const blank = (text: string) => text.replace(/[^\n]/gu, ' ');
  return markdown
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[ \t]*$/gmu, blank)
    .replace(/(`+)[^`\n]+?\1/gu, blank);
}

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens, repeats numbered. */
export function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  // Headings keep their code spans; only fenced blocks are not headings.
  const withoutFences = markdown.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[ \t]*$/gmu, '');
  for (const match of withoutFences.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gmu)) {
    const text = match[1]!
      .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
      .replace(/<[^>]+>/gu, '')
      .replace(/[`*]/gu, '')
      .replace(/(^|[^\p{L}\p{N}])_+([^_]+?)_+(?=$|[^\p{L}\p{N}])/gu, '$1$2');
    const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /gu, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  for (const match of markdown.matchAll(/<a\s+(?:id|name)="([^"]+)"/gu)) anchors.add(match[1]!);
  return anchors;
}

type Link = Readonly<{ target: string; line: number }>;

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

/** Inline links, images and reference definitions outside code. */
export function markdownLinks(markdown: string): Link[] {
  const prose = blankCode(markdown);
  const links: Link[] = [];
  for (const match of prose.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/gu)) {
    links.push({ target: match[1]!, line: lineOf(prose, match.index) });
  }
  for (const match of prose.matchAll(/^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?(\S+?)>?(?:[ \t]+.*)?$/gmu)) {
    links.push({ target: match[1]!, line: lineOf(prose, match.index) });
  }
  return links;
}

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu;

/** Ignored directories of local upstream checkouts; see docs/development/third-party.md. */
const ignoredCheckouts = ['third-party/'];

/**
 * Relative links must name a repository file or directory, and a `#fragment`
 * on a Markdown target must name one of its headings. A site-absolute link in
 * a published page (`apps/<app>/public/**`) resolves against that `public/`.
 */
export function findBrokenLinks(root: string, files: readonly string[], exclude: readonly string[] = []): DocumentationFinding[] {
  const known = new Set(files);
  const directories = new Set<string>(['.']);
  for (const file of files) {
    for (let directory = posix.dirname(file); directory !== '.'; directory = posix.dirname(directory)) {
      directories.add(directory);
    }
  }
  const anchorCache = new Map<string, Set<string>>();
  const anchorsOf = (file: string) => {
    let anchors = anchorCache.get(file);
    if (!anchors) {
      anchors = headingAnchors(readFileSync(resolve(root, file), 'utf8'));
      anchorCache.set(file, anchors);
    }
    return anchors;
  };

  const findings: DocumentationFinding[] = [];
  for (const file of files) {
    if (!file.endsWith('.md') || exclude.some((prefix) => file.startsWith(prefix))) continue;
    const publicRoot = /^(apps\/[^/]+\/public)\//u.exec(file)?.[1];
    for (const { target, line } of markdownLinks(readFileSync(resolve(root, file), 'utf8'))) {
      if (EXTERNAL.test(target)) continue;
      const [rawPath, fragment] = target.split('#', 2) as [string, string | undefined];
      let path: string;
      try {
        path = decodeURIComponent(rawPath.split('?', 1)[0]!);
      } catch {
        findings.push({ file, line, message: `Link target is not valid percent-encoding: ${target}` });
        continue;
      }
      let resolved: string;
      if (path === '') {
        resolved = file;
      } else if (path.startsWith('/')) {
        if (!publicRoot) {
          findings.push({ file, line, message: `Use a relative link instead of the absolute ${target}` });
          continue;
        }
        resolved = posix.normalize(posix.join(publicRoot, path));
      } else {
        resolved = posix.normalize(posix.join(dirname(file), path));
      }
      resolved = resolved.replace(/\/$/u, '');
      // Local checkouts under an ignored directory exist only on a developer's machine.
      if (ignoredCheckouts.some((prefix) => resolved.startsWith(prefix))) continue;
      if (!known.has(resolved) && !directories.has(resolved)) {
        findings.push({ file, line, message: `Link target does not exist: ${target}` });
        continue;
      }
      if (fragment && resolved.endsWith('.md') && known.has(resolved)) {
        let anchor: string;
        try {
          anchor = decodeURIComponent(fragment);
        } catch {
          anchor = fragment;
        }
        if (!anchorsOf(resolved).has(anchor)) {
          findings.push({ file, line, message: `No heading "#${anchor}" in ${resolved}` });
        }
      }
    }
  }
  return findings;
}

const SOURCE_TEXT = /\.(?:[cm]?[jt]sx?|vue|rs|css|sh|ya?ml|toml|jsonc?)$/u;
/** The sections `docs/` has or had; other `docs/` paths in sources name another repository's files. */
const DOCUMENT_REFERENCE =
  /(?<![\w./-])(docs\/(?:architecture|archive|compose|decisions|development|guides|operations|todos)\/[\w./-]+?\.md)(#[\w-]+)?/gu;

/**
 * The tracked or new, unignored files whose text contains `needle`. Git
 * searches the working tree, so a caller reads only the files that match.
 */
function filesContaining(root: string, needle: string): Set<string> {
  const search = spawnSync('git', ['grep', '-l', '-z', '-F', '--untracked', '-e', needle], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // Git exits with 1 when nothing matches.
  if (search.error || (search.status !== 0 && search.status !== 1)) {
    throw new Error(`git grep failed: ${search.error?.message ?? search.stderr}`);
  }
  return new Set(search.stdout.split('\0').filter(Boolean));
}

/** Source comments and configuration that name a document under `docs/` must name one that exists. */
export function findBrokenSourceReferences(root: string, files: readonly string[]): DocumentationFinding[] {
  const known = new Set(files);
  const naming = filesContaining(root, 'docs/');
  const anchorCache = new Map<string, Set<string>>();
  const findings: DocumentationFinding[] = [];
  for (const file of files) {
    if (!SOURCE_TEXT.test(file) || file === 'pnpm-lock.yaml' || !naming.has(file)) continue;
    const text = readFileSync(resolve(root, file), 'utf8');
    for (const match of text.matchAll(DOCUMENT_REFERENCE)) {
      const document = match[1]!;
      // A glob or a template placeholder is a pattern, not a reference.
      if (/[*{}$<>]/u.test(document)) continue;
      const line = lineOf(text, match.index);
      if (!known.has(document)) {
        findings.push({ file, line, message: `Names a document that does not exist: ${document}` });
        continue;
      }
      const fragment = match[2]?.slice(1);
      if (!fragment) continue;
      let anchors = anchorCache.get(document);
      if (!anchors) {
        anchors = headingAnchors(readFileSync(resolve(root, document), 'utf8'));
        anchorCache.set(document, anchors);
      }
      if (!anchors.has(fragment)) {
        findings.push({ file, line, message: `No heading "#${fragment}" in ${document}` });
      }
    }
  }
  return findings;
}

/** pnpm's own subcommands and flags that can follow `pnpm` where a script name could. */
const PNPM_BUILTINS = new Set([
  'add', 'approve-builds', 'audit', 'config', 'dedupe', 'deploy', 'dlx', 'env', 'exec', 'fetch', 'i', 'import',
  'init', 'install', 'link', 'list', 'ls', 'outdated', 'pack', 'patch', 'patch-commit', 'patch-remove', 'peers',
  'prune', 'publish', 'rebuild', 'remove', 'rm', 'root', 'run', 'runtime', 'setup', 'store', 'test', 'unlink',
  'up', 'update', 'why',
]);

const WORKSPACE_MANIFEST = /^((?:apps|packages|tooling)\/[^/]+|e2e)\/package\.json$/u;

type DeclaredScripts = Readonly<{ root: Set<string>; byWorkspace: Map<string, Set<string>>; any: Set<string> }>;

/** Script names by declaring manifest: the root's, each workspace's, and all of them. */
function declaredScripts(root: string, files: readonly string[]): DeclaredScripts {
  const read = (file: string) =>
    Object.keys((JSON.parse(readFileSync(resolve(root, file), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {});
  const rootScripts = new Set(read('package.json'));
  const byWorkspace = new Map<string, Set<string>>();
  const any = new Set(rootScripts);
  for (const file of files) {
    const workspace = WORKSPACE_MANIFEST.exec(file)?.[1];
    if (!workspace) continue;
    const scripts = new Set(read(file));
    byWorkspace.set(workspace, scripts);
    for (const name of scripts) any.add(name);
  }
  return { root: rootScripts, byWorkspace, any };
}

/**
 * `pnpm <script>` inside a code span or fenced block of a current instruction
 * document must name a script that exists where the command runs: the root's
 * scripts, plus the owning workspace's for a document inside a workspace, or
 * any workspace's after `--filter`, `-F` or `-C`.
 */
export function findUnknownScripts(root: string, files: readonly string[], documents: readonly string[]): DocumentationFinding[] {
  const scripts = declaredScripts(root, files);
  const findings: DocumentationFinding[] = [];
  for (const file of documents) {
    const own = scripts.byWorkspace.get(/^((?:apps|packages|tooling)\/[^/]+|e2e)\//u.exec(file)?.[1] ?? '');
    const text = readFileSync(resolve(root, file), 'utf8');
    const code = [
      ...text.matchAll(/^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gmu),
      ...blankFences(text).matchAll(/(`+)([^`\n]+?)\1/gu),
    ];
    for (const block of code) {
      const body = block[2]!;
      const offset = block.index + block[0].indexOf(body);
      for (const match of body.matchAll(/(?<![\w./-])pnpm((?:[ \t]+(?:--filter[ \t=]+\S+|-[FC][ \t]+\S+|-[-\w]+(?:=\S+)?))*)[ \t]+(?:run[ \t]+)?([a-z][\w:.-]*)/gu)) {
        const name = match[2]!;
        const scoped = /(?:^|[ \t])(?:--filter|-F|-C)[ \t=]/u.test(match[1]!);
        if (PNPM_BUILTINS.has(name) || scripts.root.has(name) || own?.has(name) || (scoped && scripts.any.has(name))) continue;
        const where = scoped ? 'No package.json declares' : own ? 'Neither the root nor this workspace declares' : 'The root package.json does not declare';
        findings.push({ file, line: lineOf(text, offset + match.index), message: `${where} the script "${name}"` });
      }
    }
  }
  return findings;
}

function blankFences(markdown: string): string {
  return markdown.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[ \t]*$/gmu, (text) => text.replace(/[^\n]/gu, ' '));
}
