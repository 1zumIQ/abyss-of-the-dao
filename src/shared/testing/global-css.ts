import fs from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule } from 'postcss';

export function readGlobalCssSource(projectRoot = process.cwd()): string {
  const entryPath = path.join(projectRoot, 'src', 'app', 'globals.css');
  const root = postcss.parse(fs.readFileSync(entryPath, 'utf8'), { from: entryPath });
  return root.nodes
    .filter((node): node is AtRule => node.type === 'atrule' && node.name.toLowerCase() === 'import')
    .map((node) => /^(['"])(.*?)\1/u.exec(node.params.trim())?.[2])
    .filter((target): target is string => target?.startsWith('.') === true)
    .map((target) => fs.readFileSync(path.resolve(path.dirname(entryPath), target), 'utf8'))
    .join('\n');
}
