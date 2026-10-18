import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { SCRIPT_CHANNELS, type ScriptReleaseManifest } from '../../../apps/scripts/tooling/build-script-assets';
import {
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  decodeScriptReleaseManifest,
} from '../../../apps/scripts/tooling/script-release-manifest';
import {
  isApplauseEmbedMessage,
  isApplauseHostMessage,
} from '@daoyuan/catalog/applause/protocol';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  TERM_INDEX_SCHEMA_VERSION,
  decodeTermIndex,
} from '@daoyuan/catalog/terms/index';
import {
  isDaoyuanEmbedMessage,
  isIframeToParentEmbedMessage,
  isParentToIframeEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import {
  compareCodeUnits,
  listFiles,
  readJsonFile,
  sha256,
  slashPath,
  stableJson,
  toJsonValue,
  type JsonValue,
} from './shared';
import type { WidgetArtifactBuild } from './widget-artifacts';

type ParsedSource = {
  pathname: string;
  text: string;
  sourceFile: ts.SourceFile;
  constants: Map<string, string | number | string[]>;
  aliases: Map<string, ts.TypeAliasDeclaration>;
};

const SOURCE_PATHS = [
  'apps/scripts/src/modules/catalog/applause/widget/element/index.ts',
  'apps/scripts/src/modules/catalog/applause/widget/entrypoint/index.ts',
  'apps/scripts/src/modules/catalog/terms/widget/entrypoint/runtime.ts',
  'apps/scripts/src/modules/catalog/terms/widget/highlighting/highlight-dom-attributes.ts',
  'packages/catalog/src/embed/protocol/embed-messages.ts',
  'packages/catalog/src/applause/protocol/applause-embed-messages.ts',
  'apps/scripts/src/modules/catalog/applause/widget/runtime/index.ts',
  'apps/scripts/src/modules/catalog/terms/widget/highlighting/scan-rules.ts',
  'apps/scripts/src/modules/catalog/terms/widget/adapters/silly-tavern/scan-eligibility.ts',
  'packages/catalog/src/terms/popover/term-popover-element.ts',
  'packages/catalog/src/versioning/policy.ts',
  'apps/scripts/src/entrypoints/term-widget-runtime.ts',
  'apps/scripts/src/entrypoints/applause-widget.ts',
] as const;

export function extractWidgetContractBaseline(
  projectRoot: string,
  widgetBuild: WidgetArtifactBuild,
): JsonValue {
  const sources = SOURCE_PATHS.map((relative) => parseSource(path.join(projectRoot, relative)));
  const elements = new Map<string, { constructor: string; observedAttributes: string[] }>();
  const events = new Set<string>();
  const parts = new Set<string>();
  const declaredAttributes = new Set<string>();
  const scriptAttributes = new Set<string>();

  for (const source of sources) {
    collectCustomElements(source, elements);
    collectObservedAttributes(source, elements);
    for (const [name, value] of source.constants) {
      if (name.endsWith('_ATTRIBUTE') && typeof value === 'string') declaredAttributes.add(value);
      if (name.endsWith('_EVENT') && typeof value === 'string') events.add(value);
    }
    visit(source.sourceFile, (node) => {
      if (ts.isCallExpression(node)) {
        const callName = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : '';
      if (callName === 'dispatch') {
          const event = node.arguments[0] && astLiteral(node.arguments[0], source.constants);
          if (typeof event === 'string' && /^(?:daoyuan-applause|dao-term-popover)-/.test(event)) {
            events.add(event);
          }
        }
        if (
          (callName === 'getAttribute' || callName === 'hasAttribute')
          && node.expression.getText(source.sourceFile).includes('document.currentScript')
        ) {
          const attribute = node.arguments[0] && astLiteral(node.arguments[0], source.constants);
          if (typeof attribute === 'string' && attribute.startsWith('data-')) {
            scriptAttributes.add(attribute);
          }
        }
      }
      if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (/\bscript\[/u.test(node.text)) {
          for (const match of node.text.matchAll(/\[(data-[a-z0-9-]+)/gu)) {
            scriptAttributes.add(match[1]!);
          }
        }
      }
    });
    if (slashPath(source.pathname).endsWith('/applause/widget/element/index.ts')) {
      for (const match of source.text.matchAll(/\bpart\s*=\s*["']([^"']+)["']/g)) {
        for (const part of match[1]!.split(/\s+/).filter(Boolean)) parts.add(part);
      }
    }
  }

  const eventNames = [...events].sort(compareCodeUnits);
  const elementContracts = [...elements.entries()]
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([tagName, contract]) => ({
      tagName,
      observedAttributes: contract.observedAttributes,
      events: eventNames.filter((event) => (
        tagName === 'daoyuan-applause'
          ? event.startsWith('daoyuan-applause-')
          : tagName === 'dao-term-popover' && event.startsWith('dao-term-popover-')
      )),
      parts: tagName === 'daoyuan-applause' ? [...parts].sort(compareCodeUnits) : [],
    }));

  const embed = sourceNamed(sources, 'embed-messages.ts');
  const applause = sourceNamed(sources, 'applause-embed-messages.ts');
  const applauseElement = sourceAt(sources, 'apps/scripts/src/modules/catalog/applause/widget/element/index.ts');
  const applauseEntrypoint = sourceAt(
    sources,
    'apps/scripts/src/modules/catalog/applause/widget/entrypoint/index.ts',
  );
  const applauseSurface = sourceAt(sources, 'apps/scripts/src/modules/catalog/applause/widget/runtime/index.ts');
  const termWidget = sourceAt(sources, 'apps/scripts/src/modules/catalog/terms/widget/entrypoint/runtime.ts');
  const scanRules = sourceAt(sources, 'apps/scripts/src/modules/catalog/terms/widget/highlighting/scan-rules.ts');
  const scanEligibility = sourceAt(
    sources,
    'apps/scripts/src/modules/catalog/terms/widget/adapters/silly-tavern/scan-eligibility.ts',
  );
  const versions = sourceNamed(sources, 'policy.ts');
  const termComposition = sourceAt(sources, 'apps/scripts/src/entrypoints/term-widget-runtime.ts');
  const applauseComposition = sourceAt(sources, 'apps/scripts/src/entrypoints/applause-widget.ts');
  requireNoVersioningImport(termWidget);
  requireNoVersioningImport(applauseEntrypoint);
  requireNoVersioningImport(applauseElement);
  requireNoVersioningImport(applauseSurface);
  requireInjectedVersionPolicy(
    termComposition,
    'configureTermWidgetRuntime',
    ['DEFAULT_VERSION_KEY'],
  );
  requireInjectedVersionPolicy(
    applauseComposition,
    'initializeDaoyuanApplauseWidget',
    ['DEFAULT_VERSION_KEY', 'normalizeVersionKey'],
  );
  const actualFiles = listFiles(widgetBuild.channelRoot)
    .map((pathname) => slashPath(path.relative(widgetBuild.channelRoot, pathname)))
    .sort(compareCodeUnits);
  const generatedManifest = readGeneratedWidgetManifest(widgetBuild);

  const globalApi = {
    name: 'DaoYuanTermWidget',
    methods: assignedObjectMembers(termWidget, 'DaoYuanTermWidget'),
    typeSchemas: {
      api: requireTypeSchema(termWidget, 'DaoYuanTermWidgetApi'),
      installOptions: requireTypeSchema(termWidget, 'InstallOptions'),
      autoInstallOptions: requireTypeSchema(termWidget, 'AutoInstallOptions'),
      instance: requireTypeSchema(termWidget, 'WidgetInstance'),
      scanRules: requireTypeSchema(scanRules, 'ScanRules'),
      tavernBridge: requireTypeSchema(scanEligibility, 'TavernBridge'),
      versionKey: catalogPublishedVersionKeySchema(versions),
    },
  };

  const protocols = [
    {
      id: 'modal-embed',
      source: requireConstant(embed, 'DAOYUAN_EMBED_MESSAGE_SOURCE'),
      version: requireConstant(embed, 'DAOYUAN_EMBED_MESSAGE_VERSION'),
      iframeToParentTypes: messageTypes(embed, 'IframeToParentEmbedMessage', ['MessageBase']),
      parentToIframeTypes: messageTypes(embed, 'ParentToIframeEmbedMessage', ['MessageBase']),
      iframeToParentSchema: requireTypeSchema(embed, 'IframeToParentEmbedMessageEnvelope'),
      parentToIframeSchema: requireTypeSchema(embed, 'ParentToIframeEmbedMessageEnvelope'),
    },
    {
      id: 'applause-embed',
      hostSource: requireConstant(applause, 'DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE'),
      embedSource: requireConstant(applause, 'DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE'),
      version: requireConstant(applause, 'DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION'),
      hostTypes: messageTypes(applause, 'ApplauseHostMessage', ['MessageEnvelope', 'OwnerEnvelope']),
      embedTypes: messageTypes(applause, 'ApplauseEmbedMessage', ['MessageEnvelope', 'OwnerEnvelope']),
      hostSchema: requirePolicyBoundApplauseHostSchema(applause),
      embedSchema: requireTypeSchema(applause, 'ApplauseEmbedMessageEnvelope'),
    },
  ];

  const bundleVerification = verifyGeneratedBundles(
    widgetBuild.channelRoot,
    generatedManifest,
    elementContracts,
    [...scriptAttributes],
    globalApi.methods,
    protocols,
  );

  return toJsonValue({
    schemaVersion: 1,
    bundles: {
      supportedChannels: [...SCRIPT_CHANNELS],
      generatedFiles: actualFiles,
      manifest: {
        schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
        channel: generatedManifest.channel,
        sourceVersion: generatedManifest.sourceVersion,
        assetOrigin: generatedManifest.assetOrigin,
        appOrigin: generatedManifest.appOrigin,
        cache: generatedManifest.cache,
        files: generatedManifest.files,
      },
      termIndexes: extractTermIndexContracts(widgetBuild.channelRoot),
      bundleVerification,
    },
    customElements: elementContracts,
    declaredDomAttributes: [...declaredAttributes].sort(compareCodeUnits),
    scriptAttributes: [...scriptAttributes].sort(compareCodeUnits),
    globalApi,
    protocols,
    protocolValidationFixtures: extractProtocolValidationFixtures(),
  });
}

function parseSource(pathname: string): ParsedSource {
  const text = fs.readFileSync(pathname, 'utf8');
  const sourceFile = ts.createSourceFile(pathname, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const constants = new Map<string, string | number | string[]>();
  const aliases = new Map<string, ts.TypeAliasDeclaration>();
  visit(sourceFile, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const value = astLiteral(node.initializer, constants);
      if (value !== undefined) constants.set(node.name.text, value);
    }
    if (ts.isTypeAliasDeclaration(node)) aliases.set(node.name.text, node);
  });
  return { pathname, text, sourceFile, constants, aliases };
}

function astLiteral(
  node: ts.Expression,
  constants: Map<string, string | number | string[]>,
): string | number | string[] | undefined {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    return astLiteral(node.expression, constants);
  }
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isIdentifier(node)) return constants.get(node.text);
  if (ts.isArrayLiteralExpression(node)) {
    const values = node.elements.map((element) => (
      ts.isExpression(element) ? astLiteral(element, constants) : undefined
    ));
    if (values.every((value): value is string => typeof value === 'string')) return values;
  }
  return undefined;
}

function collectCustomElements(
  source: ParsedSource,
  elements: Map<string, { constructor: string; observedAttributes: string[] }>,
): void {
  visit(source.sourceFile, (node) => {
    if (!ts.isCallExpression(node) || node.arguments.length < 2) return;
    const callName = ts.isIdentifier(node.expression)
      ? node.expression.text
      : ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : '';
    if (callName !== 'define' && callName !== 'defineElement') return;
    const tagValue = astLiteral(node.arguments[0]!, source.constants);
    const constructor = node.arguments[1];
    if (typeof tagValue !== 'string' || !constructor || !ts.isIdentifier(constructor)) return;
    elements.set(tagValue, {
      constructor: constructor.text,
      observedAttributes: elements.get(tagValue)?.observedAttributes ?? [],
    });
  });
}

function collectObservedAttributes(
  source: ParsedSource,
  elements: Map<string, { constructor: string; observedAttributes: string[] }>,
): void {
  const attributesByConstructor = new Map<string, string[]>();
  visit(source.sourceFile, (node) => {
    if (!ts.isClassDeclaration(node) || !node.name) return;
    for (const member of node.members) {
      if (!ts.isGetAccessorDeclaration(member) || member.name.getText(source.sourceFile) !== 'observedAttributes') {
        continue;
      }
      let attributes: string[] = [];
      visit(member, (child) => {
        if (!ts.isReturnStatement(child) || !child.expression) return;
        const value = astLiteral(child.expression, source.constants);
        if (Array.isArray(value)) attributes = value;
      });
      attributesByConstructor.set(node.name.text, attributes);
    }
  });
  for (const [tagName, element] of elements) {
    if (!attributesByConstructor.has(element.constructor)) continue;
    elements.set(tagName, {
      constructor: element.constructor,
      observedAttributes: attributesByConstructor.get(element.constructor)!.slice().sort(compareCodeUnits),
    });
  }
}

function sourceNamed(sources: ParsedSource[], basename: string): ParsedSource {
  const source = sources.find((candidate) => path.basename(candidate.pathname) === basename);
  if (!source) throw new Error(`Missing widget contract source ${basename}.`);
  return source;
}

function sourceAt(sources: ParsedSource[], relativePath: string): ParsedSource {
  const normalizedSuffix = slashPath(relativePath);
  const source = sources.find((candidate) => slashPath(candidate.pathname).endsWith(normalizedSuffix));
  if (!source) throw new Error(`Missing widget contract source ${relativePath}.`);
  return source;
}

function requireConstant(source: ParsedSource, name: string): string | number {
  const value = source.constants.get(name);
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`Unable to extract widget contract constant ${name}.`);
  }
  return value;
}

function messageTypes(source: ParsedSource, unionName: string, wrappers: string[]): string[] {
  const union = source.aliases.get(unionName);
  if (!union) throw new Error(`Unable to extract widget message union ${unionName}.`);
  const types = new Set<string>();
  const seen = new Set<string>();
  const inspect = (node: ts.TypeNode): void => {
    if (ts.isTypeReferenceNode(node)) {
      const name = node.typeName.getText(source.sourceFile);
      if (wrappers.includes(name)) {
        const typeNode = node.typeArguments?.at(-1);
        if (typeNode && ts.isLiteralTypeNode(typeNode) && ts.isStringLiteral(typeNode.literal)) {
          types.add(typeNode.literal.text);
        }
        return;
      }
      const alias = source.aliases.get(name);
      if (alias && !seen.has(name)) {
        seen.add(name);
        inspect(alias.type);
      }
      return;
    }
    node.forEachChild((child) => {
      if (ts.isTypeNode(child)) inspect(child);
    });
  };
  inspect(union.type);
  if (types.size === 0) {
    throw new Error(`Widget message union ${unionName} did not expose any literal message types.`);
  }
  return [...types].sort(compareCodeUnits);
}

function requireTypeSchema(source: ParsedSource, aliasName: string): JsonValue {
  const alias = source.aliases.get(aliasName);
  if (!alias) throw new Error(`Unable to extract widget public type ${aliasName}.`);
  return typeNodeSchema(alias.type, source, new Map(), new Set([aliasName]));
}

function requirePolicyBoundApplauseHostSchema(source: ParsedSource): JsonValue {
  const schema = requireTypeSchema(source, 'ApplauseHostMessageEnvelope');
  let boundTargets = 0;

  const bindPublishedVersion = (value: JsonValue): JsonValue => {
    if (Array.isArray(value)) return value.map(bindPublishedVersion);
    if (!isJsonObject(value)) return value;

    const members = value.kind === 'object' && Array.isArray(value.members)
      ? value.members
      : undefined;
    const propertyNames = members?.flatMap((member) => (
      isJsonObject(member) && member.kind === 'property' && typeof member.name === 'string'
        ? [member.name]
        : []
    ));
    const isApplauseTarget = propertyNames?.length === 3
      && ['characterId', 'label', 'version'].every((name) => propertyNames.includes(name));

    if (isApplauseTarget && members) {
      boundTargets += 1;
      return toJsonValue({
        ...value,
        members: members.map((member) => {
          if (!isJsonObject(member) || member.kind !== 'property' || member.name !== 'version') {
            return bindPublishedVersion(member);
          }
          if (
            !isJsonObject(member.type)
            || member.type.kind !== 'keyword'
            || member.type.name !== 'string'
          ) {
            throw new Error('Applause embed target version must remain a string policy input.');
          }
          return toJsonValue({
            ...member,
            type: { kind: 'reference', name: 'VersionKey', typeArguments: [] },
          });
        }),
      });
    }

    return toJsonValue(Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, bindPublishedVersion(child)]),
    ));
  };

  const boundSchema = bindPublishedVersion(schema);
  if (boundTargets !== 1) {
    throw new Error(`Expected one policy-bound applause embed target, found ${boundTargets}.`);
  }
  return boundSchema;
}

function isJsonObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNoVersioningImport(source: ParsedSource): void {
  const importsVersioning = source.sourceFile.statements.some((statement) => (
    ts.isImportDeclaration(statement)
    && ts.isStringLiteralLike(statement.moduleSpecifier)
    && statement.moduleSpecifier.text === '@daoyuan/catalog/versioning'
  ));
  if (importsVersioning) {
    throw new Error(`${slashPath(source.pathname)} must receive version policy through composition.`);
  }
}

function requireInjectedVersionPolicy(
  source: ParsedSource,
  initializerName: string,
  requiredVersioningImports: readonly string[],
): void {
  const importedVersioningNames = new Set<string>();
  for (const statement of source.sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement)
      || !ts.isStringLiteralLike(statement.moduleSpecifier)
      || statement.moduleSpecifier.text !== '@daoyuan/catalog/versioning'
      || !statement.importClause?.namedBindings
      || !ts.isNamedImports(statement.importClause.namedBindings)
    ) continue;

    for (const element of statement.importClause.namedBindings.elements) {
      importedVersioningNames.add(element.propertyName?.text ?? element.name.text);
    }
  }

  const missingImports = requiredVersioningImports.filter((name) => !importedVersioningNames.has(name));
  let invokesInitializer = false;
  visit(source.sourceFile, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      invokesInitializer ||= node.expression.text === initializerName;
    }
  });
  if (missingImports.length > 0 || !invokesInitializer) {
    throw new Error(
      `${slashPath(source.pathname)} must inject Catalog version policy through ${initializerName}.`,
    );
  }
}

function catalogPublishedVersionKeySchema(source: ParsedSource): JsonValue {
  const alias = source.aliases.get('PublishedVersionKey');
  if (!alias) {
    throw new Error('Unable to extract widget public type PublishedVersionKey.');
  }
  if (!isCatalogPublishedVersionKeyType(alias.type, source)) {
    throw new Error('Widget public version type no longer derives from Catalog Policy published keys.');
  }

  let policy: ts.ObjectLiteralExpression | undefined;
  visit(source.sourceFile, (node) => {
    if (
      policy
      || !ts.isVariableDeclaration(node)
      || !ts.isIdentifier(node.name)
      || node.name.text !== 'CATALOG_VERSION_POLICY'
      || !node.initializer
    ) {
      return;
    }
    const initializer = unwrapExpression(node.initializer);
    if (ts.isObjectLiteralExpression(initializer)) policy = initializer;
  });

  const publishedProperty = policy?.properties.find((property) => (
    ts.isPropertyAssignment(property)
    && property.name.getText(source.sourceFile).replace(/^["']|["']$/gu, '') === 'published'
  ));
  const publishedInitializer = publishedProperty && ts.isPropertyAssignment(publishedProperty)
    ? unwrapExpression(publishedProperty.initializer)
    : undefined;
  const keys = publishedInitializer && ts.isArrayLiteralExpression(publishedInitializer)
    ? publishedInitializer.elements.flatMap((element) => {
        if (!ts.isExpression(element)) return [];
        const value = astLiteral(element, source.constants);
        return typeof value === 'string' ? [value] : [];
      })
    : [];

  if (keys.length === 0) {
    throw new Error('Catalog Version Policy did not expose any literal published keys.');
  }

  return toJsonValue({
    kind: 'indexed-access',
    object: { kind: 'literal', value: keys },
    index: { kind: 'keyword', name: 'number' },
  });
}

function isCatalogPublishedVersionKeyType(node: ts.TypeNode, source: ParsedSource): boolean {
  const publishedAccess = unwrapTypeNode(node);
  if (!ts.isIndexedAccessTypeNode(publishedAccess)) return false;
  if (unwrapTypeNode(publishedAccess.indexType).kind !== ts.SyntaxKind.NumberKeyword) return false;

  const policyType = unwrapTypeNode(publishedAccess.objectType);
  return ts.isTypeQueryNode(policyType)
    && policyType.exprName.getText(source.sourceFile) === 'CATALOG_VERSION_POLICY.published';
}

function unwrapTypeNode(node: ts.TypeNode): ts.TypeNode {
  return ts.isParenthesizedTypeNode(node) ? unwrapTypeNode(node.type) : node;
}

function unwrapExpression(node: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    return unwrapExpression(node.expression);
  }
  return node;
}

function typeNodeSchema(
  node: ts.TypeNode,
  source: ParsedSource,
  bindings: ReadonlyMap<string, JsonValue>,
  aliasesInPath: ReadonlySet<string>,
): JsonValue {
  if (ts.isParenthesizedTypeNode(node)) {
    return typeNodeSchema(node.type, source, bindings, aliasesInPath);
  }
  if (ts.isLiteralTypeNode(node)) return literalTypeSchema(node.literal, source);
  if (ts.isArrayTypeNode(node)) {
    return toJsonValue({
      kind: 'array',
      element: typeNodeSchema(node.elementType, source, bindings, aliasesInPath),
    });
  }
  if (ts.isTupleTypeNode(node)) {
    return toJsonValue({
      kind: 'tuple',
      elements: node.elements.map((element) => typeNodeSchema(element, source, bindings, aliasesInPath)),
    });
  }
  if (ts.isOptionalTypeNode(node)) {
    return toJsonValue({
      kind: 'optional',
      type: typeNodeSchema(node.type, source, bindings, aliasesInPath),
    });
  }
  if (ts.isRestTypeNode(node)) {
    return toJsonValue({
      kind: 'rest',
      type: typeNodeSchema(node.type, source, bindings, aliasesInPath),
    });
  }
  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
    const types = node.types
      .map((child) => typeNodeSchema(child, source, bindings, aliasesInPath))
      .sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
    return toJsonValue({
      kind: ts.isUnionTypeNode(node) ? 'union' : 'intersection',
      types,
    });
  }
  if (ts.isTypeLiteralNode(node)) {
    return toJsonValue({
      kind: 'object',
      members: node.members
        .map((member) => typeMemberSchema(member, source, bindings, aliasesInPath))
        .sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right))),
    });
  }
  if (ts.isFunctionTypeNode(node)) {
    return toJsonValue({
      kind: 'function',
      parameters: node.parameters.map((parameter) => parameterSchema(
        parameter,
        source,
        bindings,
        aliasesInPath,
      )),
      returns: typeNodeSchema(node.type, source, bindings, aliasesInPath),
    });
  }
  if (ts.isTypeReferenceNode(node)) {
    const name = node.typeName.getText(source.sourceFile);
    const bound = bindings.get(name);
    if (bound) return bound;

    const typeArguments = (node.typeArguments ?? []).map((argument) => (
      typeNodeSchema(argument, source, bindings, aliasesInPath)
    ));
    const alias = source.aliases.get(name);
    if (!alias || aliasesInPath.has(name)) {
      return toJsonValue({ kind: 'reference', name, typeArguments });
    }

    const aliasBindings = new Map(bindings);
    for (const [index, parameter] of (alias.typeParameters ?? []).entries()) {
      aliasBindings.set(
        parameter.name.text,
        typeArguments[index]
          ?? (parameter.default
            ? typeNodeSchema(parameter.default, source, bindings, aliasesInPath)
            : toJsonValue({ kind: 'unbound', name: parameter.name.text })),
      );
    }
    return typeNodeSchema(
      alias.type,
      source,
      aliasBindings,
      new Set([...aliasesInPath, name]),
    );
  }
  if (ts.isTypeQueryNode(node)) {
    const name = node.exprName.getText(source.sourceFile);
    const value = source.constants.get(name);
    return value === undefined
      ? toJsonValue({ kind: 'typeof', name })
      : toJsonValue({ kind: 'literal', value });
  }
  if (ts.isTypeOperatorNode(node)) {
    return toJsonValue({
      kind: 'operator',
      operator: ts.tokenToString(node.operator) ?? ts.SyntaxKind[node.operator],
      type: typeNodeSchema(node.type, source, bindings, aliasesInPath),
    });
  }
  if (ts.isIndexedAccessTypeNode(node)) {
    return toJsonValue({
      kind: 'indexed-access',
      object: typeNodeSchema(node.objectType, source, bindings, aliasesInPath),
      index: typeNodeSchema(node.indexType, source, bindings, aliasesInPath),
    });
  }

  const keyword = keywordTypeName(node.kind);
  if (keyword) return toJsonValue({ kind: 'keyword', name: keyword });
  return toJsonValue({
    kind: 'typescript',
    text: normalizeTypeText(node.getText(source.sourceFile)),
  });
}

function typeMemberSchema(
  member: ts.TypeElement,
  source: ParsedSource,
  bindings: ReadonlyMap<string, JsonValue>,
  aliasesInPath: ReadonlySet<string>,
): JsonValue {
  const name = member.name
    ? member.name.getText(source.sourceFile).replace(/^['"]|['"]$/gu, '')
    : undefined;
  if (ts.isPropertySignature(member)) {
    return toJsonValue({
      kind: 'property',
      name: name ?? '<computed>',
      optional: Boolean(member.questionToken),
      readonly: Boolean(member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword)),
      type: member.type
        ? typeNodeSchema(member.type, source, bindings, aliasesInPath)
        : { kind: 'keyword', name: 'any' },
    });
  }
  if (ts.isMethodSignature(member) || ts.isCallSignatureDeclaration(member)) {
    return toJsonValue({
      kind: ts.isMethodSignature(member) ? 'method' : 'call',
      ...(name ? { name } : {}),
      optional: Boolean(member.questionToken),
      parameters: member.parameters.map((parameter) => parameterSchema(
        parameter,
        source,
        bindings,
        aliasesInPath,
      )),
      returns: member.type
        ? typeNodeSchema(member.type, source, bindings, aliasesInPath)
        : { kind: 'keyword', name: 'void' },
    });
  }
  if (ts.isIndexSignatureDeclaration(member)) {
    return toJsonValue({
      kind: 'index',
      parameters: member.parameters.map((parameter) => parameterSchema(
        parameter,
        source,
        bindings,
        aliasesInPath,
      )),
      type: member.type
        ? typeNodeSchema(member.type, source, bindings, aliasesInPath)
        : { kind: 'keyword', name: 'any' },
    });
  }
  return toJsonValue({
    kind: 'typescript-member',
    text: normalizeTypeText(member.getText(source.sourceFile)),
  });
}

function parameterSchema(
  parameter: ts.ParameterDeclaration,
  source: ParsedSource,
  bindings: ReadonlyMap<string, JsonValue>,
  aliasesInPath: ReadonlySet<string>,
): JsonValue {
  return toJsonValue({
    name: parameter.name.getText(source.sourceFile),
    optional: Boolean(parameter.questionToken || parameter.initializer),
    rest: Boolean(parameter.dotDotDotToken),
    type: parameter.type
      ? typeNodeSchema(parameter.type, source, bindings, aliasesInPath)
      : { kind: 'keyword', name: 'any' },
  });
}

function literalTypeSchema(literal: ts.LiteralTypeNode['literal'], source: ParsedSource): JsonValue {
  if (ts.isStringLiteralLike(literal)) return toJsonValue({ kind: 'literal', value: literal.text });
  if (ts.isNumericLiteral(literal)) return toJsonValue({ kind: 'literal', value: Number(literal.text) });
  if (literal.kind === ts.SyntaxKind.TrueKeyword) return toJsonValue({ kind: 'literal', value: true });
  if (literal.kind === ts.SyntaxKind.FalseKeyword) return toJsonValue({ kind: 'literal', value: false });
  if (ts.isPrefixUnaryExpression(literal) && ts.isNumericLiteral(literal.operand)) {
    const value = Number(literal.operand.text);
    return toJsonValue({
      kind: 'literal',
      value: literal.operator === ts.SyntaxKind.MinusToken ? -value : value,
    });
  }
  return toJsonValue({ kind: 'literal', text: normalizeTypeText(literal.getText(source.sourceFile)) });
}

function keywordTypeName(kind: ts.SyntaxKind): string | undefined {
  const names = new Map<ts.SyntaxKind, string>([
    [ts.SyntaxKind.AnyKeyword, 'any'],
    [ts.SyntaxKind.BigIntKeyword, 'bigint'],
    [ts.SyntaxKind.BooleanKeyword, 'boolean'],
    [ts.SyntaxKind.NeverKeyword, 'never'],
    [ts.SyntaxKind.NumberKeyword, 'number'],
    [ts.SyntaxKind.ObjectKeyword, 'object'],
    [ts.SyntaxKind.StringKeyword, 'string'],
    [ts.SyntaxKind.SymbolKeyword, 'symbol'],
    [ts.SyntaxKind.UndefinedKeyword, 'undefined'],
    [ts.SyntaxKind.UnknownKeyword, 'unknown'],
    [ts.SyntaxKind.VoidKeyword, 'void'],
  ]);
  return names.get(kind);
}

function normalizeTypeText(value: string): string {
  return value.trim().replace(/\s+/gu, ' ');
}

function extractTermIndexContracts(channelRoot: string): JsonValue[] {
  const termIndexRoot = path.join(channelRoot, 'term-index');
  return listFiles(termIndexRoot)
    .filter((pathname) => path.extname(pathname) === '.json')
    .map((pathname) => {
      const value = readJsonFile(pathname);
      let decoded: ReturnType<typeof decodeTermIndex>;
      try {
        decoded = decodeTermIndex(value);
      } catch (error) {
        throw new Error(
          `Generated widget term index is invalid: ${slashPath(path.relative(channelRoot, pathname))}.`,
          { cause: error },
        );
      }
      if (!isRecord(value) || value.schemaVersion !== TERM_INDEX_SCHEMA_VERSION) {
        throw new Error(`Generated widget term index is invalid: ${slashPath(path.relative(channelRoot, pathname))}.`);
      }
      const data = decoded.data;
      const normalized = normalizeGeneratedWidgetValue(value);
      return toJsonValue({
        file: slashPath(path.relative(channelRoot, pathname)),
        schemaVersion: decoded.schemaVersion,
        sourceVersion: data.sourceVersion,
        recordCount: data.records.length,
        sha256: sha256(stableJson(normalized)),
      });
    })
    .sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
}

function normalizeGeneratedWidgetValue(value: unknown): JsonValue {
  if (Array.isArray(value)) return value.map(normalizeGeneratedWidgetValue);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'generatedAt')
        .sort(([left], [right]) => compareCodeUnits(left, right))
        .map(([key, child]) => [key, normalizeGeneratedWidgetValue(child)]),
    );
  }
  return toJsonValue(value);
}

function readGeneratedWidgetManifest(widgetBuild: WidgetArtifactBuild): ScriptReleaseManifest {
  const pathname = artifactPath(widgetBuild.channelRoot, 'manifest.json');
  if (!fs.existsSync(pathname) || !fs.statSync(pathname).isFile()) {
    throw new Error('Temporary widget build did not emit manifest.json.');
  }
  const persistedManifest = readJsonFile(pathname);
  let decoded: ReturnType<typeof decodeScriptReleaseManifest>;
  try {
    decoded = decodeScriptReleaseManifest(persistedManifest);
  } catch (error) {
    throw new Error('Generated widget manifest is invalid.', { cause: error });
  }
  if (
    !isRecord(persistedManifest)
    || persistedManifest.schemaVersion !== SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION
    || stableJson(decoded.data) !== stableJson(widgetBuild.manifest)
  ) {
    throw new Error('Generated widget manifest does not match the build result.');
  }
  return decoded.data;
}

type GeneratedWidgetProtocolContract = {
  id: string;
  source?: string | number;
  hostSource?: string | number;
  embedSource?: string | number;
  iframeToParentTypes?: string[];
  parentToIframeTypes?: string[];
  hostTypes?: string[];
  embedTypes?: string[];
};

function verifyGeneratedBundles(
  channelRoot: string,
  manifest: ScriptReleaseManifest,
  elements: Array<{
    tagName: string;
    observedAttributes: string[];
    events: string[];
    parts: string[];
  }>,
  scriptAttributes: string[],
  globalMethods: string[],
  protocols: ReadonlyArray<GeneratedWidgetProtocolContract>,
): JsonValue {
  const files = manifest.files;
  const declaredFiles = [
    files.loader,
    files.loaderMin,
    files.runtime,
    files.runtimeMin,
    files.applause,
    files.applauseMin,
    files.termIndexLatest,
    ...files.termIndexes,
    'manifest.json',
  ].filter((filename): filename is string => typeof filename === 'string');

  for (const filename of declaredFiles) {
    const pathname = artifactPath(channelRoot, filename);
    if (!fs.existsSync(pathname) || !fs.statSync(pathname).isFile()) {
      throw new Error(`Widget manifest references a missing generated artifact: ${filename}.`);
    }
  }

  const modalProtocol = protocols.find((protocol) => protocol.id === 'modal-embed');
  const applauseProtocol = protocols.find((protocol) => protocol.id === 'applause-embed');
  if (!modalProtocol || !applauseProtocol) {
    throw new Error('Widget bundle verification requires both public protocol contracts.');
  }

  const termElements = elements.filter((element) => element.tagName !== 'daoyuan-applause');
  const applauseElements = elements.filter((element) => element.tagName === 'daoyuan-applause');
  const artifactContracts = [
    {
      id: 'loader',
      files: [files.loader, files.loaderMin],
      verifiedStrings: [
        'DaoYuanTermWidget',
        'autoInstall',
        files.runtime,
        files.runtimeMin,
      ],
    },
    {
      id: 'runtime',
      files: [files.runtime, files.runtimeMin],
      verifiedStrings: [
        'DaoYuanTermWidget',
        ...globalMethods,
        ...elementContractStrings(termElements),
        ...protocolContractStrings(modalProtocol),
      ],
    },
    ...(files.applause && files.applauseMin ? [{
      id: 'applause',
      files: [files.applause, files.applauseMin],
      verifiedStrings: [
        ...scriptAttributes,
        ...elementContractStrings(applauseElements),
        ...protocolContractStrings(applauseProtocol),
      ],
    }] : []),
  ].map((contract) => ({
    ...contract,
    files: contract.files.slice().sort(compareCodeUnits),
    verifiedStrings: [...new Set(contract.verifiedStrings)].sort(compareCodeUnits),
  }));

  for (const contract of artifactContracts) {
    for (const filename of contract.files) {
      const source = fs.readFileSync(artifactPath(channelRoot, filename), 'utf8');
      const missingStrings = contract.verifiedStrings.filter((value) => !source.includes(value));
      if (missingStrings.length > 0) {
        throw new Error(
          `Generated widget artifact ${filename} is missing ${contract.id} contract strings: ${missingStrings.join(', ')}.`,
        );
      }
    }
  }

  return toJsonValue({ artifacts: artifactContracts });
}

function elementContractStrings(elements: Array<{
  tagName: string;
  observedAttributes: string[];
  events: string[];
  parts: string[];
}>): string[] {
  return elements.flatMap((element) => [
    element.tagName,
    ...element.observedAttributes,
    ...element.events,
    ...element.parts,
  ]);
}

function protocolContractStrings(protocol: GeneratedWidgetProtocolContract): string[] {
  return [
    protocol.source,
    protocol.hostSource,
    protocol.embedSource,
    ...(protocol.iframeToParentTypes ?? []),
    ...(protocol.parentToIframeTypes ?? []),
    ...(protocol.hostTypes ?? []),
    ...(protocol.embedTypes ?? []),
  ].filter((value): value is string => typeof value === 'string');
}

function artifactPath(channelRoot: string, filename: string): string {
  const root = path.resolve(channelRoot);
  const pathname = path.resolve(root, filename);
  if (pathname !== root && !pathname.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Widget manifest artifact escapes its channel root: ${filename}.`);
  }
  return pathname;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractProtocolValidationFixtures(): JsonValue {
  const modalCases: Array<[string, unknown]> = [
    ['iframe-ready', { source: 'daoyuan-embed', type: 'ready', version: 1 }],
    ['iframe-ready-extra-key', { source: 'daoyuan-embed', type: 'ready', version: 1, extra: true }],
    ['iframe-route-change', {
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
      payload: { path: '/v52/fixture' },
    }],
    ['iframe-route-change-invalid-path', {
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
      payload: { path: 52 },
    }],
    ['iframe-share-without-payload', { source: 'daoyuan-embed', type: 'share', version: 1 }],
    ['iframe-share-invalid-extra-payload-key', {
      source: 'daoyuan-embed',
      type: 'share',
      version: 1,
      payload: { path: '/v52/fixture', extra: true },
    }],
    ['iframe-error', {
      source: 'daoyuan-embed',
      type: 'error',
      version: 1,
      payload: { message: 'fixture', path: '/v52/fixture' },
    }],
    ['iframe-error-invalid-path', {
      source: 'daoyuan-embed',
      type: 'error',
      version: 1,
      payload: { message: 'fixture', path: false },
    }],
    ['parent-close-request', { source: 'daoyuan-embed', type: 'close-request', version: 1 }],
    ['wrong-source', { source: 'other', type: 'ready', version: 1 }],
    ['wrong-version', { source: 'daoyuan-embed', type: 'ready', version: 2 }],
  ];

  const channelId = 'channel_12345678';
  const ownerId = 'owner_123';
  const ownerEnvelope = {
    channelId,
    ownerId,
    revision: 0,
    source: 'daoyuan-applause-host',
    version: 2,
  };
  const embedOwnerEnvelope = {
    channelId,
    ownerId,
    revision: 0,
    source: 'daoyuan-applause-embed',
    version: 2,
  };
  const anchor = { height: 1, left: -1, top: 0, width: 1 };
  const target = { characterId: 1, label: 'Fixture', version: 'v52' };
  const pointerStart = {
    kind: 'pointer-start',
    clientX: 1,
    clientY: 1,
    elapsedMs: 0,
    pointerId: 1,
    pointerType: 'mouse',
  };
  const applauseCases: Array<[string, unknown]> = [
    ['host-dismiss', { ...ownerEnvelope, type: 'dismiss' }],
    ['host-dismiss-extra-key', { ...ownerEnvelope, type: 'dismiss', extra: true }],
    ['host-anchor', { ...ownerEnvelope, type: 'anchor', payload: anchor }],
    ['host-anchor-negative-size', {
      ...ownerEnvelope,
      type: 'anchor',
      payload: { ...anchor, height: -1 },
    }],
    ['host-anchor-non-finite', {
      ...ownerEnvelope,
      type: 'anchor',
      payload: { ...anchor, left: Number.NaN },
    }],
    ['host-pointer-start', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: pointerStart, target },
    }],
    ['host-pointer-start-without-target', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: pointerStart },
    }],
    ['host-pointer-move-with-target', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: {
        anchor,
        intent: { kind: 'pointer-move', clientX: 1, clientY: 1, pointerId: 1 },
        target,
      },
    }],
    ['host-pointer-type-too-long', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: { ...pointerStart, pointerType: 'x'.repeat(33) }, target },
    }],
    ['host-negative-elapsed', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: { ...pointerStart, elapsedMs: -1 }, target },
    }],
    ['host-invalid-character-id', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: pointerStart, target: { ...target, characterId: 0 } },
    }],
    ['host-label-too-long', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: pointerStart, target: { ...target, label: 'x'.repeat(257) } },
    }],
    ['host-invalid-version', {
      ...ownerEnvelope,
      type: 'gesture',
      payload: { anchor, intent: pointerStart, target: { ...target, version: 'v999' } },
    }],
    ['host-invalid-channel-id', { ...ownerEnvelope, channelId: 'short', type: 'dismiss' }],
    ['host-channel-id-too-long', { ...ownerEnvelope, channelId: 'c'.repeat(129), type: 'dismiss' }],
    ['host-invalid-owner-id', { ...ownerEnvelope, ownerId: 'short', type: 'dismiss' }],
    ['host-owner-id-too-long', { ...ownerEnvelope, ownerId: 'o'.repeat(129), type: 'dismiss' }],
    ['host-negative-revision', { ...ownerEnvelope, revision: -1, type: 'dismiss' }],
    ['embed-ready', {
      channelId,
      source: 'daoyuan-applause-embed',
      type: 'ready',
      version: 2,
    }],
    ['embed-ready-extra-key', {
      channelId,
      source: 'daoyuan-applause-embed',
      type: 'ready',
      version: 2,
      ownerId,
    }],
    ['embed-state', {
      ...embedOwnerEnvelope,
      type: 'state',
      payload: { busy: false, disabled: false, holdState: 'idle' },
    }],
    ['embed-state-invalid-hold', {
      ...embedOwnerEnvelope,
      type: 'state',
      payload: { busy: false, disabled: false, holdState: 'unknown' },
    }],
    ['embed-action', {
      ...embedOwnerEnvelope,
      type: 'action',
      payload: { continuous: false, count: 1 },
    }],
    ['embed-action-zero-count', {
      ...embedOwnerEnvelope,
      type: 'action',
      payload: { continuous: false, count: 0 },
    }],
    ['embed-surface', {
      ...embedOwnerEnvelope,
      type: 'surface',
      payload: { surface: 'feedback' },
    }],
    ['embed-surface-invalid-value', {
      ...embedOwnerEnvelope,
      type: 'surface',
      payload: { surface: 'open' },
    }],
    ['embed-error', {
      ...embedOwnerEnvelope,
      type: 'error',
      payload: { code: 'fixture', message: 'Fixture' },
    }],
    ['embed-error-empty-code', {
      ...embedOwnerEnvelope,
      type: 'error',
      payload: { code: '', message: 'Fixture' },
    }],
    ['embed-error-code-too-long', {
      ...embedOwnerEnvelope,
      type: 'error',
      payload: { code: 'x'.repeat(129), message: 'Fixture' },
    }],
    ['embed-error-message-too-long', {
      ...embedOwnerEnvelope,
      type: 'error',
      payload: { code: 'fixture', message: 'x'.repeat(1025) },
    }],
  ];

  return toJsonValue({
    modalEmbed: modalCases.map(([id, value]) => ({
      id,
      accepted: isDaoyuanEmbedMessage(value),
      iframeToParent: isIframeToParentEmbedMessage(value),
      parentToIframe: isParentToIframeEmbedMessage(value),
    })),
    applauseEmbed: applauseCases.map(([id, value]) => ({
      id,
      host: isApplauseHostMessage(
        value,
        (version) => PUBLISHED_VERSION_KEYS.includes(version as PublishedVersionKey),
      ),
      embed: isApplauseEmbedMessage(value),
    })),
  });
}

function assignedObjectMembers(source: ParsedSource, propertyName: string): string[] {
  const members = new Set<string>();
  visit(source.sourceFile, (node) => {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
    if (!ts.isPropertyAccessExpression(node.left) || node.left.name.text !== propertyName) return;
    if (!ts.isObjectLiteralExpression(node.right)) return;
    for (const property of node.right.properties) {
      if (ts.isShorthandPropertyAssignment(property)) members.add(property.name.text);
      else if (property.name) members.add(property.name.getText(source.sourceFile).replace(/^['"]|['"]$/g, ''));
    }
  });
  return [...members].sort(compareCodeUnits);
}

function visit(node: ts.Node, callback: (node: ts.Node) => void): void {
  callback(node);
  node.forEachChild((child) => visit(child, callback));
}
