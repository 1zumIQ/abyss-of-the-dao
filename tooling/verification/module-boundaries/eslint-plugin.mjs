import path from 'node:path';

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
  const areas = createAreas(config);
  const strictSourceRoots = config.strictSourceRoots.map(normalizeProjectPath);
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
            if (
              !targetPath
              || (!isSrcPath(targetPath) && !testSupportEntries.has(rawSpecifier))
            ) return;

            const violation = validateImport({
              sourcePath,
              targetPath,
              specifier: rawSpecifier,
              areas,
              strictSourceRoots,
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
    || (objectName === 'vi' && typeof propertyName === 'string'
      && vitestModuleLoaderMethods.has(propertyName));
}

function validateImport({
  sourcePath,
  targetPath,
  specifier,
  areas,
  strictSourceRoots,
  allowedEdges,
  testSupportEntries,
}) {
  const sourceIsTest = isTestPath(sourcePath);
  const sourceIsE2e = isE2ePath(sourcePath);
  const sourceAppRoot = appSourceRoot(sourcePath);
  const targetAppRoot = appSourceRoot(targetPath);
  const sourceArea = findArea(sourcePath, areas);
  const targetArea = findArea(targetPath, areas);
  const testSupportEntry = testSupportEntries.get(specifier);

  if (testSupportEntry) {
    if (targetPath !== testSupportEntry.entryFile) {
      return `Test support import ${specifier} must resolve to ${testSupportEntry.entryFile}.`;
    }
    return sourceIsTest && !sourceIsE2e
      ? null
      : `Only unit tests may import test support ${specifier}.`;
  }

  if (targetAppRoot) {
    if (sourceAppRoot === targetAppRoot) return null;
    return `Only tests and composition code under ${targetAppRoot} may import app implementation files.`;
  }

  if (
    !sourceArea
    && !targetArea
    && isSameNonStrictPackageSource(sourcePath, targetPath, strictSourceRoots)
  ) {
    return null;
  }

  if (sourceIsTest) {
    const sourceScope = logicalModuleScope(sourcePath);
    const targetScope = logicalModuleScope(targetPath);
    if (!sourceIsE2e && sourceArea && sourceArea.id === targetArea?.id) return null;
    if (!sourceIsE2e && sourceScope && sourceScope === targetScope) return null;
    return validateExternalConsumer(targetPath, specifier, targetArea);
  }

  if (sourceAppRoot) {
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
  if (!targetArea.publicEntries) return null;
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function validateExternalConsumer(targetPath, specifier, targetArea) {
  if (!targetArea) return `External consumer imports unowned source path ${targetPath}.`;
  if (!targetArea.publicEntries) {
    return `External consumer imports private area ${targetArea.id}.`;
  }
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function validateExactPublicEntry(targetPath, specifier, targetArea) {
  if (targetArea.publicEntries.some((entry) => (
    specifier === entry.importPath && targetPath === entry.entryFile
  ))) {
    return null;
  }
  if (targetArea.publicEntries.length === 1) {
    return `Use the exact public entry ${targetArea.publicEntries[0].importPath}.`;
  }
  return `Use an exact public entry: ${targetArea.publicEntries
    .map(({ importPath }) => importPath)
    .join(', ')}.`;
}

function createAreas(config) {
  return [
    ...config.publicEntries.map((entry) => ({
      id: entry.id,
      sourceRoot: normalizeProjectPath(entry.sourceRoot),
      publicEntries: [entry, ...(entry.additionalEntries ?? [])].map(normalizeEntry),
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

function isSameNonStrictPackageSource(source, target, strictSourceRoots) {
  const sourceRoot = packageSourceRoot(source);
  const targetRoot = packageSourceRoot(target);
  return sourceRoot !== null
    && sourceRoot === targetRoot
    && !isUnderAnyRoot(source, strictSourceRoots)
    && !isUnderAnyRoot(target, strictSourceRoots);
}

function packageSourceRoot(file) {
  const match = normalizeProjectPath(file).match(/^(packages\/[^/]+\/src)(?:\/|$)/u);
  return match?.[1] ?? null;
}

function isUnderAnyRoot(file, roots) {
  return roots.some((root) => file === root || file.startsWith(`${root}/`));
}

function logicalModuleScope(file) {
  const source = sourcePathParts(file);
  if (!source) return null;
  const { root, parts } = source;
  if (parts[0] === 'modules' && parts[1] === 'catalog' && parts[2]) {
    return [...root, ...parts.slice(0, 3)].join('/');
  }
  if (parts[0] === 'modules' && parts[1] === 'auth') {
    return [...root, 'modules', 'auth'].join('/');
  }
  if ((parts[0] === 'platform' || parts[0] === 'shared') && parts[1]) {
    return [...root, ...parts.slice(0, 2)].join('/');
  }
  if (parts[0] === 'generated') return [...root, 'generated'].join('/');

  const directoryParts = parts.slice(0, -1);
  if (directoryParts.at(-1) === '__tests__') directoryParts.pop();
  return directoryParts.length > 0 ? [...root, ...directoryParts].join('/') : null;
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
    || file.startsWith('tooling/architecture/tests/')
    || file.includes('/__tests__/')
    || /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file);
}

function isE2ePath(file) {
  return file.startsWith('e2e/') || /^apps\/[^/]+\/e2e\//u.test(file);
}

function isSrcPath(file) {
  const normalized = normalizeProjectPath(file);
  return normalized === 'src'
    || normalized.startsWith('src/')
    || /^(?:apps|packages)\/[^/]+\/src(?:\/|$)/u.test(normalized)
    || normalized === 'packages/catalog-data/generated'
    || normalized.startsWith('packages/catalog-data/generated/');
}

function appSourceRoot(file) {
  const normalized = normalizeProjectPath(file);
  if (normalized === 'src/app' || normalized.startsWith('src/app/')) return 'src/app';
  const match = normalized.match(/^(apps\/[^/]+\/src\/app)(?:\/|$)/u);
  return match?.[1] ?? null;
}

function sourcePathParts(file) {
  const parts = normalizeProjectPath(file).split('/');
  if (parts[0] === 'src') return { root: ['src'], parts: parts.slice(1) };
  if ((parts[0] === 'apps' || parts[0] === 'packages') && parts[1] && parts[2] === 'src') {
    return { root: parts.slice(0, 3), parts: parts.slice(3) };
  }
  if (parts[0] === 'packages' && parts[1] === 'catalog-data' && parts[2] === 'generated') {
    return { root: parts.slice(0, 3), parts: parts.slice(3) };
  }
  return null;
}

function projectRelativePath(projectRoot, file) {
  const relative = path.relative(projectRoot, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return normalizeProjectPath(relative);
}

function normalizeProjectPath(file) {
  return file.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
}
