import nextJest from 'next/jest.js';

const createJestConfig = nextJest({
  dir: './',
});

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  moduleNameMapper: {
    '^#test/helpers$': '<rootDir>/src/test/jest-helpers.ts',
    '^.+\\.png\\?inline$': '<rootDir>/src/test/png-inline-data-url.ts',
    '^.+\\.woff\\?inline$': '<rootDir>/src/test/font-inline-bytes.ts',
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
  ],
};

export default createJestConfig(config);
