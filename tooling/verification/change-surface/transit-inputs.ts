import { Minimatch } from 'minimatch';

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
  include: readonly Minimatch[];
  /** `!` patterns, which remove matching paths whatever includes them. */
  exclude: readonly Minimatch[];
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
  return (inputs.tracked || inputs.include.some((glob) => glob.match(relativePath)))
    && !inputs.exclude.some((glob) => glob.match(relativePath));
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

/** Turbo includes dotfiles and handles exclusions separately from matching. */
function turboGlob(pattern: string, source: string): Minimatch {
  if (pattern.startsWith('$TURBO_ROOT$/')) {
    throw new RangeError(`${source}: the change-surface report requires workspace-relative transit inputs, got ${pattern}.`);
  }
  return new Minimatch(pattern, { dot: true, nonegate: true, nocomment: true, noext: true });
}
