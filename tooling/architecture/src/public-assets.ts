import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  compareCodeUnits,
  listFiles,
  slashPath,
  toJsonValue,
  type JsonValue,
} from './shared';
import type { WidgetArtifactBuild } from './widget-artifacts';

export function extractPublicAssetsBaseline(
  projectRoot: string,
  generatedRoot: string,
  widgetBuild: WidgetArtifactBuild,
): JsonValue {
  const records = new Map<string, Set<string>>();
  const add = (urlPath: string, source: string): void => {
    if (urlPath.endsWith('/.gitkeep') || urlPath === '/.gitkeep') return;
    const sources = records.get(urlPath) ?? new Set<string>();
    sources.add(source);
    records.set(urlPath, sources);
  };

  const publicOwners = fs.existsSync(path.join(projectRoot, 'apps'))
    ? [
        { root: path.join(projectRoot, 'apps/wiki'), source: 'wiki-public' },
        { root: path.join(projectRoot, 'apps/scripts'), source: 'scripts-public' },
      ]
    : [{ root: projectRoot, source: 'worktree-public' }];
  for (const { root, source } of publicOwners) {
    for (const pathname of worktreePublicFiles(projectRoot, root)) {
      add(publicUrlFor(root, pathname), source);
    }
  }
  const temporaryDataPublicRoot = fs.existsSync(path.join(generatedRoot, 'generated', 'public'))
    ? path.join(generatedRoot, 'generated')
    : generatedRoot;
  for (const pathname of listFiles(path.join(temporaryDataPublicRoot, 'public'))) {
    add(publicUrlFor(temporaryDataPublicRoot, pathname), 'temporary-data-build');
  }
  for (const pathname of listFiles(path.join(widgetBuild.outputRoot, 'public'))) {
    add(publicUrlFor(widgetBuild.outputRoot, pathname), 'temporary-widget-build');
  }

  const assets = [...records.entries()]
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([urlPath, sources]) => ({
      urlPath,
      sources: [...sources].sort(compareCodeUnits),
      contentType: contentTypeFor(urlPath),
    }));

  return toJsonValue({
    schemaVersion: 1,
    provenance: [
      'existing tracked and nonignored untracked public worktree files',
      'DATASET_OUTPUT_ROOT temporary rebuild',
      'temporary buildScriptAssets output',
    ],
    assets,
  });
}

export function worktreePublicFiles(projectRoot: string, publicOwnerRoot = projectRoot): string[] {
  const relativePublicRoot = slashPath(path.relative(projectRoot, path.join(publicOwnerRoot, 'public')));
  const output = execFileSync(
    'git',
    ['-C', projectRoot, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', relativePublicRoot],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  return output
    .split('\0')
    .filter(Boolean)
    .map((relative) => path.join(projectRoot, relative))
    .filter((pathname) => fs.existsSync(pathname) && fs.statSync(pathname).isFile())
    .sort(compareCodeUnits);
}

function publicUrlFor(root: string, pathname: string): string {
  const relative = slashPath(path.relative(path.join(root, 'public'), pathname));
  if (relative.startsWith('../')) throw new Error('Public asset escaped its temporary public root.');
  return `/${relative}`;
}

function contentTypeFor(urlPath: string): string {
  switch (path.extname(urlPath).toLowerCase()) {
    case '.json': return 'application/json';
    case '.js': return 'text/javascript';
    case '.html': return 'text/html';
    case '.png': return 'image/png';
    case '.webp': return 'image/webp';
    case '.avif': return 'image/avif';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.gif': return 'image/gif';
    case '.svg': return 'image/svg+xml';
    case '.ico': return 'image/x-icon';
    case '.css': return 'text/css';
    case '.woff': return 'font/woff';
    case '.woff2': return 'font/woff2';
    case '.txt': return 'text/plain';
    default: return 'application/octet-stream';
  }
}
