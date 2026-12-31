/**
 * Keeps error causes attached across custom error classes. ESLint's core
 * `preserve-caught-error` covers built-in constructors in a bound catch clause
 * only; these rules apply the same contract to every other thrown failure (the
 * repository's error classes, tagged errors and the factories that build them),
 * to catch clauses that bind nothing, and to promise rejection handlers
 * (`.catch(fn)` and `.then(onFulfilled, fn)`).
 *
 * `no-silent-swallow` rejects catch blocks and rejection handlers that discard a
 * failure. `no-defect-as-failure` rejects Effect code that hides a bug among its
 * failures. Both were ratchets (see ../lint-baseline/baseline.mjs) and still take
 * their `baseline` option; `map-error-keeps-cause` keeps a mapped failure's cause,
 * and `explained-effect-discard` asks why an Effect loses one.
 */
import {
  effectFunction,
  effectModuleBindings,
  memberName,
  moduleExportName,
  moduleSource,
} from '../effect-rules/effect-bindings.mjs';
import { ratchetRule } from '../lint-baseline/baseline.mjs';

const errorClassName = /Error$/u;
const builtInErrors = new Set([
  'AggregateError',
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
]);
/** Thrown to answer a request, never to report a failure. */
const controlFlowConstructors = new Set(['Response']);
const functionTypes = new Set(['ArrowFunctionExpression', 'FunctionDeclaration', 'FunctionExpression']);

function calleeName(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
    return node.property.name;
  }
  return null;
}

function propertyName(property) {
  if (property.type !== 'Property' || property.computed) return null;
  if (property.key.type === 'Identifier') return property.key.name;
  return property.key.type === 'Literal' ? String(property.key.value) : null;
}

/** Whether `node` contains an identifier named in `names`, without entering nested functions. */
function references(node, names, visitorKeys) {
  if (!node || typeof node.type !== 'string') return false;
  if (node.type === 'Identifier') return names.has(node.name);
  if (functionTypes.has(node.type)) return false;
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    return Array.isArray(child)
      ? child.some((item) => references(item, names, visitorKeys))
      : references(child, names, visitorKeys);
  });
}

/** The method a call invokes on its receiver, such as `catch` in `promise.catch(...)` or `promise['catch'](...)`. */
function calledMethod(call) {
  return call.callee?.type === 'MemberExpression' ? memberName(call.callee) : null;
}

/** Whether `fn` is a promise rejection handler: `.catch(fn)` or `.then(onFulfilled, fn)`. */
function isRejectionHandler(fn, parent) {
  if (parent?.type !== 'CallExpression') return false;
  const method = calledMethod(parent);
  return (method === 'catch' && parent.arguments[0] === fn)
    || (method === 'then' && parent.arguments[1] === fn);
}

/**
 * Where `node` runs directly: a catch block or a promise rejection handler.
 * `caught` is the bound name, or null when the clause or handler binds nothing.
 * A nested function is its own scope, so a throw inside one has no catcher.
 */
function catcher(node, ancestors) {
  let child = node;
  for (let index = ancestors.length - 1; index >= 0; index--) {
    const parent = ancestors[index];
    if (functionTypes.has(parent.type)) {
      if (!isRejectionHandler(parent, ancestors[index - 1])) return null;
      const [parameter] = parent.params;
      if (parameter === undefined) return { caught: null, handler: true };
      return parameter.type === 'Identifier' ? { caught: parameter.name, handler: true } : null;
    }
    if (parent.type === 'CatchClause') {
      if (child !== parent.body) return null;
      if (parent.param === null) return { caught: null, handler: false };
      return parent.param.type === 'Identifier' ? { caught: parent.param.name, handler: false } : null;
    }
    child = parent;
  }
  return null;
}

/** The syntax shared by the rule and its parser's decision to request types. */
function caughtErrorCandidate(node, ancestors, visitorKeys) {
  const created = node.argument;
  if (created?.type !== 'NewExpression' && created?.type !== 'CallExpression') return null;
  const name = calleeName(created.callee);
  if (!name || controlFlowConstructors.has(name)) return null;
  const builtIn = builtInErrors.has(name);
  const context = catcher(node, ancestors);
  if (context === null) return null;
  const { caught, handler } = context;
  // A factory carries the caught value if it is given it at all; its own body builds the error.
  if (created.type === 'CallExpression') {
    return caught !== null && references(created, new Set([caught]), visitorKeys)
      ? null : { created, name, caught, positionalArguments: [] };
  }
  // Nothing binds the caught value, so nothing can carry it.
  if (caught === null) return { created, name, caught, positionalArguments: [] };
  // The core preserve-caught-error rule owns built-in errors in a bound catch clause.
  if (builtIn && !handler) return null;
  const names = new Set([caught]);
  const positionalArguments = [];
  for (const [index, argument] of created.arguments.entries()) {
    // A built-in error's positional arguments are its message, never its cause.
    if (!builtIn && argument.type === 'Identifier' && argument.name === caught) positionalArguments.push(index);
    if (argument.type === 'ObjectExpression' && argument.properties.some((property) => (
      propertyName(property) === 'cause' && references(property.value, names, visitorKeys)
    ))) return null;
  }
  return { created, name, caught, positionalArguments };
}

/** Raw parser ASTs have no parent links, so carry ancestors during this walk. */
export function needsCaughtErrorTypes(ast, visitorKeys) {
  const ancestors = [];
  function visit(node) {
    if (node.type === 'ThrowStatement'
      && caughtErrorCandidate(node, ancestors, visitorKeys)?.positionalArguments.length > 0) return true;
    ancestors.push(node);
    const needsTypes = (visitorKeys[node.type] ?? []).some((key) => {
      const child = node[key];
      return Array.isArray(child) ? child.some((item) => item && visit(item)) : child && visit(child);
    });
    ancestors.pop();
    return needsTypes;
  }
  return visit(ast);
}

/** With type information, the declared name of the constructor parameter at `index`. */
function parameterName(context, created, index) {
  const services = context.sourceCode.parserServices;
  if (!services?.program || !services.esTreeNodeToTSNodeMap) return undefined;
  const signature = services.program.getTypeChecker()
    .getResolvedSignature(services.esTreeNodeToTSNodeMap.get(created));
  return signature?.getParameters()[index]?.getName();
}

const caughtErrorCause = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require errors thrown from a catch block or promise rejection handler to carry the caught error as their cause.',
    },
    schema: [],
    messages: {
      missingCause: 'Pass the caught error `{{caught}}` to {{name}} as its cause, or disable this line with a reason.',
      unboundCause: 'Bind the caught value and pass it to {{name}} as its cause, or disable this line with a reason.',
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    return {
      ThrowStatement(node) {
        const candidate = caughtErrorCandidate(node, context.sourceCode.getAncestors(node), visitorKeys);
        if (!candidate) return;
        const { created, name, caught, positionalArguments } = candidate;
        if (caught === null) {
          context.report({ node: created, messageId: 'unboundCause', data: { name } });
          return;
        }
        const carriesCause = positionalArguments.some((index) => {
          // A constructor may take the cause positionally; its own forwarding is checked by error-options.
          const parameter = parameterName(context, created, index);
          return parameter === undefined || parameter === 'cause';
        });
        if (!carriesCause) {
          context.report({ node: created, messageId: 'missingCause', data: { caught, name } });
        }
      },
    };
  },
};

/** Constructor parameter names, mapped to their type annotations. */
function constructorParameters(constructor) {
  const parameters = new Map();
  for (let parameter of constructor.params) {
    if (parameter.type === 'TSParameterProperty') parameter = parameter.parameter;
    if (parameter.type === 'AssignmentPattern') parameter = parameter.left;
    if (parameter.type === 'RestElement') {
      if (parameter.argument.type === 'Identifier') parameters.set(parameter.argument.name, { rest: true });
      continue;
    }
    if (parameter.type === 'Identifier') {
      parameters.set(parameter.name, { annotation: parameter.typeAnnotation?.typeAnnotation });
    }
  }
  return parameters;
}

/** Type aliases and interfaces declared at the top of the file, by name. */
function localTypes(program) {
  const types = new Map();
  for (const statement of program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type === 'TSTypeAliasDeclaration' || declaration?.type === 'TSInterfaceDeclaration') {
      types.set(declaration.id.name, declaration);
    }
  }
  return types;
}

/**
 * Whether a type can carry a cause: it names ErrorOptions, declares a `cause`
 * member, or refers to a local alias or interface that does.
 */
function carriesErrorOptions(node, types, visitorKeys, seen = new Set()) {
  if (!node || typeof node.type !== 'string') return false;
  if (node.type === 'TSPropertySignature' && !node.computed && node.key.type === 'Identifier') {
    return node.key.name === 'cause';
  }
  const referenced = node.type === 'TSTypeReference' ? node.typeName
    : node.type === 'TSInterfaceHeritage' ? node.expression : null;
  if (referenced?.type === 'Identifier') {
    if (referenced.name === 'ErrorOptions') return true;
    const declaration = types.get(referenced.name);
    if (declaration && !seen.has(declaration)) {
      seen.add(declaration);
      if (carriesErrorOptions(declaration, types, visitorKeys, seen)) return true;
    }
  }
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    return Array.isArray(child)
      ? child.some((item) => carriesErrorOptions(item, types, visitorKeys, seen))
      : carriesErrorOptions(child, types, visitorKeys, seen);
  });
}

/** Whether a super() argument passes on options or a cause the caller supplied. */
function forwardsCause(argument, parameters, lookup) {
  const { types, visitorKeys } = lookup;
  switch (argument.type) {
    case 'Identifier': {
      const parameter = parameters.get(argument.name);
      return parameter !== undefined && carriesErrorOptions(parameter.annotation, types, visitorKeys);
    }
    case 'SpreadElement':
      return argument.argument.type === 'Identifier' && parameters.get(argument.argument.name)?.rest === true;
    case 'ObjectExpression':
      return argument.properties.some((property) => (
        property.type === 'SpreadElement'
          ? forwardsCause(property.argument, parameters, lookup)
          : propertyName(property) === 'cause'
            && references(property.value, new Set(parameters.keys()), visitorKeys)
      ));
    case 'ConditionalExpression':
      return forwardsCause(argument.consequent, parameters, lookup)
        || forwardsCause(argument.alternate, parameters, lookup);
    case 'LogicalExpression':
      return forwardsCause(argument.left, parameters, lookup)
        || forwardsCause(argument.right, parameters, lookup);
    default:
      return false;
  }
}

const errorOptions = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require custom error constructors to accept ErrorOptions or a cause and pass it to super().',
    },
    schema: [],
    messages: {
      dropsOptions: 'The {{name}} constructor must accept `options?: ErrorOptions` (or a cause) and pass it to super(), or disable this line with a reason.',
    },
  },
  create(context) {
    const lookup = { types: localTypes(context.sourceCode.ast), visitorKeys: context.sourceCode.visitorKeys };
    const constructors = [];
    return {
      'MethodDefinition[kind="constructor"]'(node) {
        const errorClass = node.parent.parent;
        const superClass = calleeName(errorClass.superClass);
        constructors.push(superClass !== null && errorClassName.test(superClass)
          ? { parameters: constructorParameters(node.value), forwards: false }
          : null);
      },
      'MethodDefinition[kind="constructor"]:exit'(node) {
        const constructor = constructors.pop();
        if (constructor && !constructor.forwards) {
          const errorClass = node.parent.parent;
          context.report({
            node: errorClass.id ?? node,
            messageId: 'dropsOptions',
            data: { name: errorClass.id?.name ?? 'error' },
          });
        }
      },
      'CallExpression[callee.type="Super"]'(node) {
        const constructor = constructors.at(-1);
        if (constructor && node.arguments.some((argument) => (
          forwardsCause(argument, constructor.parameters, lookup)
        ))) constructor.forwards = true;
      },
    };
  },
};

/** A statement that does nothing with a failure: `;` or `void error;`. */
function isInert(statement) {
  return statement.type === 'EmptyStatement'
    || (statement.type === 'ExpressionStatement' && statement.expression.type === 'UnaryExpression'
      && statement.expression.operator === 'void' && statement.expression.argument.type === 'Identifier');
}

/** Whether an expression evaluates to nothing: `undefined`, `null` or `void x`. */
function isNothing(node) {
  return (node.type === 'Identifier' && node.name === 'undefined')
    || (node.type === 'Literal' && node.value === null && node.regex === undefined && node.bigint === undefined)
    || (node.type === 'UnaryExpression' && node.operator === 'void');
}

/**
 * Whether a rejection handler discards the failure: a function whose body is
 * empty, only returns nothing, or a reference named `noop`. A handler that
 * returns a fallback value, logs or rethrows decides something and passes.
 */
function discardsRejection(handler) {
  if (handler.type === 'Identifier') return /^noop$/iu.test(handler.name);
  if (handler.type === 'MemberExpression') return /^noop$/iu.test(handler.property.name ?? '');
  if (handler.type !== 'ArrowFunctionExpression' && handler.type !== 'FunctionExpression') return false;
  if (handler.body.type !== 'BlockStatement') return isNothing(handler.body);
  return handler.body.body.every((statement) => (
    isInert(statement)
    || (statement.type === 'ReturnStatement' && (statement.argument === null || isNothing(statement.argument)))
  ));
}

/** Whether an expression is a bare fallback: nothing, a literal, a name or an empty collection. */
function isFallbackValue(node) {
  if (node === null || isNothing(node)) return true;
  switch (node.type) {
    case 'Literal':
    case 'Identifier':
      return true;
    case 'UnaryExpression':
      return isFallbackValue(node.argument);
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return isFallbackValue(node.expression);
    case 'ArrayExpression':
      return node.elements.length === 0;
    case 'ObjectExpression':
      return node.properties.length === 0;
    default:
      return false;
  }
}

/** The platform's own parsers: their throw means "not in this format", which the fallback states. */
const platformParsers = new Set(['BigInt', 'JSON.parse', 'RegExp', 'URL', 'atob', 'decodeURI', 'decodeURIComponent']);

/** Whether `node` calls a platform parser itself, outside nested functions. */
function callsPlatformParser(node, visitorKeys) {
  if (!node || typeof node.type !== 'string' || functionTypes.has(node.type)) return false;
  if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    const { callee } = node;
    const name = callee.type === 'MemberExpression' && callee.object.type === 'Identifier'
      ? `${callee.object.name}.${memberName(callee)}` : calleeName(callee);
    if (platformParsers.has(name)) return true;
  }
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    return Array.isArray(child)
      ? child.some((item) => callsPlatformParser(item, visitorKeys))
      : callsPlatformParser(child, visitorKeys);
  });
}

/** A comment that states a reason, not a lint directive. */
const isReason = (comment) => !/^\s*(?:ox|es)lint-/u.test(comment.value);

/**
 * A ratchet against failures that disappear (failure reporting contract,
 * rule 5; Effect ADR, decision 3). A comment does not make a swallow visible
 * to anyone reading telemetry; handle the failure, log it, or keep the site
 * behind a disable directive whose reason says why losing it is correct.
 *
 * A catch block that only returns a bare fallback answers its caller but
 * drops why it had to. That is the point of a probe, so a comment in the block
 * that says what the fallback means passes, and so does a platform parser,
 * whose failure has one meaning.
 */
const noSilentSwallow = ratchetRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow catch blocks and promise rejection handlers that discard a failure without handling it.',
    },
    messages: {
      emptyCatch: 'This catch block discards the failure. Handle it, log it at the level it deserves, or disable this line with the reason losing it is correct.',
      fallbackCatch: 'This catch block answers with a fallback and drops the failure. Keep or log the failure, or say in a comment in the block what the fallback means.',
      emptyHandler: 'This rejection handler discards the failure. Handle it, log it at the level it deserves, or disable this line with the reason losing it is correct.',
    },
  },
  create(context, report) {
    const { sourceCode } = context;
    const returnsFallback = (node) => {
      const [last] = node.body.body.slice(-1);
      return last?.type === 'ReturnStatement' && isFallbackValue(last.argument)
        && node.body.body.slice(0, -1).every(isInert)
        && !(node.param?.type === 'Identifier' && last.argument !== null
          && references(last.argument, new Set([node.param.name]), sourceCode.visitorKeys));
    };
    const statesReason = (node) => sourceCode.getAllComments().some((comment) => (
      comment.range[0] >= node.range[0] && comment.range[1] <= node.range[1] && isReason(comment)
    ));
    return {
      CatchClause(node) {
        if (node.body.body.every(isInert)) report({ node, messageId: 'emptyCatch' });
        else if (returnsFallback(node) && !statesReason(node)
          && !callsPlatformParser(node.parent.block, sourceCode.visitorKeys)) report({ node, messageId: 'fallbackCatch' });
      },
      CallExpression(node) {
        const method = calledMethod(node);
        const handler = method === 'catch' ? node.arguments[0] : method === 'then' ? node.arguments[1] : undefined;
        if (handler !== undefined && discardsRejection(handler)) report({ node: handler, messageId: 'emptyHandler' });
      },
    };
  },
});

const effectCatchers = new Set([
  'catch', 'catchCause', 'catchCauseFilter', 'catchCauseIf', 'catchDefect', 'catchEager', 'catchFilter', 'catchIf',
  'catchNoSuchElement', 'catchReason', 'catchReasons', 'catchTag', 'catchTags',
]);
const effectIgnores = new Set(['ignore', 'ignoreCause']);
/** Catchers that select no particular failure, so what they catch is unknown to a reader. */
const effectCatchAlls = new Set(['catch', 'catchCause', 'catchDefect', 'catchEager']);

/**
 * Visitors that call `check(call, handler, functionOf)` for every call of the
 * `effect/Effect` function `method`, however it was imported, with the handler
 * in its last argument, data-first or in a pipe. `functionOf` names the Effect
 * function another expression refers to.
 */
function effectHandlerVisitors(sourceCode, method, check) {
  let bindings;
  const functionOf = (node) => (node ? effectFunction(node, bindings, sourceCode) : null);
  return {
    Program(node) { bindings = effectModuleBindings(node); },
    CallExpression(node) {
      if (functionOf(node.callee) === method) check(node, node.arguments.at(-1), functionOf);
    },
  };
}

const isInlineFunction = (node) => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';

/** The inline function an options object names `key`, such as `catch` in `Effect.try({ try, catch })`. */
function inlineOption(options, key) {
  if (options?.type !== 'ObjectExpression') return null;
  const value = options.properties.find((property) => propertyName(property) === key)?.value;
  return isInlineFunction(value) ? value : null;
}

/** What a function only returns: its concise body, or the argument of its single `return`. */
function onlyReturned(fn) {
  if (fn.body.type !== 'BlockStatement') return fn.body;
  const [only, ...rest] = fn.body.body;
  return rest.length === 0 && only?.type === 'ReturnStatement' ? only.argument : null;
}

/**
 * A ratchet against `Effect.catchDefect(Effect.fail)`, which turns every bug of
 * the step into a failure, so a recovery, a retry or a report can no longer
 * tell it from one the code declared. A handler that converts the values it
 * recognizes and leaves the rest passes.
 */
const noDefectAsFailure = ratchetRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow turning every defect of an Effect into a failure.' },
    messages: {
      defectAsFailure: 'This turns every bug in the step into a failure. Raise a refusal with `yield* Effect.fail(…)`, wrap the call that throws one in `Effect.try` or `portStep`, or use `failWithRecordedDefects` where a step settles every failure (docs/development/effect.md#failures).',
    },
  },
  create(context, report) {
    return effectHandlerVisitors(context.sourceCode, 'catchDefect', (call, handler, functionOf) => {
      const isFail = (node) => functionOf(node) === 'fail';
      const forwards = () => {
        const [parameter] = handler.params;
        const returned = onlyReturned(handler);
        return parameter?.type === 'Identifier' && returned?.type === 'CallExpression' && isFail(returned.callee)
          && returned.arguments[0]?.type === 'Identifier' && returned.arguments[0].name === parameter.name;
      };
      if (isFail(handler) || (isInlineFunction(handler) && forwards())) report({ node: call, messageId: 'defectAsFailure' });
    });
  },
});

/**
 * Whether `node` uses the value named `name` itself, which can carry it on.
 * Reading one of its fields or testing its type does not, except its `cause`.
 */
function usesWhole(node, name, visitorKeys) {
  if (!node || typeof node.type !== 'string') return false;
  if (node.type === 'Identifier') return node.name === name;
  if (node.type === 'MemberExpression') {
    if (node.object.type === 'Identifier' && node.object.name === name) return memberName(node) === 'cause';
    return usesWhole(node.object, name, visitorKeys) || (node.computed && usesWhole(node.property, name, visitorKeys));
  }
  if (node.type === 'BinaryExpression' || (node.type === 'UnaryExpression' && node.operator === 'typeof')) return false;
  if (node.type === 'Property' && !node.computed) return usesWhole(node.value, name, visitorKeys);
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    return Array.isArray(child)
      ? child.some((item) => usesWhole(item, name, visitorKeys))
      : usesWhole(child, name, visitorKeys);
  });
}

const portsModule = '@daoyuan/effect-kit/ports';

/** The local names of the port helpers that take a `declare` callback, by import. */
function declaringPorts(program) {
  return new Set(program.body.flatMap((statement) => (
    statement.type === 'ImportDeclaration' && moduleSource(statement) === portsModule
      ? statement.specifiers.filter((specifier) => specifier.type === 'ImportSpecifier'
        && ['declareFailures', 'portStep'].includes(moduleExportName(specifier.imported)))
        .map((specifier) => specifier.local.name)
      : [])));
}

/**
 * Flags a callback that turns one failure into another and cannot carry the
 * one it was given: `Effect.mapError`, the `catch` of `Effect.try` and
 * `Effect.tryPromise`, a port's `declare`, and an `Effect.catch` that only
 * fails again.
 */
const mapErrorKeepsCause = {
  meta: {
    type: 'problem',
    docs: { description: 'Require a callback that maps an Effect failure to pass on the failure it maps.' },
    schema: [],
    messages: {
      dropsCause: 'This `{{name}}` callback drops the failure it maps. Pass it on as the new failure\'s `cause`, or disable this line with the reason losing it is correct (docs/development/effect.md#failures).',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const { visitorKeys } = sourceCode;
    let bindings;
    let ports;
    const functionOf = (node) => (node ? effectFunction(node, bindings, sourceCode) : null);
    const keepsCause = (handler) => {
      const [parameter] = handler.params;
      return parameter?.type === 'ObjectPattern'
        ? parameter.properties.some((property) => property.type === 'RestElement' || propertyName(property) === 'cause')
        : parameter?.type === 'Identifier' && usesWhole(handler.body, parameter.name, visitorKeys);
    };
    const check = (handler, name) => {
      if (isInlineFunction(handler) && !keepsCause(handler)) {
        context.report({ node: handler, messageId: 'dropsCause', data: { name } });
      }
    };
    return {
      Program(node) {
        bindings = effectModuleBindings(node);
        ports = declaringPorts(node);
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && ports.has(node.callee.name)) {
          check(node.arguments[1], node.callee.name);
          return;
        }
        const name = functionOf(node.callee);
        const handler = node.arguments.at(-1);
        if (name === 'mapError') check(handler, name);
        else if (name === 'try' || name === 'tryPromise') check(inlineOption(handler, 'catch'), 'catch');
        else if (effectCatchAlls.has(name) && isInlineFunction(handler)) {
          const returned = onlyReturned(handler);
          if (returned?.type === 'CallExpression' && functionOf(returned.callee) === 'fail') check(handler, name);
        }
      },
    };
  },
};

/**
 * Flags Effect code that drops a failure without saying why: `Effect.ignore`,
 * `Effect.orElseSucceed`, a `catch*` handler that only returns `Effect.void` or
 * `Effect.succeed(undefined)`, a catch-all handler or an `onFailure` that never
 * looks at the failure, and an `Effect.result` whose failure nobody reads. A
 * handler that selects its failure (`catchTag`, `catchIf`) and answers it with
 * a value has named what it lost. The guide requires a comment with the reason
 * losing the failure is correct; a comment on the line directly above the
 * call (or above its statement) is that reason.
 */
const explainedEffectDiscard = {
  meta: {
    type: 'problem',
    docs: { description: 'Require a reason beside every Effect that discards a failure.' },
    schema: [],
    messages: {
      discard: '`{{name}}` discards a failure. Handle or log it, or put a comment directly above that says why losing it is correct (docs/development/effect.md#failures).',
    },
  },
  create(context) {
    const { sourceCode } = context;
    let bindings;
    let comments;
    const functionOf = (node) => (node ? effectFunction(node, bindings, sourceCode) : null);
    const explained = (node) => {
      comments ??= sourceCode.getAllComments();
      let statement = node;
      while (statement.parent && !/Statement$|Declaration$/u.test(statement.type)) statement = statement.parent;
      const lines = new Set([node.loc.start.line - 1, statement.loc.start.line - 1]);
      return comments.some((comment) => lines.has(comment.loc.end.line) && isReason(comment));
    };
    /** `Effect.void`, `Effect.succeed()` or `Effect.succeed(undefined)`. */
    const isVoidEffect = (node) => {
      if (node?.type !== 'CallExpression') return functionOf(node) === 'void';
      if (functionOf(node.callee) !== 'succeed') return false;
      const [value] = node.arguments;
      return value === undefined || isNothing(value);
    };
    const discardsFailure = (handler) => {
      return isInlineFunction(handler) && isVoidEffect(onlyReturned(handler));
    };
    /** Whether an inline handler never looks at the failure it is given. */
    const ignoresFailure = (handler) => {
      if (!isInlineFunction(handler)) return false;
      const [parameter] = handler.params;
      if (parameter === undefined) return true;
      return parameter.type === 'Identifier'
        && sourceCode.getDeclaredVariables(handler).find(({ name }) => name === parameter.name)?.references.length === 0;
    };
    /** Failing again is a mapping, which `map-error-keeps-cause` checks. */
    const onlyFails = (handler) => {
      const returned = onlyReturned(handler);
      return returned?.type === 'CallExpression' && functionOf(returned.callee) === 'fail';
    };
    /** `Effect.result(step)`, `step.pipe(…, Effect.result)` or a `yield*` of either. */
    const isResult = (node) => {
      if (node?.type === 'YieldExpression') return isResult(node.argument);
      if (node?.type !== 'CallExpression') return false;
      return functionOf(node.callee) === 'result'
        || (calledMethod(node) === 'pipe' && functionOf(node.arguments.at(-1)) === 'result');
    };
    /** Whether a reference to a settled result can reach its failure: `r.failure`, or `r` handed on whole. */
    const reachesFailure = ({ identifier }) => {
      const { parent } = identifier;
      if (parent.type === 'VariableDeclarator') return parent.id !== identifier;
      if (parent.type === 'MemberExpression') return parent.object !== identifier || memberName(parent) === 'failure';
      return !(parent.type === 'CallExpression' && /^is(?:Success|Failure)$/u.test(calleeName(parent.callee) ?? ''));
    };
    const report = (node, name) => {
      if (!explained(node)) context.report({ node, messageId: 'discard', data: { name } });
    };
    return {
      Program(node) { bindings = effectModuleBindings(node); },
      MemberExpression(node) {
        const name = functionOf(node);
        if (effectIgnores.has(name)) report(node, `Effect.${name}`);
      },
      Identifier(node) {
        if (!effectIgnores.has(bindings.named.get(node.name)) || node.parent?.type === 'ImportSpecifier') return;
        if (node.parent?.type === 'MemberExpression' && node.parent.property === node && !node.parent.computed) return;
        const name = functionOf(node);
        if (name !== null) report(node, `Effect.${name}`);
      },
      CallExpression(node) {
        const name = functionOf(node.callee);
        if (name === 'orElseSucceed') {
          report(node, 'Effect.orElseSucceed');
          return;
        }
        if (name === 'match' || name === 'matchEffect') {
          const onFailure = inlineOption(node.arguments.at(-1), 'onFailure');
          if (onFailure !== null && ignoresFailure(onFailure) && !onlyFails(onFailure)) report(onFailure.parent, `Effect.${name}`);
          return;
        }
        if (name === null || !effectCatchers.has(name)) return;
        const handler = node.arguments.at(-1);
        if (effectCatchAlls.has(name) && ignoresFailure(handler) && !onlyFails(handler)) {
          report(node, `Effect.${name}`);
          return;
        }
        const handlers = node.arguments.flatMap((argument) => (argument.type === 'ObjectExpression'
          ? argument.properties.map((property) => (property.type === 'Property' ? property.value : null))
          : [argument]));
        if (handlers.some(discardsFailure)) report(node, `Effect.${name}`);
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !isResult(node.init)) return;
        const [variable] = sourceCode.getDeclaredVariables(node);
        if (variable !== undefined && !variable.references.some(reachesFailure)) report(node, 'Effect.result');
      },
    };
  },
};

export const errorCausePlugin = {
  meta: { name: 'daoyuan-errors' },
  rules: {
    'caught-error-cause': caughtErrorCause,
    'error-options': errorOptions,
    'no-silent-swallow': noSilentSwallow,
    'no-defect-as-failure': noDefectAsFailure,
    'map-error-keeps-cause': mapErrorKeepsCause,
    'explained-effect-discard': explainedEffectDiscard,
  },
};

/** @alias */
export default errorCausePlugin;
