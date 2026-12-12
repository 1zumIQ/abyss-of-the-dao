import { expect, test } from '@playwright/test';

test('the embed Cookie capability probe completes one ephemeral round trip', async ({
  context,
  page,
}) => {
  // Gallery hydration also writes preferences. Isolate the real same-origin
  // probe requests so this assertion can attribute every storage write.
  const documentPath = '/__e2e__/embed-cookie-probe';
  await page.route(documentPath, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Cookie probe</title>',
  }));
  await page.goto(documentPath);

  const result = await page.evaluate(async () => {
    const storageWrites: string[] = [];
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key, value) {
      storageWrites.push(key);
      originalSetItem.call(this, key, value);
    };
    const post = async (data: unknown) => {
      const response = await fetch('/api/auth/embed/cookie-probe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schemaVersion: 1, data }),
      });
      const body: unknown = await response.json();
      return {
        body,
        cacheControl: response.headers.get('cache-control'),
        status: response.status,
      };
    };

    const issued = await post({ operation: 'issue' });
    const challenge = (
      issued.body
      && typeof issued.body === 'object'
      && 'data' in issued.body
      && issued.body.data
      && typeof issued.body.data === 'object'
      && 'challenge' in issued.body.data
      && typeof issued.body.data.challenge === 'string'
    )
      ? issued.body.data.challenge
      : null;
    if (!challenge) {
      Storage.prototype.setItem = originalSetItem;
      return { confirmed: null, issued, storageWrites };
    }

    try {
      return {
        confirmed: await post({ operation: 'confirm', challenge }),
        issued,
        storageWrites,
      };
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  expect(result.issued).toMatchObject({
    status: 200,
    cacheControl: 'private, no-store',
    body: {
      schemaVersion: 1,
      data: {
        operation: 'issued',
        challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
      },
    },
  });
  expect(result.confirmed).toMatchObject({
    status: 200,
    cacheControl: 'private, no-store',
    body: {
      schemaVersion: 1,
      data: {
        operation: 'confirmed',
        cookieRoundTrip: 'available',
      },
    },
  });

  expect(await context.cookies()).not.toEqual(expect.arrayContaining([
    expect.objectContaining({ name: expect.stringContaining('embed-cookie-probe') }),
  ]));
  expect(result.storageWrites).toEqual([]);
});
