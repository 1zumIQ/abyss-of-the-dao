import type { Rule } from 'eslint';

/** Violation counts by rule, then by path relative to the workspace root. */
export type Baseline = Record<string, Record<string, number>>;

export const baselineFileName: string;

export function workspacePatterns(repoRoot?: string): string[];
export function owningWorkspace(relativePath: string, patterns: readonly string[], repoRoot?: string): string;
export function formatBaseline(baseline: Baseline): string;
export function readBaseline(workspaceDir: string): Baseline;
export function checkBaselineEntries(workspaceDir: string, targets: readonly string[], repoRoot?: string): string[];

export type BaselineLookup = (filename: string) => { counts: Baseline; key: string; workspace?: string };

export function ratchetRule(
  rule: {
    meta: Omit<Rule.RuleMetaData, 'messages'> & { messages: Record<string, string> };
    create: (context: Rule.RuleContext, report: (descriptor: Rule.ReportDescriptor) => void) => Rule.RuleListener;
  },
  options?: { lookup?: BaselineLookup },
): Rule.RuleModule;
