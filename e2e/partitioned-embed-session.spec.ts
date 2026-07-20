import { createServer, type Server, type ServerResponse } from 'node:http';
import { expect, test } from '@playwright/test';

const COOKIE_NAME = '__Host-daoyuan-embed-session';
const COOKIE_VALUE = 'partitioned_browser_session_1234';
const COOKIE_PAIR = `${COOKIE_NAME}=${COOKIE_VALUE}`;
const SET_COOKIE = `${COOKIE_PAIR}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;

test('persists the partitioned embed session across a top-level reload', async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName !== 'chromium', 'Playwright WebKit disables storage partitioning.');

  const embedNavigationCookies: string[] = [];
  const fallbackRequests: Array<{ cookie: string; method: string }> = [];
  let embedUrl = '';

  const server = createServer((request, response) => {
    const requestUrl = new URL(
      request.url ?? '/',
      `http://${request.headers.host ?? '127.0.0.1'}`,
    );
    if (requestUrl.hostname === 'localhost') {
      respondWithHtml(response, `
        <!doctype html>
        <title>Third-party embed host</title>
        <iframe id="embed" title="DaoYuan embed" src="${embedUrl}"></iframe>
      `);
      return;
    }
    if (requestUrl.pathname === '/embed') {
      embedNavigationCookies.push(request.headers.cookie ?? '');
      respondWithHtml(response, `
        <!doctype html>
        <body>
          <script>
            fetch('/api/auth/embed/fallback', {
              method: 'PUT',
              credentials: 'include',
            }).then((response) => {
              document.body.dataset.synchronized = String(response.status === 204);
            });
          </script>
        </body>
      `);
      return;
    }
    if (requestUrl.pathname === '/api/auth/embed/fallback') {
      fallbackRequests.push({
        cookie: request.headers.cookie ?? '',
        method: request.method ?? '',
      });
      response.writeHead(204, {
        'Cache-Control': 'private, no-store',
        'Set-Cookie': SET_COOKIE,
      });
      response.end();
      return;
    }
    response.writeHead(404).end();
  });

  const port = await listen(server);
  embedUrl = `http://127.0.0.1:${port}/embed`;
  const hostUrl = `http://localhost:${port}/host`;

  try {
    await page.goto(hostUrl);
    await expect(page.frameLocator('#embed').locator('body')).toHaveAttribute(
      'data-synchronized',
      'true',
    );
    expect(embedNavigationCookies).toEqual(['']);
    expect(fallbackRequests).toEqual([{ cookie: '', method: 'PUT' }]);

    await page.reload();
    await expect(page.frameLocator('#embed').locator('body')).toHaveAttribute(
      'data-synchronized',
      'true',
    );
    expect(embedNavigationCookies).toEqual(['', COOKIE_PAIR]);
    expect(fallbackRequests).toEqual([
      { cookie: '', method: 'PUT' },
      { cookie: COOKIE_PAIR, method: 'PUT' },
    ]);

    const cookie = (await context.cookies(`https://127.0.0.1:${port}`))
      .find(({ name }) => name === COOKIE_NAME);
    expect(cookie).toMatchObject({
      httpOnly: true,
      partitionKey: 'http://localhost',
      sameSite: 'None',
      secure: true,
      value: COOKIE_VALUE,
    });
  } finally {
    await close(server);
  }
});

function respondWithHtml(response: ServerResponse, body: string) {
  response.writeHead(200, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/html; charset=utf-8',
  });
  response.end(body);
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    const handleError = (error: Error) => reject(error);
    server.once('error', handleError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', handleError);
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Expected a TCP test server address.'));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
