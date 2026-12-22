/**
 * How lint tells that code names a function of `effect/Effect`, shared by the
 * migration rules (oxlint-plugin.mjs) and the failure rules
 * (../error-causes/eslint-plugin.mjs). Purely syntactic, with scopes only to
 * tell an import from a local that shadows it.
 */
export const effectModule = 'effect/Effect';

/** The literal module specifier of an import, export or `import()` node, if any. */
export function moduleSource(node) {
  const source = node.source;
  return source?.type === 'Literal' && typeof source.value === 'string' ? source.value : null;
}

/** The static name a member access reads: `a.b` or `a['b']`. */
export function memberName(member) {
  if (member.computed) {
    return member.property.type === 'Literal' && typeof member.property.value === 'string'
      ? member.property.value
      : null;
  }
  return member.property.type === 'Identifier' ? member.property.name : null;
}

/** An imported or exported name: an identifier or a string literal (`export { "a b" }`). */
export function moduleExportName(node) {
  return node.type === 'Identifier' ? node.name : String(node.value);
}

/**
 * How a program reaches `effect/Effect`'s own functions: names bound to the
 * module (`import * as Effect from 'effect/Effect'`, `import { Effect } from
 * 'effect'`) and named imports by local name (`import { gen as run }` maps
 * `run` to `gen`).
 */
export function effectModuleBindings(program) {
  const modules = new Set();
  const named = new Map();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue;
    const source = moduleSource(statement);
    if (source !== effectModule && source !== 'effect') continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportNamespaceSpecifier' && source === effectModule) modules.add(specifier.local.name);
      if (specifier.type !== 'ImportSpecifier' || specifier.importKind === 'type') continue;
      const imported = moduleExportName(specifier.imported);
      if (source === 'effect' && imported === 'Effect') modules.add(specifier.local.name);
      if (source === effectModule) named.set(specifier.local.name, imported);
    }
  }
  return { modules, named };
}

/** Whether `identifier` refers to an import, not a parameter or local that shadows it. */
function refersToImport(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable !== undefined && variable.defs.length > 0) return variable.defs[0].type === 'ImportBinding';
  }
  return false;
}

/** The `effect/Effect` function an expression names through its import: `Effect.gen`, `gen`, or `run` for `import { gen as run }`. */
export function effectFunction(node, bindings, sourceCode) {
  if (node.type === 'MemberExpression' && node.object.type === 'Identifier' && bindings.modules.has(node.object.name)) {
    return refersToImport(sourceCode, node.object) ? memberName(node) : null;
  }
  if (node.type === 'Identifier' && bindings.named.has(node.name)) {
    return refersToImport(sourceCode, node) ? bindings.named.get(node.name) : null;
  }
  return null;
}
