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

/** The name a property of an object pattern reads, such as `runFork` in `{ runFork: fork }`. */
function patternKey(property) {
  if (property.type !== 'Property') return null;
  if (!property.computed && property.key.type === 'Identifier') return property.key.name;
  return property.key.type === 'Literal' && typeof property.key.value === 'string' ? property.key.value : null;
}

/** An imported or exported name: an identifier or a string literal (`export { "a b" }`). */
function moduleExportName(node) {
  return node.type === 'Identifier' ? node.name : String(node.value);
}

const runThroughKit = {
  meta: {
    type: 'problem',
    docs: { description: 'Leave Effect only through `@daoyuan/effect-kit/run`.' },
    schema: [],
    messages: {
      run: '`{{name}}` runs an Effect outside the kit. Use `runPromise` (a caller awaits) or `fork` (background work) from `@daoyuan/effect-kit/run`, which keep the failure, its spans and abort semantics.',
      reexport: 'This re-exports `effect/Effect`, including its `run*` functions, around the kit. Import `effect/Effect` where it is used, and run Effects with `@daoyuan/effect-kit/run`.',
      runtime: 'A `ManagedRuntime` runs Effects outside the kit. Run Effects with `@daoyuan/effect-kit/run`; tests take a runner from `@daoyuan/effect-kit/testing`.',
    },
  },
  create(context) {
    // Local names bound to the Effect module: `import * as Effect from 'effect/Effect'`,
    // or `import { Effect } from 'effect'` (which no-barrel-import also reports).
    const namespaces = new Set();
    const reportRun = (node, name) => {
      context.report({ node, messageId: 'run', data: { name: `Effect.${name}` } });
    };
    return {
      ImportDeclaration(node) {
        const source = moduleSource(node);
        if (source === 'effect/ManagedRuntime') {
          context.report({ node: node.source, messageId: 'runtime' });
          return;
        }
        if (source !== effectModule && source !== 'effect') return;
        for (const specifier of node.specifiers) {
          if (source === effectModule && specifier.type === 'ImportNamespaceSpecifier') {
            namespaces.add(specifier.local.name);
          } else if (specifier.type === 'ImportSpecifier') {
            const imported = moduleExportName(specifier.imported);
            if (source === 'effect' && imported === 'Effect') namespaces.add(specifier.local.name);
            if (source === 'effect' && imported === 'ManagedRuntime') context.report({ node: specifier, messageId: 'runtime' });
            if (source === effectModule && runMethod.test(imported)) reportRun(specifier, imported);
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (moduleSource(node) !== effectModule) return;
        for (const specifier of node.specifiers) {
          const local = moduleExportName(specifier.local);
          if (runMethod.test(local)) reportRun(specifier, local);
        }
      },
      ExportAllDeclaration(node) {
        if (moduleSource(node) === effectModule) context.report({ node, messageId: 'reexport' });
      },
      ImportExpression(node) {
        if (moduleSource(node) === 'effect/ManagedRuntime') context.report({ node, messageId: 'runtime' });
      },
      MemberExpression(node) {
        if (node.object.type !== 'Identifier' || !namespaces.has(node.object.name)) return;
        const name = propertyName(node);
        if (name !== null && runMethod.test(name)) reportRun(node, name);
      },
      // `const { runFork } = Effect`
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern' || node.init?.type !== 'Identifier' || !namespaces.has(node.init.name)) return;
        for (const property of node.id.properties) {
          const name = patternKey(property);
          if (name !== null && runMethod.test(name)) reportRun(property, name);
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
/** Clocks a spy can replace: `vi.spyOn(Date, 'now')`, `vi.spyOn(performance, 'now')`. */
const clockObjects = new Set(['Date', 'performance']);

/** `Date` or `globalThis.performance`: the clock object an argument names, if any. */
function clockObject(node) {
  if (node?.type === 'Identifier') return clockObjects.has(node.name) ? node.name : null;
  if (node?.type === 'MemberExpression' && node.object.type === 'Identifier' && globalObjects.has(node.object.name)) {
    const name = propertyName(node);
    return name !== null && clockObjects.has(name) ? name : null;
  }
  return null;
}

const noPatchedTime = ratchetRule({
  meta: {
    type: 'problem',
    docs: { description: "Do not patch the realm's clock in tests; move time with Effect's TestClock." },
    messages: {
      patched: '`vi.{{name}}` patches the global clock. Run the code under test on an injected runner and move time with `makeTestRunner().advance` or `TestClock.adjust` (docs/development/effect.md#tests).',
      spied: 'Spying on `{{name}}` patches the global clock. Pass the time in (`now` as an argument, or `Clock` in Effect code) and move it with `makeTestRunner().advance` or `TestClock.adjust` (docs/development/effect.md#tests).',
    },
  },
  create(_context, report) {
    // `vi` and `vitest` are Vitest's globals; an import may rename either.
    const vitestNames = new Set(['vi', 'vitest']);
    const isVitest = (node) => node?.type === 'Identifier' && vitestNames.has(node.name);
    return {
      ImportDeclaration(node) {
        if (moduleSource(node) !== 'vitest') return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportSpecifier' && ['vi', 'vitest'].includes(moduleExportName(specifier.imported))) {
            vitestNames.add(specifier.local.name);
          }
        }
      },
      MemberExpression(node) {
        if (!isVitest(node.object)) return;
        const name = propertyName(node);
        if (name !== null && patchedTimeMethods.has(name)) report({ node, messageId: 'patched', data: { name } });
      },
      // `const { setSystemTime } = vi`
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern' || !isVitest(node.init)) return;
        for (const property of node.id.properties) {
          const name = patternKey(property);
          if (name !== null && patchedTimeMethods.has(name)) report({ node: property, messageId: 'patched', data: { name } });
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || !isVitest(callee.object) || propertyName(callee) !== 'spyOn') return;
        const [target, method] = node.arguments;
        const object = clockObject(target);
        if (object !== null && method?.type === 'Literal' && method.value === 'now') {
          report({ node, messageId: 'spied', data: { name: `${object}.now` } });
        }
      },
    };
  },
});

const timerGlobals = new Set(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval']);
const globalObjects = new Set(['globalThis', 'window', 'self', 'global']);
const timerModules = new Set(['timers', 'node:timers', 'timers/promises', 'node:timers/promises']);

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

/** Whether `node` is the name of a member, not a reference: `o.setTimeout`, `{ setTimeout: 1 }`, `{ setTimeout(): void }`. */
function isMemberName(node) {
  const parent = node.parent;
  if (parent?.type === 'MemberExpression') return parent.property === node && !parent.computed;
  if (['Property', 'MethodDefinition', 'PropertyDefinition', 'TSPropertySignature', 'TSMethodSignature', 'TSAbstractMethodDefinition', 'TSAbstractPropertyDefinition'].includes(parent?.type)) {
    return parent.key === node && !parent.computed;
  }
  return false;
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
    const report = (node, name) => {
      context.report({ node, messageId: 'timer', data: { name } });
    };
    return {
      Identifier(node) {
        if (!timerGlobals.has(node.name) || isMemberName(node)) return;
        const parent = node.parent;
        // Destructured names are reported with their pattern; `typeof setTimeout` names a type.
        if (parent?.type === 'Property' && parent.parent?.type === 'ObjectPattern') return;
        if (parent?.type === 'TSTypeQuery') return;
        // An imported or exported name is reported with its declaration, if at all.
        if (parent?.type === 'ImportSpecifier' || parent?.type === 'ExportSpecifier') return;
        if (!isUndeclared(sourceCode, node)) return;
        report(node, node.name);
      },
      MemberExpression(node) {
        if (node.object.type !== 'Identifier') return;
        const name = propertyName(node);
        if (name === null) return;
        if (globalObjects.has(node.object.name) && timerGlobals.has(name) && isUndeclared(sourceCode, node.object)) {
          report(node, `${node.object.name}.${name}`);
        } else if (node.object.name === 'AbortSignal' && name === 'timeout' && isUndeclared(sourceCode, node.object)) {
          report(node, 'AbortSignal.timeout');
        }
      },
      // `import { setTimeout as sleep } from 'node:timers/promises'`: every export of the timers modules is a timer.
      ImportDeclaration(node) {
        const source = moduleSource(node);
        if (source !== null && timerModules.has(source)) report(node.source, source);
      },
      ImportExpression(node) {
        const source = moduleSource(node);
        if (source !== null && timerModules.has(source)) report(node, source);
      },
      // `const { setTimeout: later } = globalThis`
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern' || node.init?.type !== 'Identifier') return;
        if (!globalObjects.has(node.init.name) || !isUndeclared(sourceCode, node.init)) return;
        for (const property of node.id.properties) {
          const name = patternKey(property);
          if (name !== null && timerGlobals.has(name)) report(property, `${node.init.name}.${name}`);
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
