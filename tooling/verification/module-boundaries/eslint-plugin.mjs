import path from 'node:path';
import {
  buildImportPolicy,
  checkImportPolicy,
  isE2ePath,
  isTestPath,
  normalizeProjectPath,
} from './import-policy.ts';

const ruleName = 'path-imports';
const vitestModuleLoaderMethods = new Set([
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
]);

export function createModuleBoundaryPlugin({
  projectRoot = process.cwd(),
  config,
  resolver,
}) {
  const absoluteRoot = path.resolve(projectRoot);
  if (!config || !resolver) {
    throw new Error('The module-boundary ESLint plugin requires the shared config and resolver.');
  }
  const policy = buildImportPolicy(config);
  const testSupportSpecifiers = new Set(policy.testSupportEntries.keys());

  return {
    rules: {
      [ruleName]: {
        meta: {
          type: 'problem',
          docs: {
            description: 'Enforce modular-monolith import paths in production and tests.',
          },
          schema: [],
          messages: {
            boundary: '{{detail}}',
          },
        },
        create(context) {
          const absoluteSource = path.resolve(context.physicalFilename || context.filename);
          const sourcePath = projectRelativePath(absoluteRoot, absoluteSource);
          if (!sourcePath) return {};
          const sourceIsTest = isTestPath(sourcePath);
          const sourceIsE2e = isE2ePath(sourcePath);

          const checkSpecifier = (node, rawSpecifier) => {
            if (typeof rawSpecifier !== 'string') return;
            const absoluteTarget = resolver.resolveLocalModule(absoluteSource, rawSpecifier);
            if (!absoluteTarget) return;
            const targetPath = projectRelativePath(absoluteRoot, absoluteTarget);
            if (
              !targetPath
              || (!isSrcPath(targetPath) && !testSupportSpecifiers.has(rawSpecifier))
            ) return;

            const verdict = checkImportPolicy(policy, {
              sourcePath,
              targetPath,
              specifier: rawSpecifier,
              sourceIsTest,
              sourceIsE2e,
            });
            if (!verdict.allowed) {
              context.report({
                node,
                messageId: 'boundary',
                data: { detail: verdict.detail },
              });
            }
          };

          return {
            ImportDeclaration(node) {
              checkSpecifier(node.source, node.source.value);
            },
            ExportNamedDeclaration(node) {
              if (node.source) checkSpecifier(node.source, node.source.value);
            },
            ExportAllDeclaration(node) {
              checkSpecifier(node.source, node.source.value);
            },
            ImportExpression(node) {
              if (node.source.type === 'Literal') {
                checkSpecifier(node.source, node.source.value);
              }
            },
            CallExpression(node) {
              if (isStaticModuleLoaderCall(node.callee) && node.arguments[0]?.type === 'Literal') {
                checkSpecifier(node.arguments[0], node.arguments[0].value);
              }
            },
          };
        },
      },
    },
  };
}

function isStaticModuleLoaderCall(callee) {
  if (callee.type === 'Identifier') return callee.name === 'require';
  if (callee.type !== 'MemberExpression') return false;
  const objectName = callee.object.type === 'Identifier' ? callee.object.name : null;
  const propertyName = callee.computed
    ? (callee.property.type === 'Literal' ? callee.property.value : null)
    : (callee.property.type === 'Identifier' ? callee.property.name : null);
  return (objectName === 'require' && propertyName === 'resolve')
    || (objectName === 'vi' && typeof propertyName === 'string'
      && vitestModuleLoaderMethods.has(propertyName));
}

function isSrcPath(file) {
  const normalized = normalizeProjectPath(file);
  return normalized === 'src'
    || normalized.startsWith('src/')
    || /^(?:apps|packages)\/[^/]+\/src(?:\/|$)/u.test(normalized)
    || normalized === 'packages/catalog-data/generated'
    || normalized.startsWith('packages/catalog-data/generated/');
}

function projectRelativePath(projectRoot, file) {
  const relative = path.relative(projectRoot, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return normalizeProjectPath(relative);
}
