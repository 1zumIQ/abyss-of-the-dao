import { describe, expect, it } from 'vitest';

import { workshopAuthoringEditorPageRequest } from './read-model';

describe('authoring editor page request', () => {
  it('selects an entry on the entries page and a style path on the assets page', () => {
    expect(workshopAuthoringEditorPageRequest('entries', 'entry_1')).toEqual({ section: 'entries', entryId: 'entry_1' });
    expect(workshopAuthoringEditorPageRequest('assets', 'assets/theme.css'))
      .toEqual({ section: 'assets', path: 'assets/theme.css' });
    expect(workshopAuthoringEditorPageRequest('readme', 'ignored')).toEqual({ section: 'readme' });
  });
});
