#!/usr/bin/env node

// The commit-msg hook: `<type>(scope): <summary>` with one of the types below
// and a summary of at most 50 characters. CONTRIBUTING.md says when a commit
// references an issue, which a hook cannot decide.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const COMMIT_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'test', 'chore', 'perf', 'ci', 'build', 'revert'];
export const SUMMARY_MAX_LENGTH = 50;

/** Subjects Git writes itself, or that a later rebase rewrites. */
const GENERATED = /^(?:Merge |Revert "|(?:fixup|squash|amend)! )/u;
const SUBJECT = /^(?<type>[a-z]+)(?:\((?<scope>[^()]*)\))?(?<breaking>!)?: (?<summary>.*)$/u;
const SCOPE = /^[a-z0-9][a-z0-9-]*(?:,[a-z0-9][a-z0-9-]*)*$/u;
const HAN_KANA_HANGUL = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * The problems of a commit message, as Git hands it to the hook: comment
 * lines and everything below a scissors line are not part of the message.
 * @param {string} message
 * @returns {string[]}
 */
export function commitMessageProblems(message) {
  const scissors = message.search(/^# -{24} >8 -{24}$/mu);
  const lines = (scissors === -1 ? message : message.slice(0, scissors))
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .map((line) => line.trimEnd());
  while (lines.length > 0 && lines[0] === '') lines.shift();
  const subject = lines[0] ?? '';
  if (subject === '') return ['The message is empty.'];
  if (GENERATED.test(subject)) return [];

  const match = SUBJECT.exec(subject);
  if (!match?.groups) {
    return [`Write the subject as "<type>(scope): <summary>", for example "fix(workshop): keep pagination clear of preview dock".`];
  }
  const { type, scope, summary } = match.groups;
  const problems = [];
  if (!COMMIT_TYPES.includes(type)) problems.push(`"${type}" is not a commit type; use one of ${COMMIT_TYPES.join(', ')}.`);
  if (scope !== undefined && !SCOPE.test(scope)) problems.push(`Write the scope "${scope}" in lower-case words joined by hyphens.`);
  if (summary.trim() === '') problems.push('The summary is empty.');
  if (summary !== summary.trim()) problems.push('Put exactly one space after the colon and none at the end.');
  if (summary.length > SUMMARY_MAX_LENGTH) {
    problems.push(`The summary has ${summary.length} characters; keep it to ${SUMMARY_MAX_LENGTH} and move detail to the body.`);
  }
  if (/[.!]$/u.test(summary)) problems.push('End the summary without punctuation.');
  if (/^\p{Lu}\p{Ll}/u.test(summary)) problems.push('Start the summary in lower case.');
  if (HAN_KANA_HANGUL.test(subject)) problems.push('Write the subject in English.');
  if (lines.length > 1 && lines[1] !== '') problems.push('Leave the second line empty; the body starts on the third.');
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: check.mjs <commit message file>');
    process.exit(2);
  }
  const problems = commitMessageProblems(readFileSync(file, 'utf8'));
  if (problems.length > 0) {
    console.error(`commit message rejected:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exit(1);
  }
}
