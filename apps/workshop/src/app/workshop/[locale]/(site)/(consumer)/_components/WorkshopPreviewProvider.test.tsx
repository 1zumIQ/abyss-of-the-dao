/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import type {
  WorkshopPreviewSessionBoundary,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { WorkshopPreviewProvider } from './WorkshopPreviewProvider';

type PreviewBoundaryProps = ComponentProps<typeof WorkshopPreviewSessionBoundary>;
const binding = vi.hoisted(() => ({
  authorization: undefined as PreviewBoundaryProps['artifactAuthorization'],
}));
const auth = vi.hoisted(() => ({
  facade: {
    fetchConsumer: vi.fn(async () => new Response(null, { status: 200 })),
  },
  requestConsumerAuthorization: vi.fn(async () => true),
}));

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => auth,
}));
vi.mock('@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext', () => ({
  useWorkshopConsumerRegistry: () => ({ copyPinnedBytesForPreview: vi.fn() }),
}));
vi.mock('@daoyuan/previewer/workshop/session/WorkshopPreviewSession', () => ({
  WorkshopPreviewSessionBoundary: ({ artifactAuthorization, children }: PreviewBoundaryProps) => {
    binding.authorization = artifactAuthorization;
    return children;
  },
}));

describe('WorkshopPreviewProvider', () => {
  it('binds authorization and artifact requests to the Workshop artifact policy', async () => {
    render(<WorkshopPreviewProvider>{null}</WorkshopPreviewProvider>);

    expect(binding.authorization).toBeDefined();
    const authorization = binding.authorization!;
    await expect(authorization.require()).resolves.toBe(true);
    await expect(authorization.fetchCapability('https://workshop.example/artifact', {
      method: 'GET',
    })).resolves.toHaveProperty('status', 200);
    expect(auth.requestConsumerAuthorization).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    );
    expect(auth.facade.fetchConsumer).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      'https://workshop.example/artifact',
      { method: 'GET' },
    );
  });
});
