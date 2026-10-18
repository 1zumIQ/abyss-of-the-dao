// @vitest-environment node

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  WorkshopPreviewSessionBoundary,
  type WorkshopPreviewSessionFactory,
} from './WorkshopPreviewProvider';

describe('WorkshopPreviewSessionBoundary server rendering', () => {
  it('does not read browser globals before hydration', () => {
    const createSession: WorkshopPreviewSessionFactory = () => {
      throw new Error('Server rendering must not activate a preview session');
    };

    expect(renderToString(
      <WorkshopPreviewSessionBoundary createSession={createSession}>
        <p>配置预览</p>
      </WorkshopPreviewSessionBoundary>,
    )).toContain('配置预览');
  });
});
