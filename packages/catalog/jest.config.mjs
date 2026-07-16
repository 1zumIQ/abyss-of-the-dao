import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: '../../apps/wiki' });

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  watchman: false,
  setupFilesAfterEnv: ['@daoyuan/config/testing/jest-setup'],
  testEnvironment: 'jest-environment-jsdom',
  testMatch: [
    '<rootDir>/src/**/*.test.ts',
    '<rootDir>/src/**/*.test.tsx',
  ],
};

export default createJestConfig(config);
