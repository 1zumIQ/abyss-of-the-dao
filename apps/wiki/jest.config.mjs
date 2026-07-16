import nextJest from 'next/jest.js';

const createJestConfig = nextJest({
  dir: './',
});

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  watchman: false,
  moduleNameMapper: {
    '^#publishing/agent-friendly$': '<rootDir>/src/modules/catalog/publishing/config/agent-friendly.cjs',
    '^#test/global-css$': '<rootDir>/src/shared/testing/global-css.ts',
    '^.+\\.png\\?inline$': '<rootDir>/src/shared/testing/png-inline-data-url.ts',
    '^.+\\.woff\\?inline$': '<rootDir>/src/shared/testing/font-inline-bytes.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  modulePathIgnorePatterns: [
    '<rootDir>/scratch/',
    '<rootDir>/.worktrees/',
  ],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testEnvironment: 'jest-environment-jsdom',
  testMatch: [
    '<rootDir>/src/**/*.test.ts',
    '<rootDir>/src/**/*.test.tsx',
    '<rootDir>/tooling/**/*.test.ts',
  ],
};

export default createJestConfig(config);
