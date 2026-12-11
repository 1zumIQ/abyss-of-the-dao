import { expect, it } from 'vitest';

import { ERROR_ONLY_SENTRY_OPTIONS, SENTRY_DATA_COLLECTION } from '@daoyuan/monitoring/sentry-collection';

// Widening any of these sends data that SDK 10 with `sendDefaultPii: false` did not.
it('collects no user, cookie, body, GenAI, MCP, database or queue data', () => {
  expect(SENTRY_DATA_COLLECTION).toEqual({
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { allow: ['user-agent', 'referer'] }, response: false },
    httpBodies: [],
    urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 0,
  });
});

it('shares the error-only options with every client', () => {
  expect(ERROR_ONLY_SENTRY_OPTIONS).toMatchObject({
    dataCollection: SENTRY_DATA_COLLECTION,
    attachStacktrace: false,
    sendClientReports: false,
    tracePropagationTargets: [],
  });
  expect(ERROR_ONLY_SENTRY_OPTIONS.beforeSendLog()).toBeNull();
  expect(ERROR_ONLY_SENTRY_OPTIONS.beforeSendMetric()).toBeNull();
});
