// @vitest-environment node

import { testRegistryFailurePresenter } from '../../../testing/registry-presentation';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  WorkshopPreviewSessionBoundary,
  type WorkshopPreviewSessionFactory,
} from './WorkshopPreviewSession';

describe('WorkshopPreviewSessionBoundary server rendering', () => {
  it('does not read browser globals before hydration', () => {
    const createSession: WorkshopPreviewSessionFactory = () => {
      throw new Error('Server rendering must not activate a preview session');
    };

    expect(renderToString(
      <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={testRegistryFailurePresenter} createSession={createSession}>
        <p>Configuration preview</p>
      </WorkshopPreviewSessionBoundary>,
    )).toContain("Configuration preview");
  });
});
