import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import postcss, { type AtRule } from 'postcss';

const require = createRequire(import.meta.url);

export function readGlobalCssSource(projectRoot = process.cwd()): string {
  const entryPath = path.join(projectRoot, 'src', 'app', 'globals.css');
  const root = postcss.parse(fs.readFileSync(entryPath, 'utf8'), { from: entryPath });
  return root.nodes
    .filter((node): node is AtRule => node.type === 'atrule' && node.name.toLowerCase() === 'import')
    .map((node) => /^(['"])(.*?)\1/u.exec(node.params.trim())?.[2])
    .filter((target): target is string => typeof target === 'string')
    .map((target) => resolveStyleImport(projectRoot, entryPath, target))
    .filter((target): target is string => target !== null)
    .map((target) => fs.readFileSync(target, 'utf8'))
    .join('\n');
}

function resolveStyleImport(
  projectRoot: string,
  entryPath: string,
  target: string,
): string | null {
  if (target.startsWith('.')) return path.resolve(path.dirname(entryPath), target);
  if (!target.startsWith('@daoyuan/')) return null;
  try {
    return require.resolve(target, { paths: [projectRoot] });
  } catch {
    return null;
  }
}
