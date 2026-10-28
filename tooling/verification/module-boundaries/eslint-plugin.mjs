import path from 'node:path';
import ts from 'typescript';
import {
  buildImportPolicy,
  checkForbiddenImport,
  checkImportPolicy,
  findArea,
  isE2ePath,
  isTestPath,
  normalizeProjectPath,
} from './import-policy.ts';

const ruleName = 'path-imports';
/**
 * The entry-content owner, the entry exporting its live kind vocabulary as
 * `WorkshopEntryKind`, and the family whose member areas implement per-kind
 * behavior. See the change-surface validator in
 * docs/compose/spec/workshop-entry-content-contract.md.
 */
const entryContentArea = 'domain.entry-content';
const entryKindsArea = 'domain.entry-content.kinds';
const entryKindTypeName = 'WorkshopEntryKind';
const kindBehaviorFamily = 'entry-kind-behavior';
const vitestModuleLoaderMethods = new Set([
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
]);

/**
 * Whether a lint scope sees the live entry-kind vocabulary, so its production
 * source needs type information for `entry-kind-narrowing`.
 */
export function seesEntryKindVocabulary(config) {
  return config.publicEntries.some(({ id }) => id === entryKindsArea);
}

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
            const forbidden = checkForbiddenImport(policy, sourcePath, rawSpecifier);
            if (!forbidden.allowed) {
              context.report({ node, messageId: 'boundary', data: { detail: forbidden.detail } });
              return;
            }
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
      'entry-kind-narrowing': entryKindNarrowingRule(absoluteRoot, config, policy),
    },
  };
}

/**
 * Per-kind narrowing outside the entry-content owner and the areas registered
 * as kind behavior: `===`/`!==` and `switch` cases that single out one kind of
 * a discriminant typed as the live entry-kind vocabulary, `Extract` and
 * `Exclude` over such a discriminant, and mapped and instantiated types keyed
 * by it. A discriminant is the vocabulary when its string literal members are
 * exactly those of the kinds entry's `WorkshopEntryKind` and it is declared in
 * the entry-content owner, by a type alias or the property it is read from, so
 * origin decides, not spelling: other vocabularies that share words
 * (card-manifest kinds, Tavern resource classes, Tavern Helper
 * `'script' | 'folder'`, DOM `script`, Content `character`), host-ABI Ledger
 * and plan kinds that list the same kinds, and frozen-version subsets never
 * match, and neither do object literals and catalogs whose keys merely spell
 * kind names. A comparison is checked against the reference's declared type as
 * well, so every link of an if/else chain is reported, not only the first.
 */
function entryKindNarrowingRule(projectRoot, config, policy) {
  const owner = config.publicEntries.find(({ id }) => id === entryContentArea);
  const kindsEntry = config.publicEntries.find(({ id }) => id === entryKindsArea);
  const behaviorAreas = new Set(config.allowedEntryFamilies
    .filter(({ id }) => id === kindBehaviorFamily)
    .flatMap(({ sourceIds }) => sourceIds));
  const vocabularies = new WeakMap();
  return {
    meta: {
      type: 'problem',
      docs: {
        description: 'Keep per-kind entry narrowing in the entry-content owner and registered kind-behavior areas.',
      },
      schema: [],
      messages: {
        narrowing: 'Per-kind narrowing on {{kinds}} belongs to the entry-content owner or a registered kind-behavior area.',
        kindKeyed: 'A type keyed by {{kinds}} belongs to the entry-content owner or a registered kind-behavior area.',
      },
    },
    create(context) {
      const services = context.sourceCode.parserServices;
      if (!owner || !kindsEntry || !services?.program || !services.esTreeNodeToTSNodeMap) return {};
      const sourcePath = projectRelativePath(projectRoot, path.resolve(context.physicalFilename || context.filename));
      if (!sourcePath || isUnderRoot(sourcePath, normalizeProjectPath(owner.sourceRoot))) return {};
      if (behaviorAreas.has(findArea(sourcePath, policy.areas)?.id)) return {};
      const { program } = services;
      if (!vocabularies.has(program)) {
        vocabularies.set(program, entryKinds(program, path.join(projectRoot, kindsEntry.entryFile)));
      }
      const kinds = vocabularies.get(program);
      if (!kinds) return {};

      const checker = program.getTypeChecker();
      const tsNodeOf = (node) => services.esTreeNodeToTSNodeMap.get(node);
      const typeOf = (node) => checker.getTypeAtLocation(tsNodeOf(node));
      const constraintOf = (type) => checker.getBaseConstraintOfType(type) ?? type;
      const ownerRoot = normalizeProjectPath(owner.sourceRoot);
      const declaredByOwner = (symbol) => (symbol?.declarations ?? []).some((declaration) => {
        const file = projectRelativePath(projectRoot, declaration.getSourceFile().fileName);
        return file !== null && isUnderRoot(file, ownerRoot);
      });
      const membersOf = (type) => {
        const object = checker.getNonNullableType(constraintOf(type));
        return object.isUnion() ? object.types : [object];
      };
      const propertyDeclaredByOwner = (objectType, name) => membersOf(objectType)
        .some((member) => declaredByOwner(checker.getPropertyOfType(member, name)));
      // A named type is the owner's when the owner declares it, or when it
      // aliases or is constrained by a type the owner declares.
      const symbolIsOwner = (symbol, seen) => {
        const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        if (!target || seen.has(target)) return false;
        seen.add(target);
        if (declaredByOwner(target)) return true;
        const declaration = target.declarations?.[0];
        if (declaration && ts.isTypeAliasDeclaration(declaration)) return originIsOwner(declaration.type, null, seen);
        if (declaration && ts.isTypeParameterDeclaration(declaration) && declaration.constraint) {
          return originIsOwner(declaration.constraint, null, seen);
        }
        return false;
      };
      // Where the type of a reference or type node was declared: its alias, the
      // property it is read from, or the declaration of the name holding it.
      const originIsOwner = (tsNode, type, seen = new Set()) => {
        const alias = type && (constraintOf(type).aliasSymbol ?? type.aliasSymbol);
        if (alias) return symbolIsOwner(alias, seen);
        if (ts.isParenthesizedExpression(tsNode) || ts.isNonNullExpression(tsNode)) {
          return originIsOwner(tsNode.expression, type, seen);
        }
        if (ts.isPropertyAccessExpression(tsNode)) {
          return propertyDeclaredByOwner(checker.getTypeAtLocation(tsNode.expression), tsNode.name.text);
        }
        if (ts.isTypeReferenceNode(tsNode)) return symbolIsOwner(checker.getSymbolAtLocation(tsNode.typeName), seen);
        if (
          ts.isIndexedAccessTypeNode(tsNode)
          && ts.isLiteralTypeNode(tsNode.indexType)
          && ts.isStringLiteral(tsNode.indexType.literal)
        ) {
          return propertyDeclaredByOwner(checker.getTypeFromTypeNode(tsNode.objectType), tsNode.indexType.literal.text);
        }
        if (!ts.isIdentifier(tsNode)) return false;
        const symbol = checker.getSymbolAtLocation(tsNode);
        const declaration = symbol?.valueDeclaration;
        if (!declaration) return false;
        const declaredAlias = checker.getTypeOfSymbol(symbol).aliasSymbol;
        if (declaredAlias) return symbolIsOwner(declaredAlias, seen);
        if (ts.isBindingElement(declaration)) {
          return propertyDeclaredByOwner(
            checker.getTypeAtLocation(declaration.parent),
            (declaration.propertyName ?? declaration.name).getText(),
          );
        }
        if (ts.isVariableDeclaration(declaration) && declaration.initializer && !declaration.type) {
          return originIsOwner(declaration.initializer, null, seen);
        }
        return declaration.type ? originIsOwner(declaration.type, null, seen) : false;
      };
      // The type a reference had before control-flow narrowing.
      const declaredTypeOf = (tsNode) => {
        if (ts.isParenthesizedExpression(tsNode) || ts.isNonNullExpression(tsNode)) {
          return declaredTypeOf(tsNode.expression);
        }
        if (ts.isIdentifier(tsNode)) {
          const symbol = checker.getSymbolAtLocation(tsNode);
          const declaration = symbol?.valueDeclaration;
          if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer && !declaration.type) {
            return declaredTypeOf(declaration.initializer);
          }
          if (declaration) return checker.getTypeOfSymbol(symbol);
        }
        if (ts.isPropertyAccessExpression(tsNode)) {
          const property = checker.getPropertyOfType(
            checker.getNonNullableType(constraintOf(declaredTypeOf(tsNode.expression))),
            tsNode.name.text,
          );
          if (property) return checker.getTypeOfSymbol(property);
        }
        return checker.getTypeAtLocation(tsNode);
      };
      const stringLiterals = (type) => {
        const base = constraintOf(type);
        return (base.isUnion() ? base.types : [base]).filter((member) => member.isStringLiteral());
      };
      // Nullability aside, the type spells the vocabulary.
      const spellsVocabulary = (type) => {
        const literals = stringLiterals(type);
        return literals.length === kinds.size && literals.every((member) => kinds.has(member.value));
      };
      // The vocabulary itself: spelled so and declared by the owner.
      const isVocabulary = (node) => {
        const tsNode = tsNodeOf(node);
        return [checker.getTypeAtLocation(tsNode), declaredTypeOf(tsNode)]
          .some((type) => spellsVocabulary(type) && originIsOwner(tsNode, type));
      };
      const isOneKind = (type) => {
        const literals = stringLiterals(type);
        return literals.length === 1 && kinds.has(literals[0].value);
      };
      // A union of objects discriminates by its owner-declared property typed as the vocabulary.
      const hasDiscriminant = (node) => isVocabulary(node)
        || checker.getPropertiesOfType(constraintOf(typeOf(node))).some((property) => (
          spellsVocabulary(checker.getTypeOfSymbol(property))
          && membersOf(typeOf(node)).some((member) => declaredByOwner(checker.getPropertyOfType(member, property.getName())))
        ));
      const namesKind = (type) => stringLiterals(type).some((member) => kinds.has(member.value))
        || checker.getPropertiesOfType(constraintOf(type))
          .some((property) => stringLiterals(checker.getTypeOfSymbol(property))
            .some((member) => kinds.has(member.value)));
      const vocabularyText = [...kinds].sort().map((kind) => `'${kind}'`).join(' | ');
      const report = (node, messageId) => context.report({ node, messageId, data: { kinds: vocabularyText } });
      const isLibraryUtility = (typeName) => {
        if (typeName.type !== 'Identifier' || (typeName.name !== 'Extract' && typeName.name !== 'Exclude')) return false;
        const declaration = checker.getSymbolAtLocation(services.esTreeNodeToTSNodeMap.get(typeName))?.declarations?.[0];
        return declaration !== undefined && program.isSourceFileDefaultLibrary(declaration.getSourceFile());
      };

      return {
        'BinaryExpression[operator="==="], BinaryExpression[operator="!=="]'(node) {
          if (
            (isVocabulary(node.left) && isOneKind(typeOf(node.right)))
            || (isVocabulary(node.right) && isOneKind(typeOf(node.left)))
          ) {
            report(node, 'narrowing');
          }
        },
        SwitchStatement(node) {
          if (!isVocabulary(node.discriminant)) return;
          for (const switchCase of node.cases) {
            if (switchCase.test && isOneKind(typeOf(switchCase.test))) report(switchCase, 'narrowing');
          }
        },
        TSTypeReference(node) {
          const typeArguments = node.typeArguments?.params ?? [];
          if (typeArguments.length === 0) return;
          if (isLibraryUtility(node.typeName)) {
            if (
              hasDiscriminant(typeArguments[0])
              && typeArguments[1]
              && namesKind(typeOf(typeArguments[1]))
            ) report(node, 'narrowing');
          } else if (
            typeArguments.some((argument) => isVocabulary(argument))
            && checker.getPropertiesOfType(constraintOf(typeOf(node)))
              .some((property) => kinds.has(property.getName()))
          ) {
            report(node, 'kindKeyed');
          }
        },
        TSMappedType(node) {
          const constraint = node.constraint ?? node.typeParameter?.constraint;
          if (constraint && isVocabulary(constraint)) report(node, 'kindKeyed');
        },
      };
    },
  };
}

/** The string literals of the kinds entry's `WorkshopEntryKind`, or null outside its program. */
function entryKinds(program, kindsFile) {
  const sourceFile = program.getSourceFile(kindsFile);
  if (!sourceFile) return null;
  const checker = program.getTypeChecker();
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  const kindSymbol = moduleSymbol && checker.getExportsOfModule(moduleSymbol)
    .find((symbol) => symbol.getName() === entryKindTypeName);
  if (!kindSymbol) return null;
  const kindType = checker.getDeclaredTypeOfSymbol(kindSymbol);
  const kinds = (kindType.isUnion() ? kindType.types : [kindType])
    .filter((member) => member.isStringLiteral())
    .map((member) => member.value);
  return kinds.length > 0 ? new Set(kinds) : null;
}

function isUnderRoot(file, root) {
  return file === root || file.startsWith(`${root}/`);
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
    || normalized === 'packages/data/generated'
    || normalized.startsWith('packages/data/generated/');
}

function projectRelativePath(projectRoot, file) {
  const relative = path.relative(projectRoot, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return normalizeProjectPath(relative);
}
