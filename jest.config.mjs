import nextJest from 'next/jest.js';

const createJestConfig = nextJest({
  dir: './',
});

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  moduleNameMapper: {
    '^#publishing/agent-friendly$': '<rootDir>/src/modules/catalog/publishing/config/agent-friendly.cjs',
    '^#test/environment$': '<rootDir>/src/shared/testing/test-environment.ts',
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
    '<rootDir>/scripts/**/*.test.ts',
    '<rootDir>/tests/**/*.test.ts',
    '<rootDir>/tests/**/*.test.tsx',
  ],
};

export default createJestConfig(config);
