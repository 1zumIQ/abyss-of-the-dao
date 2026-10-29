import { render } from 'ejs';

/**
 * Renders a prompt with the real EJS engine, as SillyTavern Prompt Template
 * (which embeds EJS 3.1) does, so tests observe what the host produces
 * instead of asserting the Regex text.
 */
export function renderPromptTemplate(
  template: string,
  locals: Readonly<Record<string, unknown>>,
): Promise<string> {
  return render(template, { ...locals }, { async: true });
}
