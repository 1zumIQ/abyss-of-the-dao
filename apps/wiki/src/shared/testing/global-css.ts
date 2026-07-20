import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import postcss, { type AtRule } from 'postcss';
import { z } from 'zod';

const require = createRequire(import.meta.url);

const packageStyleExportsSchema = z.object({
  exports: z.record(z.string(), z.string()).optional(),
});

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
    const resolved = require.resolve(target, { paths: [projectRoot] });
    // Test runners may resolve style imports to a JS stub; fall back to the real file.
    if (resolved.endsWith('.css')) return resolved;
  } catch {
    // Fall through to the exports-based resolution below.
  }
  return resolvePackageStyleExport(projectRoot, target);
}

function resolvePackageStyleExport(
  projectRoot: string,
  target: string,
): string | null {
  const packageName = target.split('/').slice(0, 2).join('/');
  const subpath = `.${target.slice(packageName.length)}`;
  try {
    const packageDirectory = fs.realpathSync(path.join(projectRoot, 'node_modules', packageName));
    const packageJson = packageStyleExportsSchema.parse(
      JSON.parse(fs.readFileSync(path.join(packageDirectory, 'package.json'), 'utf8')),
    );
    const exportTarget = packageJson.exports?.[subpath];
    return exportTarget === undefined ? null : path.resolve(packageDirectory, exportTarget);
  } catch {
    return null;
  }
}
