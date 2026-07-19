import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import { DlcCreatorAudit } from './DlcCreatorAudit';

describe('AuthoringDashboard creator audit display', () => {
  it('renders the opaque DLC creator profile without identity-provider fields', () => {
    const profileId = '019b1022-8a8e-7a86-96e8-3d458ac39002';
    const markup = renderToStaticMarkup(<dl><DlcCreatorAudit profileId={profileId} /></dl>);

    expect(markup).toContain('创建者审计');
    expect(markup).toContain(profileId);
    expect(markup).not.toContain('discordSubjectKey');
    expect(markup).not.toContain('lastKnownDisplayName');
  });
});
