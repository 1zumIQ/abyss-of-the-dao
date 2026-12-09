/**
 * Lint for the Effect migration (docs/development/effect.md and the ADR of
 * 2026-12-09): time comes from Effect's Clock, Effect leaves through the kit,
 * and modules are imported by subpath. All four rules are syntactic, so they
 * run in Oxlint; `no-patched-time` is a ratchet held to each workspace's
 * lint-baseline.json.
 */
import { ratchetRule } from '../lint-baseline/baseline.mjs';

const effectModule = 'effect/Effect';
const runMethod = /^run(?:Promise|PromiseExit|Fork|Sync|SyncExit|Callback)(?:With)?$/u;

/** The literal module specifier of an import, export or `import()` node, if any. */
function moduleSource(node) {
  const source = node.source;
  return source?.type === 'Literal' && typeof source.value === 'string' ? source.value : null;
}

function propertyName(member) {
  if (member.computed) {
    return member.property.type === 'Literal' && typeof member.property.value === 'string'
      ? member.property.value
      : null;
  }
  return member.property.type === 'Identifier' ? member.property.name : null;
}

const noBarrelImport = {
  meta: {
    type: 'problem',
    docs: { description: 'Import Effect modules by subpath, never from the `effect` barrel.' },
    schema: [],
    messages: {
      barrel: "Import Effect by subpath, one module per line, such as `import * as Effect from 'effect/Effect'`. The `effect` barrel defeats tree-shaking (docs/development/effect.md).",
    },
  },
  create(context) {
    const check = (node) => {
      if (moduleSource(node) === 'effect') context.report({ node: node.source, messageId: 'barrel' });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      // `import('effect').Fiber` in a type: Oxlint names the specifier `source`,
      // typescript-eslint wraps it in a literal type under `argument`.
      TSImportType(node) {
        const specifier = node.source ?? (node.argument?.type === 'TSLiteralType' ? node.argument.literal : node.argument);
        if (specifier?.type === 'Literal' && specifier.value === 'effect') {
          context.report({ node: specifier, messageId: 'barrel' });
        }
      },
    };
  },
};

const runThroughKit = {
  meta: {
    type: 'problem',
    docs: { description: 'Leave Effect only through `@daoyuan/effect-kit/run`.' },
    schema: [],
    messages: {
      run: '`{{name}}` runs an Effect outside the kit. Use `runPromise` (a caller awaits) or `fork` (background work) from `@daoyuan/effect-kit/run`, which keep the failure, its spans and abort semantics.',
    },
  },
  create(context) {
    // Local names bound to the Effect module: `import * as Effect from 'effect/Effect'`,
    // or `import { Effect } from 'effect'` (which no-barrel-import also reports).
    const namespaces = new Set();
    return {
      ImportDeclaration(node) {
        const source = moduleSource(node);
        if (source !== effectModule && source !== 'effect') return;
        for (const specifier of node.specifiers) {
          if (source === effectModule && specifier.type === 'ImportNamespaceSpecifier') {
            namespaces.add(specifier.local.name);
          } else if (specifier.type === 'ImportSpecifier') {
            const imported = specifier.imported.type === 'Identifier' ? specifier.imported.name : specifier.imported.value;
            if (source === 'effect' && imported === 'Effect') namespaces.add(specifier.local.name);
            if (source === effectModule && runMethod.test(imported)) {
              context.report({ node: specifier, messageId: 'run', data: { name: `Effect.${imported}` } });
            }
          }
        }
      },
      MemberExpression(node) {
        if (node.object.type !== 'Identifier' || !namespaces.has(node.object.name)) return;
        const name = propertyName(node);
        if (name !== null && runMethod.test(name)) {
          context.report({ node, messageId: 'run', data: { name: `Effect.${name}` } });
        }
      },
    };
  },
};

/**
 * Vitest's fake-timer API. Every member patches the realm's clock or only
 * means something while it is patched.
 */
const patchedTimeMethods = new Set([
  'useFakeTimers',
  'useRealTimers',
  'isFakeTimers',
  'setSystemTime',
  'getMockedSystemTime',
  'advanceTimersByTime',
  'advanceTimersByTimeAsync',
  'advanceTimersToNextTimer',
  'advanceTimersToNextTimerAsync',
  'advanceTimersToNextFrame',
  'runAllTimers',
  'runAllTimersAsync',
  'runOnlyPendingTimers',
  'runOnlyPendingTimersAsync',
  'runAllTicks',
  'clearAllTimers',
  'getTimerCount',
]);

const noPatchedTime = ratchetRule({
  meta: {
    type: 'problem',
    docs: { description: "Do not patch the realm's clock in tests; move time with Effect's TestClock." },
    messages: {
      patched: '`vi.{{name}}` patches the global clock. Run the code under test on an injected runner and move time with `makeTestRunner().advance` or `TestClock.adjust` (docs/development/effect.md#tests).',
    },
  },
  create(_context, report) {
    return {
      MemberExpression(node) {
        if (node.object.type !== 'Identifier' || node.object.name !== 'vi') return;
        const name = propertyName(node);
        if (name !== null && patchedTimeMethods.has(name)) report({ node, messageId: 'patched', data: { name } });
      },
    };
  },
});

const timerGlobals = new Set(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval']);
const globalObjects = new Set(['globalThis', 'window', 'self', 'global']);

/**
 * Whether no enclosing scope declares `node`'s name. Oxlint's
 * `isGlobalReference` knows only the configured environments, and timers are
 * not ECMAScript globals, so walk the scopes instead.
 */
function isUndeclared(sourceCode, node) {
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    if ((scope.set.get(node.name)?.defs.length ?? 0) > 0) return false;
  }
  return true;
}

const noRawTimers = {
  meta: {
    type: 'problem',
    docs: { description: 'Migrated workspaces take time from Effect, not from the platform timers.' },
    schema: [],
    messages: {
      timer: '`{{name}}` is a raw timer. Sleep, time out and repeat with `Effect.sleep`, `Effect.timeout*` and `Schedule`; an Effect-free entry takes a `TimerPort` (docs/development/effect.md#time).',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      Identifier(node) {
        if (!timerGlobals.has(node.name)) return;
        const parent = node.parent;
        // Property keys, member properties and declarations are not references to the global.
        if (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if ((parent?.type === 'Property' || parent?.type === 'MethodDefinition' || parent?.type === 'PropertyDefinition')
          && parent.key === node && !parent.computed) return;
        // `ReturnType<typeof setTimeout>` names a type; it starts no timer.
        if (parent?.type === 'TSTypeQuery') return;
        if (!isUndeclared(sourceCode, node)) return;
        context.report({ node, messageId: 'timer', data: { name: node.name } });
      },
      MemberExpression(node) {
        if (node.object.type !== 'Identifier') return;
        const name = propertyName(node);
        if (name === null) return;
        if (globalObjects.has(node.object.name) && timerGlobals.has(name) && isUndeclared(sourceCode, node.object)) {
          context.report({ node, messageId: 'timer', data: { name: `${node.object.name}.${name}` } });
        } else if (node.object.name === 'AbortSignal' && name === 'timeout' && isUndeclared(sourceCode, node.object)) {
          context.report({ node, messageId: 'timer', data: { name: 'AbortSignal.timeout' } });
        }
      },
    };
  },
};

export const effectPlugin = {
  meta: { name: 'daoyuan-effect' },
  rules: {
    'no-barrel-import': noBarrelImport,
    'run-through-kit': runThroughKit,
    'no-patched-time': noPatchedTime,
    'no-raw-timers': noRawTimers,
  },
};

/** @alias */
export default effectPlugin;
