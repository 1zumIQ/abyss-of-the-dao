import { Minimatch } from 'minimatch';

type TransitPattern = (file: string, relativePath?: string) => boolean;

/**
 * The paths that are inputs of a workspace's `transit` task, as Turbo
 * resolves them from the root turbo.json and the workspace's own turbo.json.
 * A change to an input changes the workspace's `transit` hash and, through
 * `^transit`, every dependent's. A file can be a root input of several workspaces.
 */
export type TransitInputs = Readonly<{
  /** `$TURBO_DEFAULT$`: every file Git tracks in the workspace, which includes every path a diff names. */
  tracked: boolean;
  include: readonly TransitPattern[];
  /** `!` patterns, which remove matching paths whatever includes them. */
  exclude: readonly TransitPattern[];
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
    include: patterns.filter((input) => !input.startsWith('!')).map(turboGlob),
    exclude: patterns.filter((input) => input.startsWith('!')).map((input) => turboGlob(input.slice(1))),
  };
}

/** Only the file's owner receives a workspace-relative path. */
export function isTransitInput(inputs: TransitInputs, file: string, relativePath?: string): boolean {
  return ((relativePath !== undefined && inputs.tracked) || inputs.include.some((matches) => matches(file, relativePath)))
    && !inputs.exclude.some((matches) => matches(file, relativePath));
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
function turboGlob(pattern: string): TransitPattern {
  const prefix = '$TURBO_ROOT$/';
  const fromRoot = pattern.startsWith(prefix);
  const glob = new Minimatch(fromRoot ? pattern.slice(prefix.length) : pattern, {
    dot: true, nonegate: true, nocomment: true, noext: true,
  });
  return fromRoot ? (file) => glob.match(file) : (_, relative) => relative !== undefined && glob.match(relative);
}
