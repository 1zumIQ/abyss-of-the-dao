import { startEntryLayoutFixture } from './server';

const fixture = await startEntryLayoutFixture();
process.stdout.write(`Entry layout fixture: ${fixture.origin}/workshop/drafts/layout/entries\n`);

const shutdown = () => {
  void fixture.close().then(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
