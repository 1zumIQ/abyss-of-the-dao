/**
 * Isolate scope holds only settled values. workerd binds a pending fetch,
 * KV, Cache API or Redis call, a timer or a dynamic `import()` to the request
 * that started it. A Promise kept in module scope or on `globalThis` reaches
 * later requests of the isolate; once its creator ends, it can never settle,
 * and every request that awaits it fails with "This promise was created by a
 * request that has since ended" or hangs (#692, #782). Share in-flight work
 * only inside one request; keep the settled value at isolate scope.
 *
 * The rule reports a function that stores a Promise, or an object or
 * collection holding one, in a module-scope binding or on `globalThis`:
 * assignment (`=`, `??=`, `||=`, `&&=`) to the binding or a member of it, and
 * `set`, `push`, `unshift` or `add` on it. It needs type information, which
 * the repository parser requests only for files that contain such a write.
 * State held by an object created once per isolate, such as a service
 * instance in module scope, is outside what it sees.
 */

const functionTypes = new Set(['ArrowFunctionExpression', 'FunctionDeclaration', 'FunctionExpression']);
const assignmentOperators = new Set(['=', '??=', '||=', '&&=']);
const writeMethods = new Set(['set', 'push', 'unshift', 'add']);
const globalObjects = new Set(['globalThis', 'self']);

/** The identifier a member chain starts from: `cache` in `cache.entries[key]`. */
function rootIdentifier(node) {
  let current = node;
  for (;;) {
    if (current?.type === 'MemberExpression') current = current.object;
    else if (current?.type === 'TSNonNullExpression' || current?.type === 'ChainExpression'
      || current?.type === 'TSAsExpression' || current?.type === 'TSSatisfiesExpression') current = current.expression;
    else return current?.type === 'Identifier' ? current : null;
  }
}

/** A write's target root and stored values, or null when `node` writes nothing. */
function storedValues(node) {
  if (node.type === 'AssignmentExpression' && assignmentOperators.has(node.operator)) {
    const root = rootIdentifier(node.left);
    return root === null ? null : { root, values: [node.right] };
  }
  if (node.type !== 'CallExpression') return null;
  const callee = node.callee.type === 'ChainExpression' ? node.callee.expression : node.callee;
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return null;
  const method = callee.property.name;
  if (!writeMethods.has(method)) return null;
  const root = rootIdentifier(callee.object);
  if (root === null) return null;
  const values = method === 'set' ? node.arguments.slice(1, 2) : node.arguments;
  return {
    root,
    values: values.map((value) => (value.type === 'SpreadElement' ? value.argument : value)),
  };
}

function declaredNames(pattern, names) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      names.add(pattern.name);
      break;
    case 'ObjectPattern':
      for (const property of pattern.properties) declaredNames(property.type === 'RestElement' ? property.argument : property.value, names);
      break;
    case 'ArrayPattern':
      for (const element of pattern.elements) declaredNames(element, names);
      break;
    case 'AssignmentPattern':
      declaredNames(pattern.left, names);
      break;
    case 'RestElement':
      declaredNames(pattern.argument, names);
      break;
    default:
  }
}

/** Bindings a module declares or imports at its top level. */
function moduleBindings(program) {
  const names = new Set();
  for (const statement of program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
      ? statement.declaration : statement;
    if (declaration?.type === 'VariableDeclaration') {
      for (const declarator of declaration.declarations) declaredNames(declarator.id, names);
    } else if (declaration?.type === 'ClassDeclaration' && declaration.id) {
      names.add(declaration.id.name);
    } else if (declaration?.type === 'ImportDeclaration' && declaration.importKind !== 'type') {
      for (const specifier of declaration.specifiers) names.add(specifier.local.name);
    }
  }
  return names;
}

/** Raw parser ASTs have no parent links or scopes: a write inside a function to a top-level name needs types. */
export function needsIsolateStateTypes(ast, visitorKeys) {
  const bindings = moduleBindings(ast);
  for (const name of globalObjects) bindings.add(name);
  function visit(node, inFunction) {
    if (inFunction) {
      const write = storedValues(node);
      if (write !== null && bindings.has(write.root.name)) return true;
    }
    const nested = inFunction || functionTypes.has(node.type);
    return (visitorKeys[node.type] ?? []).some((key) => {
      const child = node[key];
      return Array.isArray(child)
        ? child.some((item) => item && typeof item.type === 'string' && visit(item, nested))
        : child && typeof child.type === 'string' && visit(child, nested);
    });
  }
  return visit(ast, false);
}

/** Whether the identifier names a module-scope binding or the global object, after shadowing. */
function isIsolateScoped(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope !== null; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable === undefined) continue;
    if (scope.type === 'module') return true;
    // A global the module itself declares; ambient type declarations carry no definition.
    if (scope.type === 'global') return variable.defs.length > 0 || globalObjects.has(identifier.name);
    return false;
  }
  return globalObjects.has(identifier.name);
}

function isThenable(checker, type, depth = 0) {
  if (type.isUnion() || type.isIntersection()) return type.types.some((member) => isThenable(checker, member, depth));
  const then = checker.getPropertyOfType(type, 'then');
  if (then !== undefined) {
    const declaration = then.valueDeclaration ?? then.declarations?.[0];
    if (declaration !== undefined && checker.getTypeOfSymbolAtLocation(then, declaration).getCallSignatures().length > 0) {
      return true;
    }
  }
  // A Map, Set or array of pending work: one level of type arguments.
  return depth === 0 && checker.getTypeArguments?.(type)?.some((argument) => isThenable(checker, argument, depth + 1)) === true;
}

/** Object and array literals are checked member by member; other values by their type. */
function storesPending(services, checker, value) {
  if (value.type === 'ObjectExpression') {
    return value.properties.some((property) => storesPending(
      services, checker, property.type === 'SpreadElement' ? property.argument : property.value,
    ));
  }
  if (value.type === 'ArrayExpression') {
    return value.elements.some((element) => element !== null
      && storesPending(services, checker, element.type === 'SpreadElement' ? element.argument : element));
  }
  return isThenable(checker, checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(value)));
}

const settledIsolateState = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbid storing a pending Promise in module scope or on globalThis, where it outlives the request that created it.',
    },
    schema: [],
    messages: {
      pendingPromise: 'A Promise stored in isolate-scoped `{{name}}` belongs to the request that created it and never settles for later requests once that one ends. Await it and store the settled value, or share it only within the request.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const services = sourceCode.parserServices;
    if (!services?.program || !services.esTreeNodeToTSNodeMap) return {};
    const checker = services.program.getTypeChecker();
    let functionDepth = 0;
    const enter = () => {
      functionDepth += 1;
    };
    const exit = () => {
      functionDepth -= 1;
    };
    function check(node) {
      if (functionDepth === 0) return;
      const write = storedValues(node);
      if (write === null || !isIsolateScoped(sourceCode, write.root)) return;
      if (write.values.some((value) => storesPending(services, checker, value))) {
        context.report({ node, messageId: 'pendingPromise', data: { name: write.root.name } });
      }
    }
    return {
      ArrowFunctionExpression: enter,
      'ArrowFunctionExpression:exit': exit,
      FunctionDeclaration: enter,
      'FunctionDeclaration:exit': exit,
      FunctionExpression: enter,
      'FunctionExpression:exit': exit,
      AssignmentExpression: check,
      CallExpression: check,
    };
  },
};

export const isolateStatePlugin = {
  meta: { name: 'daoyuan-isolate' },
  rules: {
    'settled-isolate-state': settledIsolateState,
  },
};

/** @alias */
export default isolateStatePlugin;
