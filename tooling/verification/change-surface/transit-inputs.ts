/**
 * The paths that are inputs of a workspace's `transit` task, as Turbo
 * resolves them from the root turbo.json and the workspace's own turbo.json.
 * A change to an input changes the workspace's `transit` hash and, through
 * `^transit`, every dependent's; a change to any other file of the workspace
 * reruns only the workspace's own tasks.
 */
export type TransitInputs = Readonly<{
  /** `$TURBO_DEFAULT$`: every file Git tracks in the workspace, which includes every path a diff names. */
  tracked: boolean;
  include: readonly RegExp[];
  /** `!` patterns, which remove matching paths whatever includes them. */
  exclude: readonly RegExp[];
}>;

const defaultInputs = '$TURBO_DEFAULT$';
const extendedInputs = '$TURBO_EXTENDS$';

/** The root turbo.json's `transit` inputs, before a workspace extends or replaces them. */
export function rootTransitInputs(text: string): readonly string[] {
  return transitInputList(text, 'turbo.json') ?? [defaultInputs];
}

/**
 * A workspace's `transit` inputs: its turbo.json's list, where
 * `$TURBO_EXTENDS$` stands for the root's, or the root's without one.
 */
export function workspaceTransitInputs(
  root: readonly string[],
  dir: string,
  text: string | null,
): TransitInputs {
  const source = `${dir}/turbo.json`;
  const own = text === null ? undefined : transitInputList(text, source);
  const inputs = own?.flatMap((input) => (input === extendedInputs ? root : [input])) ?? root;
  const patterns = inputs.filter((input) => input !== defaultInputs);
  return {
    tracked: inputs.includes(defaultInputs),
    include: patterns.filter((input) => !input.startsWith('!')).map((input) => turboGlob(input, source)),
    exclude: patterns.filter((input) => input.startsWith('!')).map((input) => turboGlob(input.slice(1), source)),
  };
}

/** Whether a path, relative to the workspace directory, is one of the inputs. */
export function isTransitInput(inputs: TransitInputs, relativePath: string): boolean {
  return (inputs.tracked || inputs.include.some((glob) => glob.test(relativePath)))
    && !inputs.exclude.some((glob) => glob.test(relativePath));
}

function transitInputList(text: string, source: string): readonly string[] | undefined {
  const config: unknown = JSON.parse(text);
  const inputs = (config as { tasks?: { transit?: { inputs?: unknown } } } | null)?.tasks?.transit?.inputs;
  if (inputs === undefined) return undefined;
  if (!Array.isArray(inputs) || !inputs.every((input) => typeof input === 'string')) {
    throw new Error(`${source}: tasks.transit.inputs must be a list of strings.`);
  }
  return inputs;
}

/**
 * Turbo's glob semantics for the syntax transit inputs use: `*` matches
 * within one path segment and `**` any number of whole segments, and neither
 * treats a leading dot specially. Anything else, such as `$TURBO_ROOT$`
 * inputs outside the workspace, is rejected rather than misread.
 */
function turboGlob(pattern: string, source: string): RegExp {
  const segments = pattern.split('/');
  if (/[$?[\]{}\\]/u.test(pattern) || segments.some((segment) => segment.includes('**') && segment !== '**')) {
    throw new Error(`${source}: the change-surface report models only * and ** in transit inputs, not ${pattern}.`);
  }
  const body = segments.map((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') return last ? '.*' : '(?:[^/]*/)*';
    return segment.split('*').map((literal) => literal.replace(/[.+^()|]/gu, '\\$&')).join('[^/]*') + (last ? '' : '/');
  });
  return new RegExp(`^${body.join('')}$`, 'u');
}
