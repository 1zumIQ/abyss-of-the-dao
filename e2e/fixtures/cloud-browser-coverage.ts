import { test, webkit } from '@playwright/test';

let dependencyProbe: Promise<boolean> | undefined;

async function missingWebkitLibrary(suite: string): Promise<boolean> {
  dependencyProbe ??= (async () => {
    try {
      const browser = await webkit.launch({ headless: true });
      await browser.close();
      return false;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const libraries = [...message.matchAll(/║\s+([\w.+-]+\.so(?:\.\d+)*)\s+║/gu)]
        .map((match) => match[1]);
      if (!message.includes('Host system is missing dependencies')
        || libraries.length !== 1 || libraries[0] !== 'libGLESv2.so.2') throw error;
      console.log(`[cloud browser coverage] ${suite}: WebKit skipped because libGLESv2.so.2 is unavailable.`);
      return true;
    }
  })();
  return dependencyProbe;
}

/** Explicit exception for the selected cloud image's confirmed WebKit dependency gap. */
export function skipUnavailableCloudWebkit(suite: string): void {
  if (process.env.DAOYUAN_CLOUD_SKIP_WEBKIT !== 'true') return;
  const reason = `Cloud ${suite}: libGLESv2.so.2 is unavailable; WebKit coverage is deferred.`;
  test.beforeAll('Check cloud WebKit dependency', async ({ browserName }) => {
    if (browserName === 'webkit' && await missingWebkitLibrary(suite)) test.skip(true, reason);
  });
}
