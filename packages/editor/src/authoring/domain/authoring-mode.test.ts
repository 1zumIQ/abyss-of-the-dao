import { describe, expect, it } from 'vitest';

import { authoringModeSection } from './authoring-mode';

describe('authoring-mode sections', () => {
  it.each(['basic', 'entries', 'opening-presets', 'readme', 'assets', 'relations', 'release'] as const)(
    'shows the %s section of a full draft', (section) => {
      expect(authoringModeSection('full', section)).toBe(section);
    },
  );

  it.each(['basic', 'release'] as const)('shows the %s section of a single-character draft', (section) => {
    expect(authoringModeSection('single_character', section)).toBe(section);
  });

  it.each(['entries', 'opening-presets', 'readme', 'assets', 'relations'] as const)(
    'shows the character editor for the %s section of a single-character draft', (section) => {
      expect(authoringModeSection('single_character', section)).toBe('basic');
    },
  );

  it('shows relations of a single-character draft to an administrator', () => {
    expect(authoringModeSection('single_character', 'relations', true)).toBe('relations');
    expect(authoringModeSection('single_character', 'entries', true)).toBe('basic');
  });
});
