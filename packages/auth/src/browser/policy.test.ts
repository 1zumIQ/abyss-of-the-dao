import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { acceptsDpopConsumer, selectAuthNavigation } from './policy';

const TOP_LEVEL_SURFACES = ['wiki-top-level', 'workshop-top-level'] as const;
const EMBEDDED_SURFACES = ['wiki-iframe', 'workshop-tavern-iframe'] as const;
const CONSUMERS = [WIKI_APPLAUSE_CONSUMER_POLICY_ID, WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID] as const;
const BOOLEANS = [true, false];

describe('sign-in navigation', () => {
  it.each(TOP_LEVEL_SURFACES)('replaces %s unless its document must stay', (surface) => {
    for (const externalBrowser of BOOLEANS) {
      expect(selectAuthNavigation({ surface, externalBrowser, preserveDocument: false })).toBe('redirect');
      expect(selectAuthNavigation({ surface, externalBrowser, preserveDocument: true })).toBe('new-tab');
    }
  });

  it.each(EMBEDDED_SURFACES)('never replaces %s and opens the system browser only when the host offers one', (surface) => {
    for (const preserveDocument of BOOLEANS) {
      expect(selectAuthNavigation({ surface, externalBrowser: true, preserveDocument })).toBe('external-browser');
      expect(selectAuthNavigation({ surface, externalBrowser: false, preserveDocument })).toBe('new-tab');
    }
  });
});

describe('DPoP consumers', () => {
  it('accepts exactly the registered surface and consumer pairs', () => {
    const accepted = [...TOP_LEVEL_SURFACES, ...EMBEDDED_SURFACES].flatMap((surface) => CONSUMERS
      .filter((consumer) => acceptsDpopConsumer(surface, consumer))
      .map((consumer) => `${surface} ${consumer}`));
    expect(accepted).toEqual([
      'wiki-iframe wiki.applause.v1',
      'wiki-iframe workshop.artifact-download.v1',
      'workshop-tavern-iframe workshop.artifact-download.v1',
    ]);
  });
});
