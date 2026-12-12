// ESLint 10 looks up the config from each linted file's directory and resolves
// its globs, written from the repository root, from the config's own
// directory. The policy therefore lives in a file ESLint never discovers on
// its own, so files under tooling/verification also take this root config.
export { default } from './tooling/verification/eslint-config.mjs';
