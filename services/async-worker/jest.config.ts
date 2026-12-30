import { realpathSync } from 'node:fs';
import { join } from 'node:path';

import type { Config } from 'jest';

// Jest compares these paths as text. On Windows the terminal may start in `c:` while the
// coverage report uses `C:`, so a relative path would not match any file.
const SOURCE_DIR = join(realpathSync.native(__dirname), 'src');

const EIGHTY_FIVE_PERCENT = {
  branches: 85,
  functions: 85,
  lines: 85,
  statements: 85,
} as const;

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.spec.ts'],
  clearMocks: true,
  testTimeout: 30_000,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/infrastructure/main.ts',
    '!src/application/ports/**/*.ts',
    '!src/domain/entities/**/*.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: EIGHTY_FIVE_PERCENT,
    [join(SOURCE_DIR, 'domain')]: EIGHTY_FIVE_PERCENT,
    [join(SOURCE_DIR, 'application', 'use-cases')]: EIGHTY_FIVE_PERCENT,
  },
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
  },
};

export default config;
