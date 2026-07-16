import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: '../../apps/wiki' });

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  watchman: false,
  setupFiles: ['<rootDir>/jest.setup.cjs'],
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
};

export default createJestConfig(config);
