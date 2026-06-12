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
  },
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testEnvironment: 'jest-environment-jsdom',
  testMatch: [
    '<rootDir>/src/**/*.test.ts',
    '<rootDir>/src/**/*.test.tsx',
    '<rootDir>/scripts/**/*.test.ts',
    '<rootDir>/shared/**/*.test.ts',
  ],
};

export default createJestConfig(config);
