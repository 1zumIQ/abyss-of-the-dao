import { compile, type AsyncTemplateFunction } from 'ejs';

/**
 * Executable models of the two host engines that consume a generated
 * character-pool Regex, so tests observe the outcome the host produces
 * instead of asserting the Regex text.
 */

const compiledTemplates = new Map<string, AsyncTemplateFunction>();

/**
 * Renders a prompt with the real EJS engine, as SillyTavern Prompt Template
 * (which embeds EJS 3.1) does. Compilation depends only on the template text
 * and options, so equal templates share one compiled function; each render
 * still runs it with its own locals.
 */
export function renderPromptTemplate(
  template: string,
  locals: Readonly<Record<string, unknown>>,
): Promise<string> {
  let compiled = compiledTemplates.get(template);
  if (compiled === undefined) {
    compiled = compile(template, { async: true });
    compiledTemplates.set(template, compiled);
  }
  return compiled({ ...locals });
}

/**
 * SillyTavern `regexFromString` (public/scripts/utils.js, release
 * 06bde939fb1e). A find expression without its opening slash is compiled as
 * literal pattern text, flags included.
 */
export function regexFromString(input: string): RegExp | undefined {
  try {
    const match = /(\/?)(.+)\1([a-z]*)/i.exec(input);
    if (match === null) return undefined;
    const pattern = match[2] ?? '';
    const flags = match[3] ?? '';
    if (flags !== '' && !/^(?!.*?(.).*?\1)[gmixXsuUAJ]+$/.test(flags)) {
      return RegExp(input);
    }
    return new RegExp(pattern, flags);
  } catch {
    return undefined;
  }
}

type RegexScript = Readonly<{
  findRegex: string;
  replaceString: string;
}>;

/**
 * SillyTavern `runRegexScript` (public/scripts/extensions/regex/engine.js) for
 * a replacement without `$n` groups, `{{match}}` or macros: one
 * `String.prototype.replace` with the compiled find expression, so only a
 * global expression replaces every placeholder of an entry.
 */
export function runRegexScript(script: RegexScript, text: string): string {
  const find = regexFromString(script.findRegex);
  if (find === undefined || text === '') return text;
  return text.replace(find, () => script.replaceString);
}
