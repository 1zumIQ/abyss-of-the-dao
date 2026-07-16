import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: '../../apps/wiki' });

/** @type {import('jest').Config} */
const config = {
  clearMocks: true,
  watchman: false,
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
};

export default createJestConfig(config);
