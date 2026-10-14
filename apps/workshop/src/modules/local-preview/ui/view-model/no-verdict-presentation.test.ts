import { describe, expect, it } from 'vitest';

import { localPreviewNoVerdictPresentationV1 } from './no-verdict-presentation';

describe('local preview no-verdict presentation', () => {
  it('explains that an incomplete resolution has not applied the adjustment', () => {
    const { title, description } = localPreviewNoVerdictPresentationV1[
      'resolution-incomplete'
    ];

    expect(`${title} ${description}`).toContain("not applied");
    expect(description).toContain("Check again");
    expect(description).toContain("report persistent failures");
  });
});
