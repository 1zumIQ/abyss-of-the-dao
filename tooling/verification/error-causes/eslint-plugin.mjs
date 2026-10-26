/**
 * Keeps error causes attached across custom error classes. ESLint's core
 * `preserve-caught-error` covers built-in constructors only; these rules apply
 * the same contract to the repository's own `*Error` classes.
 */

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

/** The caught error's name when `node` runs directly in a catch block. */
function caughtErrorName(node, ancestors) {
  let child = node;
  for (let index = ancestors.length - 1; index >= 0; index--) {
    const parent = ancestors[index];
    if (functionTypes.has(parent.type)) return null;
    if (parent.type === 'CatchClause') {
      return child === parent.body && parent.param?.type === 'Identifier' ? parent.param.name : null;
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
  if (!name || !errorClassName.test(name) || builtInErrors.has(name)) return null;
  const caught = caughtErrorName(node, ancestors);
  if (caught === null) return null;
  const names = new Set([caught]);
  const positionalArguments = [];
  for (const [index, argument] of created.arguments.entries()) {
    if (argument.type === 'Identifier' && argument.name === caught) positionalArguments.push(index);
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
      description: 'Require custom errors thrown from a catch block to carry the caught error as their cause.',
    },
    schema: [],
    messages: {
      missingCause: 'Pass the caught error `{{caught}}` to {{name}} as its cause, or disable this line with a reason.',
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    return {
      ThrowStatement(node) {
        const candidate = caughtErrorCandidate(node, context.sourceCode.getAncestors(node), visitorKeys);
        if (!candidate) return;
        const { created, name, caught, positionalArguments } = candidate;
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

export const errorCausePlugin = {
  meta: { name: 'daoyuan-errors' },
  rules: {
    'caught-error-cause': caughtErrorCause,
    'error-options': errorOptions,
  },
};

/** @alias */
export default errorCausePlugin;
