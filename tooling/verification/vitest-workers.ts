import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';

// Prints the root test gate's Vitest worker cap for package scripts, which
// export it before Turbo starts the suites. Node runs this file directly.
process.stdout.write(gateVitestMaxWorkers());
