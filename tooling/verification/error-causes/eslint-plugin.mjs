/**
 * Keeps error causes attached across custom error classes. ESLint's core
 * `preserve-caught-error` covers built-in constructors in a bound catch clause
 * only; these rules apply the same contract to the repository's own `*Error`
 * classes, to catch clauses that bind nothing, and to promise rejection
 * handlers (`.catch(fn)` and `.then(onFulfilled, fn)`).
 *
 * `no-silent-swallow` is a ratchet (see ../lint-baseline/baseline.mjs) against
 * catch blocks and rejection handlers that discard a failure.
 * `no-defect-as-failure` is a ratchet against Effect code that hides a bug
 * among its failures, and `map-error-keeps-cause` keeps a mapped failure's cause.
 */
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
  const callee = call.callee;
  if (callee?.type !== 'MemberExpression') return null;
  if (!callee.computed) return callee.property.type === 'Identifier' ? callee.property.name : null;
  return callee.property.type === 'Literal' && typeof callee.property.value === 'string' ? callee.property.value : null;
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
  if (created?.type !== 'NewExpression') return null;
  const name = calleeName(created.callee);
  if (!name || !errorClassName.test(name)) return null;
  const builtIn = builtInErrors.has(name);
  const context = catcher(node, ancestors);
  if (context === null) return null;
  const { caught, handler } = context;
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

/**
 * A ratchet against failures that disappear (failure reporting contract,
 * rule 5; Effect ADR, decision 3). A comment does not make a swallow visible
 * to anyone reading telemetry; handle the failure, log it, or keep the site
 * behind a disable directive whose reason says why losing it is correct.
 */
const noSilentSwallow = ratchetRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow catch blocks and promise rejection handlers that discard a failure without handling it.',
    },
    messages: {
      emptyCatch: 'This catch block discards the failure. Handle it, log it at the level it deserves, or disable this line with the reason losing it is correct.',
      emptyHandler: 'This rejection handler discards the failure. Handle it, log it at the level it deserves, or disable this line with the reason losing it is correct.',
    },
  },
  create(_context, report) {
    return {
      CatchClause(node) {
        if (node.body.body.every(isInert)) report({ node, messageId: 'emptyCatch' });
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

function memberName(member) {
  if (member.type !== 'MemberExpression') return null;
  if (!member.computed) return member.property.type === 'Identifier' ? member.property.name : null;
  return member.property.type === 'Literal' && typeof member.property.value === 'string' ? member.property.value : null;
}

/** The names an import binds to the Effect module: `import * as Effect from 'effect/Effect'`. */
function effectNamespaces(node) {
  const source = node.source.value;
  return node.specifiers.filter((specifier) => (source === 'effect/Effect' && specifier.type === 'ImportNamespaceSpecifier')
    || (source === 'effect' && specifier.type === 'ImportSpecifier'
      && (specifier.imported.name ?? specifier.imported.value) === 'Effect')).map((specifier) => specifier.local.name);
}

/**
 * Visitors that call `check(call, handler)` for every `Effect.<method>(…)`,
 * with the handler in its last argument, data-first or in a pipe.
 */
function effectHandlerVisitors(method, check) {
  const namespaces = new Set();
  return {
    ImportDeclaration(node) {
      for (const name of effectNamespaces(node)) namespaces.add(name);
    },
    CallExpression(node) {
      const { callee } = node;
      if (callee.type !== 'MemberExpression' || callee.object.type !== 'Identifier') return;
      if (namespaces.has(callee.object.name) && memberName(callee) === method) check(node, node.arguments.at(-1), namespaces);
    },
  };
}

const isInlineFunction = (node) => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';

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
  create(_context, report) {
    return effectHandlerVisitors('catchDefect', (call, handler, namespaces) => {
      const isFail = (node) => node?.type === 'MemberExpression' && node.object.type === 'Identifier'
        && namespaces.has(node.object.name) && memberName(node) === 'fail';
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

/** Flags `Effect.mapError` callbacks whose new failure cannot carry the one they were given. */
const mapErrorKeepsCause = {
  meta: {
    type: 'problem',
    docs: { description: 'Require an `Effect.mapError` callback to pass on the failure it maps.' },
    schema: [],
    messages: {
      dropsCause: 'This `mapError` callback drops the failure it maps. Pass it on as the new failure\'s `cause`, or disable this line with the reason losing it is correct (docs/development/effect.md#failures).',
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    return effectHandlerVisitors('mapError', (_call, handler) => {
      if (!isInlineFunction(handler)) return;
      const [parameter] = handler.params;
      const keeps = parameter?.type === 'ObjectPattern'
        ? parameter.properties.some((property) => property.type === 'RestElement' || propertyName(property) === 'cause')
        : parameter?.type === 'Identifier' && usesWhole(handler.body, parameter.name, visitorKeys);
      if (!keeps) context.report({ node: handler, messageId: 'dropsCause' });
    });
  },
};

/**
 * Flags Effect code that drops a failure without saying why: `Effect.ignore`,
 * and a `catch*` handler that only returns `Effect.void` or
 * `Effect.succeed(undefined)`. The guide requires a comment with the reason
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
    // Names bound to the Effect module, and `ignore`-style functions imported by name.
    const namespaces = new Set();
    const ignores = new Map();
    let comments;
    const explained = (node) => {
      comments ??= sourceCode.getAllComments();
      let statement = node;
      while (statement.parent && !/Statement$|Declaration$/u.test(statement.type)) statement = statement.parent;
      const lines = new Set([node.loc.start.line - 1, statement.loc.start.line - 1]);
      return comments.some((comment) => lines.has(comment.loc.end.line) && !/^\s*oxlint-/u.test(comment.value));
    };
    const isEffect = (node) => node?.type === 'Identifier' && namespaces.has(node.name);
    /** `Effect.void`, `Effect.succeed()` or `Effect.succeed(undefined)`. */
    const isVoidEffect = (node) => {
      if (node?.type === 'MemberExpression') return isEffect(node.object) && memberName(node) === 'void';
      if (node?.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false;
      if (!isEffect(node.callee.object) || memberName(node.callee) !== 'succeed') return false;
      const [value] = node.arguments;
      return value === undefined || isNothing(value);
    };
    const discardsFailure = (handler) => {
      return isInlineFunction(handler) && isVoidEffect(onlyReturned(handler));
    };
    const report = (node, name) => {
      if (!explained(node)) context.report({ node, messageId: 'discard', data: { name } });
    };
    return {
      ImportDeclaration(node) {
        for (const name of effectNamespaces(node)) namespaces.add(name);
        if (node.source.value !== 'effect/Effect') return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') continue;
          const imported = specifier.imported.name ?? specifier.imported.value;
          if (effectIgnores.has(imported)) ignores.set(specifier.local.name, imported);
        }
      },
      MemberExpression(node) {
        const name = memberName(node);
        if (isEffect(node.object) && name !== null && effectIgnores.has(name)) report(node, `Effect.${name}`);
      },
      Identifier(node) {
        const imported = ignores.get(node.name);
        if (imported === undefined || node.parent?.type === 'ImportSpecifier') return;
        if (node.parent?.type === 'MemberExpression' && node.parent.property === node && !node.parent.computed) return;
        report(node, `Effect.${imported}`);
      },
      CallExpression(node) {
        const name = node.callee.type === 'MemberExpression' && isEffect(node.callee.object) ? memberName(node.callee) : null;
        if (name === null || !effectCatchers.has(name)) return;
        const handlers = node.arguments.flatMap((argument) => (argument.type === 'ObjectExpression'
          ? argument.properties.map((property) => (property.type === 'Property' ? property.value : null))
          : [argument]));
        if (handlers.some(discardsFailure)) report(node, `Effect.${name}`);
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
