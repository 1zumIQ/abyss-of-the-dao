import { beforeAll, beforeEach } from 'vitest';

import { installCapturingWorkshopReporter, resetCapturedWorkshopFailures } from './reporter';

// Every Workshop entry installs its reporter, so code under test reports to
// one too. A test that installs its own reporter replaces this one for the
// rest of its file, as before.
beforeAll(installCapturingWorkshopReporter);
beforeEach(resetCapturedWorkshopFailures);
