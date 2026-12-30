import { realpathSync } from 'node:fs';
import { join } from 'node:path';

import type { Config } from 'jest';

// Jest compares these paths as text. On Windows the terminal may start in `c:` while the
// coverage report uses `C:`, so a relative path would not match any file.
const SERVER_DIR = join(realpathSync.native(__dirname), 'src', 'server');

const EIGHTY_FIVE_PERCENT = {
  branches: 85,
  functions: 85,
  lines: 85,
  statements: 85,
} as const;

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests/unit', '<rootDir>/tests/integration'],
  testMatch: ['**/*.spec.ts'],
  clearMocks: true,
  testTimeout: 30_000,
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // Outside Next.js this package always throws: it only works as a build-time check.
    '^server-only$': '<rootDir>/node_modules/server-only/empty.js',
  },
  // Pages, components and the startup need a browser or a running server: Playwright covers them.
  collectCoverageFrom: [
    'src/lib/**/*.ts',
    'src/server/**/*.ts',
    '!src/server/startup.ts',
    '!src/server/application/ports/**/*.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: EIGHTY_FIVE_PERCENT,
    [join(SERVER_DIR, 'domain')]: EIGHTY_FIVE_PERCENT,
    [join(SERVER_DIR, 'application', 'use-cases')]: EIGHTY_FIVE_PERCENT,
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.jest.json' }],
  },
};

export default config;
