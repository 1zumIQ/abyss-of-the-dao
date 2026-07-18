import path from 'node:path';
import ts from 'typescript';

export type SchemaBoundaryViolation = Readonly<{
  file: string;
  line: number;
  rule: string;
}>;

type ValueState = 'neutral' | 'tainted' | 'validated';

const ZOD_BOUNDARY_METHODS = new Set(['parse', 'parseAsync', 'safeParse', 'safeParseAsync']);
const VERSIONED_CODEC_METHODS = new Set([
  'decode',
  'decodeJson',
  'decodeJsonOrLegacyScalar',
  'encode',
  'encodeJson',
  'safeDecode',
  'safeDecodeJson',
  'safeDecodeJsonOrLegacyScalar',
]);
const JSON_RESPONSE_DECLARATION_OWNERS = new Set(['Response', 'NextResponse']);
const JSON_DECLARATION_OWNERS = new Set(['JSON']);

function combineStates(states: Iterable<ValueState>): ValueState {
  let validated = false;
  for (const state of states) {
    if (state === 'tainted') return 'tainted';
    if (state === 'validated') validated = true;
  }
  return validated ? 'validated' : 'neutral';
}

function propertyName(call: ts.CallExpression): string | undefined {
  return ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : undefined;
}

function isJsonParseCall(node: ts.Node): boolean {
  return ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && ts.isIdentifier(node.expression.expression)
    && node.expression.expression.text === 'JSON'
    && node.expression.name.text === 'parse';
}

function declarationName(node: ts.Node): string | undefined {
  const name = (node as ts.NamedDeclaration).name;
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function declarationHasNamedAncestor(
  declaration: ts.Node,
  names: ReadonlySet<string>,
): boolean {
  for (let node: ts.Node | undefined = declaration; node; node = node.parent) {
    const name = declarationName(node);
    if (name && names.has(name)) return true;
  }
  return false;
}

function isStaticJsonResponseCall(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (!ts.isCallExpression(node)) return false;
  if (
    ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'json'
    && ts.isIdentifier(node.expression.expression)
    && ['Response', 'NextResponse'].includes(node.expression.expression.text)
  ) return true;

  const declaration = checker.getResolvedSignature(node)?.declaration;
  return declaration !== undefined
    && declarationName(declaration) === 'json'
    && declarationHasNamedAncestor(declaration, JSON_RESPONSE_DECLARATION_OWNERS);
}

function isZodDeclarationCall(node: ts.CallExpression, checker: ts.TypeChecker): boolean {
  const declaration = checker.getResolvedSignature(node)?.declaration;
  if (!declaration) return false;
  const filename = declaration.getSourceFile().fileName.replaceAll('\\', '/');
  return filename.includes('/node_modules/') && filename.includes('/zod/');
}

function isJsonReadCall(node: ts.Node, checker: ts.TypeChecker): boolean {
  return ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'json'
    && !isStaticJsonResponseCall(node, checker)
    && !isZodDeclarationCall(node, checker);
}

function storageReceiverText(node: ts.Expression): string {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    return `${storageReceiverText(node.expression)}.${node.name.text}`;
  }
  return '';
}

function isStorageGetItemCall(node: ts.Node): boolean {
  if (
    !ts.isCallExpression(node)
    || !ts.isPropertyAccessExpression(node.expression)
    || node.expression.name.text !== 'getItem'
  ) return false;
  return /(?:^|\.)(?:localStorage|sessionStorage)$/u.test(
    storageReceiverText(node.expression.expression),
  );
}

function isBoundarySourceCall(node: ts.Node, checker: ts.TypeChecker): boolean {
  return isJsonParseCall(node) || isJsonReadCall(node, checker) || isStorageGetItemCall(node);
}

function isActualSchemaCall(call: ts.CallExpression, checker: ts.TypeChecker): boolean {
  const method = propertyName(call);
  if (!method) return false;
  const declaration = checker.getResolvedSignature(call)?.declaration;
  if (!declaration) return false;
  if (isZodDeclarationCall(call, checker)) {
    return ZOD_BOUNDARY_METHODS.has(method);
  }
  const filename = declaration.getSourceFile().fileName.replaceAll('\\', '/');
  if (
    filename.endsWith('/packages/schema/src/versioned-envelope.ts')
    && VERSIONED_CODEC_METHODS.has(method)
  ) return true;
  if (!VERSIONED_CODEC_METHODS.has(method) || !ts.isPropertyAccessExpression(call.expression)) return false;
  const receiverType = checker.getTypeAtLocation(call.expression.expression);
  const marker = receiverType.getProperty('codecKind');
  return marker?.declarations?.some((candidate) => (
    candidate.getSourceFile().fileName.replaceAll('\\', '/')
      .endsWith('/packages/schema/src/versioned-envelope.ts')
  )) ?? false;
}

function resolvedDeclaration(
  call: ts.CallExpression,
  checker: ts.TypeChecker,
): ts.SignatureDeclaration | undefined {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  return declaration?.kind === ts.SyntaxKind.JSDocSignature
    ? undefined
    : declaration as ts.SignatureDeclaration | undefined;
}

function symbolOfBinding(name: ts.BindingName, checker: ts.TypeChecker): ts.Symbol[] {
  if (ts.isIdentifier(name)) {
    const symbol = checker.getSymbolAtLocation(name);
    return symbol ? [symbol] : [];
  }
  return name.elements.flatMap((element) => (
    ts.isOmittedExpression(element) ? [] : symbolOfBinding(element.name, checker)
  ));
}

function accessedPropertySymbol(
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
  checker: ts.TypeChecker,
): ts.Symbol | undefined {
  if (ts.isPropertyAccessExpression(node)) return checker.getSymbolAtLocation(node.name);
  const key = node.argumentExpression;
  if (!key || (!ts.isStringLiteral(key) && !ts.isNumericLiteral(key))) return undefined;
  return checker.getTypeAtLocation(node.expression).getProperty(key.text);
}

function symbolsOfAssignmentTarget(node: ts.Expression, checker: ts.TypeChecker): ts.Symbol[] {
  if (
    ts.isParenthesizedExpression(node)
    || ts.isAsExpression(node)
    || ts.isTypeAssertionExpression(node)
    || ts.isNonNullExpression(node)
  ) return symbolsOfAssignmentTarget(node.expression, checker);
  if (ts.isIdentifier(node)) {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol ? [symbol] : [];
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const property = accessedPropertySymbol(node, checker);
    return property ? [property] : symbolsOfAssignmentTarget(node.expression, checker);
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((element) => {
      if (ts.isOmittedExpression(element)) return [];
      return symbolsOfAssignmentTarget(
        ts.isSpreadElement(element) ? element.expression : element,
        checker,
      );
    });
  }
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((property) => {
      if (ts.isPropertyAssignment(property)) {
        return symbolsOfAssignmentTarget(property.initializer, checker);
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        return symbolsOfAssignmentTarget(property.name, checker);
      }
      if (ts.isSpreadAssignment(property)) {
        return symbolsOfAssignmentTarget(property.expression, checker);
      }
      return [];
    });
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return symbolsOfAssignmentTarget(node.left, checker);
  }
  return [];
}

type FunctionWithBody = ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

function functionLike(node: ts.Node): node is FunctionWithBody {
  return ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node);
}

function walkScoped(node: ts.Node, root: ts.Node, visit: (child: ts.Node) => void): void {
  if (node !== root && functionLike(node)) return;
  visit(node);
  ts.forEachChild(node, (child) => walkScoped(child, root, visit));
}

function stateOfExpression(
  node: ts.Expression,
  checker: ts.TypeChecker,
  environment: ReadonlyMap<ts.Symbol, ValueState>,
  sanitizers: ReadonlySet<ts.SignatureDeclaration>,
  taintedReturns: ReadonlySet<ts.SignatureDeclaration>,
): ValueState {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
    return stateOfExpression(node.expression, checker, environment, sanitizers, taintedReturns);
  }
  if (ts.isAwaitExpression(node) || ts.isNonNullExpression(node)) {
    return stateOfExpression(node.expression, checker, environment, sanitizers, taintedReturns);
  }
  if (ts.isIdentifier(node)) {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol ? environment.get(symbol) ?? 'neutral' : 'neutral';
  }
  if (ts.isCallExpression(node)) {
    if (isActualSchemaCall(node, checker)) return 'validated';
    if (isBoundarySourceCall(node, checker)) return 'tainted';
    const declaration = resolvedDeclaration(node, checker);
    if (declaration && sanitizers.has(declaration)) return 'validated';
    if (declaration && taintedReturns.has(declaration)) return 'tainted';
    return combineStates([
      stateOfExpression(node.expression, checker, environment, sanitizers, taintedReturns),
      ...node.arguments.map((argument) => stateOfExpression(
        argument,
        checker,
        environment,
        sanitizers,
        taintedReturns,
      )),
    ]);
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const property = accessedPropertySymbol(node, checker);
    return combineStates([
      stateOfExpression(node.expression, checker, environment, sanitizers, taintedReturns),
      property ? environment.get(property) ?? 'neutral' : 'neutral',
    ]);
  }
  if (ts.isConditionalExpression(node)) {
    return combineStates([
      stateOfExpression(node.whenTrue, checker, environment, sanitizers, taintedReturns),
      stateOfExpression(node.whenFalse, checker, environment, sanitizers, taintedReturns),
    ]);
  }
  if (ts.isBinaryExpression(node)) {
    if ([
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
    ].includes(node.operatorToken.kind)) {
      const left = stateOfExpression(node.left, checker, environment, sanitizers, taintedReturns);
      const right = stateOfExpression(node.right, checker, environment, sanitizers, taintedReturns);
      if (
        (left === 'tainted' && right === 'validated')
        || (right === 'tainted' && left === 'validated')
      ) return 'validated';
    }
    return combineStates([
      stateOfExpression(node.left, checker, environment, sanitizers, taintedReturns),
      stateOfExpression(node.right, checker, environment, sanitizers, taintedReturns),
    ]);
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    return stateOfExpression(node.operand, checker, environment, sanitizers, taintedReturns);
  }
  if (ts.isArrayLiteralExpression(node)) {
    return combineStates(node.elements.map((element) => stateOfExpression(
      element,
      checker,
      environment,
      sanitizers,
      taintedReturns,
    )));
  }
  if (ts.isObjectLiteralExpression(node)) {
    return combineStates(node.properties.map((property) => {
      if (ts.isSpreadAssignment(property)) {
        return stateOfExpression(property.expression, checker, environment, sanitizers, taintedReturns);
      }
      if (ts.isPropertyAssignment(property)) {
        return stateOfExpression(property.initializer, checker, environment, sanitizers, taintedReturns);
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        return stateOfExpression(property.name, checker, environment, sanitizers, taintedReturns);
      }
      return 'neutral';
    }));
  }
  if (ts.isTemplateExpression(node)) {
    return combineStates(node.templateSpans.map((span) => stateOfExpression(
      span.expression,
      checker,
      environment,
      sanitizers,
      taintedReturns,
    )));
  }
  return 'neutral';
}

function buildEnvironment(
  root: ts.Node,
  checker: ts.TypeChecker,
  sanitizers: ReadonlySet<ts.SignatureDeclaration>,
  taintedReturns: ReadonlySet<ts.SignatureDeclaration>,
  taintedParameters = false,
): Map<ts.Symbol, ValueState> {
  const environment = new Map<ts.Symbol, ValueState>();
  if (taintedParameters && functionLike(root)) {
    for (const parameter of root.parameters) {
      const parameterType = checker.getTypeAtLocation(parameter);
      if (!isUnknownOrAny(parameterType, checker)) continue;
      for (const symbol of symbolOfBinding(parameter.name, checker)) environment.set(symbol, 'tainted');
    }
  }

  for (let iteration = 0; iteration < 12; iteration += 1) {
    let changed = false;
    walkScoped(root, root, (node) => {
      let symbols: ts.Symbol[] = [];
      let value: ts.Expression | undefined;
      if (ts.isVariableDeclaration(node) && node.initializer) {
        symbols = symbolOfBinding(node.name, checker);
        value = node.initializer;
      } else if (
        ts.isBinaryExpression(node)
        && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        symbols = symbolsOfAssignmentTarget(node.left, checker);
        value = node.right;
      }
      if (!value || symbols.length === 0) return;
      const next = stateOfExpression(value, checker, environment, sanitizers, taintedReturns);
      for (const symbol of symbols) {
        const previous = environment.get(symbol) ?? 'neutral';
        const combined = combineStates([previous, next]);
        if (combined !== previous) {
          environment.set(symbol, combined);
          changed = true;
        }
      }
    });
    if (!changed) break;
  }
  return environment;
}

function collectFunctionDeclarations(sourceFiles: readonly ts.SourceFile[]): FunctionWithBody[] {
  const declarations: FunctionWithBody[] = [];
  for (const sourceFile of sourceFiles) {
    const visit = (node: ts.Node): void => {
      if (functionLike(node) && node.body) declarations.push(node);
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return declarations;
}

function containsBoundaryValidation(
  declaration: FunctionWithBody,
  checker: ts.TypeChecker,
  sanitizers: ReadonlySet<ts.SignatureDeclaration>,
): boolean {
  const body = declaration.body;
  if (!body) return false;
  let found = false;
  walkScoped(body, body, (node) => {
    if (!ts.isCallExpression(node)) return;
    if (isActualSchemaCall(node, checker)) found = true;
    const resolved = resolvedDeclaration(node, checker);
    if (resolved && sanitizers.has(resolved)) found = true;
  });
  return found;
}

function returnStates(
  declaration: FunctionWithBody,
  checker: ts.TypeChecker,
  sanitizers: ReadonlySet<ts.SignatureDeclaration>,
  taintedReturns: ReadonlySet<ts.SignatureDeclaration>,
  taintedParameters: boolean,
): ValueState[] {
  const body = declaration.body;
  if (!body) return [];
  const environment = buildEnvironment(
    declaration,
    checker,
    sanitizers,
    taintedReturns,
    taintedParameters,
  );
  if (ts.isArrowFunction(declaration) && !ts.isBlock(body)) {
    return [stateOfExpression(body, checker, environment, sanitizers, taintedReturns)];
  }
  const states: ValueState[] = [];
  walkScoped(body, body, (node) => {
    if (ts.isReturnStatement(node) && node.expression) {
      states.push(stateOfExpression(
        node.expression,
        checker,
        environment,
        sanitizers,
        taintedReturns,
      ));
    }
  });
  return states;
}

function buildFunctionSummaries(
  sourceFiles: readonly ts.SourceFile[],
  checker: ts.TypeChecker,
): {
  sanitizers: Set<ts.SignatureDeclaration>;
  taintedReturns: Set<ts.SignatureDeclaration>;
} {
  const declarations = collectFunctionDeclarations(sourceFiles);
  const sanitizers = new Set<ts.SignatureDeclaration>();
  const taintedReturns = new Set<ts.SignatureDeclaration>();

  for (let iteration = 0; iteration < declarations.length + 2; iteration += 1) {
    let changed = false;
    for (const declaration of declarations) {
      if (!sanitizers.has(declaration) && containsBoundaryValidation(declaration, checker, sanitizers)) {
        const states = returnStates(declaration, checker, sanitizers, taintedReturns, true);
        if (
          states.includes('validated')
          && states.every((state) => state !== 'tainted')
        ) {
          sanitizers.add(declaration);
          changed = true;
        }
      }
      if (!taintedReturns.has(declaration)) {
        const states = returnStates(declaration, checker, sanitizers, taintedReturns, false);
        if (states.includes('tainted')) {
          taintedReturns.add(declaration);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return { sanitizers, taintedReturns };
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function isUnknownOrAny(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any)) return true;
  const awaited = checker.getAwaitedType(type);
  return awaited && awaited !== type ? isUnknownOrAny(awaited, checker) : false;
}

function enclosingFunction(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
  for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
    if (functionLike(parent)) return parent;
  }
  return undefined;
}

function isNullish(node: ts.Expression): boolean {
  return node.kind === ts.SyntaxKind.NullKeyword
    || (ts.isIdentifier(node) && node.text === 'undefined');
}

function isJsonStringifyCall(node: ts.Node, checker: ts.TypeChecker): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false;
  if (
    ts.isPropertyAccessExpression(node.expression)
    && ts.isIdentifier(node.expression.expression)
    && node.expression.expression.text === 'JSON'
    && node.expression.name.text === 'stringify'
  ) return true;
  const declaration = checker.getResolvedSignature(node)?.declaration;
  return declaration !== undefined
    && declarationName(declaration) === 'stringify'
    && declarationHasNamedAncestor(declaration, JSON_DECLARATION_OWNERS);
}

function returnedExpressions(declaration: FunctionWithBody): ts.Expression[] {
  const body = declaration.body;
  if (!body) return [];
  if (ts.isArrowFunction(declaration) && !ts.isBlock(body)) return [body];
  const expressions: ts.Expression[] = [];
  walkScoped(body, body, (node) => {
    if (ts.isReturnStatement(node) && node.expression) expressions.push(node.expression);
  });
  return expressions;
}

function containsJsonSerialization(
  expression: ts.Expression,
  checker: ts.TypeChecker,
  serializers: ReadonlySet<ts.SignatureDeclaration>,
): boolean {
  if (functionLike(expression)) return false;
  let found = false;
  walkScoped(expression, expression, (node) => {
    if (!ts.isCallExpression(node)) return;
    const declaration = resolvedDeclaration(node, checker);
    if (isJsonStringifyCall(node, checker) || (declaration && serializers.has(declaration))) {
      found = true;
    }
  });
  return found;
}

function buildJsonSerializerSummaries(
  sourceFiles: readonly ts.SourceFile[],
  checker: ts.TypeChecker,
): Set<ts.SignatureDeclaration> {
  const declarations = collectFunctionDeclarations(sourceFiles);
  const serializers = new Set<ts.SignatureDeclaration>();
  for (let iteration = 0; iteration < declarations.length + 1; iteration += 1) {
    let changed = false;
    for (const declaration of declarations) {
      if (serializers.has(declaration)) continue;
      if (returnedExpressions(declaration).some((expression) => (
        containsJsonSerialization(expression, checker, serializers)
      ))) {
        serializers.add(declaration);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return serializers;
}

function collectJsonSerializationCalls(
  node: ts.Node,
  checker: ts.TypeChecker,
  serializers: ReadonlySet<ts.SignatureDeclaration>,
): ts.CallExpression[] {
  const calls: ts.CallExpression[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child)) {
      const declaration = resolvedDeclaration(child, checker);
      if (isJsonStringifyCall(child, checker) || (declaration && serializers.has(declaration))) {
        calls.push(child);
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return calls;
}

export function analyzeSchemaBoundaryProgram(
  program: ts.Program,
  sourceFiles: readonly ts.SourceFile[],
  displayPath: (sourceFile: ts.SourceFile) => string = (sourceFile) => sourceFile.fileName,
): SchemaBoundaryViolation[] {
  const checker = program.getTypeChecker();
  const summarySourceFiles = program.getSourceFiles().filter((sourceFile) => (
    !sourceFile.isDeclarationFile
    && !sourceFile.fileName.replaceAll('\\', '/').includes('/node_modules/')
  ));
  const { sanitizers, taintedReturns } = buildFunctionSummaries(summarySourceFiles, checker);
  const jsonSerializers = buildJsonSerializerSummaries(summarySourceFiles, checker);
  const violations: SchemaBoundaryViolation[] = [];

  for (const sourceFile of sourceFiles) {
    const environments = new Map<ts.Node, Map<ts.Symbol, ValueState>>();
    environments.set(sourceFile, buildEnvironment(sourceFile, checker, sanitizers, taintedReturns));
    const collectScopes = (node: ts.Node): void => {
      if (functionLike(node)) {
        environments.set(node, buildEnvironment(node, checker, sanitizers, taintedReturns));
      }
      ts.forEachChild(node, collectScopes);
    };
    collectScopes(sourceFile);
    const file = displayPath(sourceFile).replaceAll('\\', '/');
    const add = (node: ts.Node, rule: string) => violations.push({
      file,
      line: lineOf(sourceFile, node),
      rule,
    });
    const state = (node: ts.Expression) => {
      const scope = enclosingFunction(node) ?? sourceFile;
      return stateOfExpression(
        node,
        checker,
        environments.get(scope) ?? new Map(),
        sanitizers,
        taintedReturns,
      );
    };

    const visit = (node: ts.Node): void => {
      if (
        (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
        && node.type.kind !== ts.SyntaxKind.UnknownKeyword
        && state(node.expression) === 'tainted'
      ) add(node, 'concrete boundary type assertion');

      if (
        ts.isVariableDeclaration(node)
        && !ts.isIdentifier(node.name)
        && node.initializer
        && state(node.initializer) === 'tainted'
      ) add(node, 'destructures unvalidated boundary value');

      if (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
        && state(node.expression) === 'tainted'
        && !(ts.isPropertyAccessExpression(node) && ['catch', 'finally', 'then'].includes(node.name.text))
      ) add(node, 'reads unvalidated boundary property');

      if (ts.isCallExpression(node)) {
        if (
          isStaticJsonResponseCall(node, checker)
          || (ts.isIdentifier(node.expression) && node.expression.text === 'authJson')
        ) {
          const body = node.arguments[0];
          if (body && state(body) !== 'validated') add(node, 'unvalidated JSON response body');
        }
        if (
          ts.isIdentifier(node.expression)
          && ['Boolean', 'Number', 'String'].includes(node.expression.text)
          && node.arguments[0]
          && state(node.arguments[0]) === 'tainted'
        ) add(node, 'coerces unvalidated storage or JSON value');

        const declaration = resolvedDeclaration(node, checker);
        const isAllowedConsumer = isActualSchemaCall(node, checker)
          || isBoundarySourceCall(node, checker)
          || (declaration !== undefined && sanitizers.has(declaration))
          || (
            ts.isPropertyAccessExpression(node.expression)
            && ts.isIdentifier(node.expression.expression)
            && node.expression.expression.text === 'console'
          );
        if (
          !isAllowedConsumer
          && node.arguments.some((argument) => state(argument) === 'tainted')
        ) add(node, 'passes unvalidated boundary value to non-decoder');
      }

      if (
        ts.isBinaryExpression(node)
        && [
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
          ts.SyntaxKind.EqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsToken,
        ].includes(node.operatorToken.kind)
      ) {
        const left = state(node.left);
        const right = state(node.right);
        if (
          (left === 'tainted' && right !== 'validated' && !isNullish(node.right))
          || (right === 'tainted' && left !== 'validated' && !isNullish(node.left))
        ) add(node, 'compares unvalidated boundary value');
      }

      if (ts.isReturnStatement(node) && node.expression && state(node.expression) === 'tainted') {
        const owner = enclosingFunction(node);
        if (owner) {
          const signature = checker.getSignatureFromDeclaration(owner);
          const returnType = signature && checker.getReturnTypeOfSignature(signature);
          if (returnType && !isUnknownOrAny(returnType, checker)) add(node, 'returns unvalidated boundary value');
        }
      }

      if (
        ts.isNewExpression(node)
        && ts.isIdentifier(node.expression)
        && node.expression.text === 'Response'
        && node.arguments?.[0]
      ) {
        for (const serialization of collectJsonSerializationCalls(
          node.arguments[0],
          checker,
          jsonSerializers,
        )) {
          if (state(serialization) !== 'validated') {
            add(serialization, 'unvalidated JSON response body');
          }
        }
      }

      if (
        (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node))
        && /JSON\.parse|\.(?:json)\s*\(/u.test(node.getText(sourceFile))
      ) add(node, 'inline template JSON parser');

      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  return violations;
}

export function createSchemaBoundaryProgram(
  workspaceRoot: string,
  files: readonly string[],
): ts.Program {
  const configPath = ts.findConfigFile(workspaceRoot, ts.sys.fileExists, 'tsconfig.json');
  let options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    noEmit: true,
  };
  let configFiles: string[] = [];
  if (configPath) {
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
    options = { ...parsed.options, noEmit: true };
    configFiles = parsed.fileNames;
  }
  return ts.createProgram({
    rootNames: [...new Set([...configFiles, ...files])],
    options,
  });
}
