import path from 'node:path';

const ruleName = 'path-imports';
const jestModuleLoaderMethods = new Set([
  'mock',
  'doMock',
  'unmock',
  'requireActual',
  'requireMock',
  'unstable_mockModule',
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
  const areas = createAreas(config);
  const allowedEdges = new Set(
    config.allowedEntryEdges.map(({ from, to }) => `${from}\0${to}`),
  );
  const testSupportEntries = new Map(
    config.testSupportEntries.map((entry) => [entry.importPath, normalizeEntry(entry)]),
  );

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

          const checkSpecifier = (node, rawSpecifier) => {
            if (typeof rawSpecifier !== 'string') return;
            const absoluteTarget = resolver.resolveLocalModule(absoluteSource, rawSpecifier);
            if (!absoluteTarget) return;
            const targetPath = projectRelativePath(absoluteRoot, absoluteTarget);
            if (!targetPath || !isSrcPath(targetPath)) return;

            const violation = validateImport({
              sourcePath,
              targetPath,
              specifier: rawSpecifier,
              areas,
              allowedEdges,
              testSupportEntries,
            });
            if (violation) {
              context.report({
                node,
                messageId: 'boundary',
                data: { detail: violation },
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
    || (objectName === 'jest' && typeof propertyName === 'string'
      && jestModuleLoaderMethods.has(propertyName));
}

function validateImport({
  sourcePath,
  targetPath,
  specifier,
  areas,
  allowedEdges,
  testSupportEntries,
}) {
  const sourceIsTest = isTestPath(sourcePath);
  const sourceIsE2e = isE2ePath(sourcePath);
  const sourceIsApp = isAppPath(sourcePath);
  const targetIsApp = isAppPath(targetPath);
  const sourceArea = findArea(sourcePath, areas);
  const targetArea = findArea(targetPath, areas);
  const testSupportEntry = testSupportEntries.get(specifier);

  if (sourceIsTest && !sourceIsE2e && testSupportEntry) {
    return targetPath === testSupportEntry.entryFile
      ? null
      : `Test support import ${specifier} must resolve to ${testSupportEntry.entryFile}.`;
  }

  if (targetIsApp) {
    if (sourceIsApp) return null;
    return 'Only tests and composition code under src/app may import app implementation files.';
  }

  if (sourceIsTest) {
    const sourceScope = logicalModuleScope(sourcePath);
    const targetScope = logicalModuleScope(targetPath);
    if (!sourceIsE2e && sourceScope && sourceScope === targetScope) return null;
    return validateExternalConsumer(targetPath, specifier, targetArea);
  }

  if (sourceIsApp) {
    return validateExternalConsumer(targetPath, specifier, targetArea);
  }

  if (!sourceArea) {
    return validateExternalConsumer(targetPath, specifier, targetArea);
  }

  if (!targetArea) {
    return `Registered source ${sourceArea.id} imports unowned path ${targetPath}.`;
  }
  if (sourceArea.id === targetArea.id) return null;

  if (!allowedEdges.has(`${sourceArea.id}\0${targetArea.id}`)) {
    return `Dependency ${sourceArea.id} -> ${targetArea.id} is not registered.`;
  }
  if (!targetArea.publicEntry) return null;
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function validateExternalConsumer(targetPath, specifier, targetArea) {
  if (!targetArea) return `External consumer imports unowned source path ${targetPath}.`;
  if (!targetArea.publicEntry) {
    return `External consumer imports private area ${targetArea.id}.`;
  }
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function validateExactPublicEntry(targetPath, specifier, targetArea) {
  if (
    specifier === targetArea.publicEntry.importPath
    && targetPath === targetArea.publicEntry.entryFile
  ) {
    return null;
  }
  return `Use the exact public entry ${targetArea.publicEntry.importPath}.`;
}

function createAreas(config) {
  return [
    ...config.publicEntries.map((entry) => ({
      id: entry.id,
      sourceRoot: normalizeProjectPath(entry.sourceRoot),
      publicEntry: {
        entryFile: normalizeProjectPath(entry.entryFile),
        importPath: entry.importPath,
      },
    })),
    ...config.privateAreas.map((area) => ({
      id: area.id,
      sourceRoot: normalizeProjectPath(area.sourceRoot),
    })),
  ].sort((left, right) => right.sourceRoot.length - left.sourceRoot.length);
}

function findArea(file, areas) {
  return areas.find((area) => (
    file === area.sourceRoot || file.startsWith(`${area.sourceRoot}/`)
  ));
}

function logicalModuleScope(file) {
  const parts = normalizeProjectPath(file).split('/');
  if (parts[0] !== 'src') return null;
  if (parts[1] === 'modules' && parts[2] === 'catalog' && parts[3]) {
    return parts.slice(0, 4).join('/');
  }
  if (parts[1] === 'modules' && parts[2] === 'auth') return 'src/modules/auth';
  if ((parts[1] === 'platform' || parts[1] === 'shared') && parts[2]) {
    return parts.slice(0, 3).join('/');
  }
  if (parts[1] === 'generated') return 'src/generated';
  return null;
}

function normalizeEntry(entry) {
  return {
    ...entry,
    entryFile: normalizeProjectPath(entry.entryFile),
  };
}

function isTestPath(file) {
  return isE2ePath(file)
    || file.startsWith('tests/')
    || file.includes('/__tests__/')
    || /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file);
}

function isE2ePath(file) {
  return file.startsWith('e2e/');
}

function isAppPath(file) {
  return file === 'src/app' || file.startsWith('src/app/');
}

function isSrcPath(file) {
  return file === 'src' || file.startsWith('src/');
}

function projectRelativePath(projectRoot, file) {
  const relative = path.relative(projectRoot, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return normalizeProjectPath(relative);
}

function normalizeProjectPath(file) {
  return file.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
}
