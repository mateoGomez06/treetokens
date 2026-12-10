import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.spec.ts'],
  clearMocks: true,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/infrastructure/main.ts',
    '!src/infrastructure/http/fastify-types.ts',
    '!src/application/ports/**/*.ts',
    '!src/domain/entities/**/*.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85,
    },
    './src/domain/crypto/': {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85,
    },
    './src/domain/schemas/': {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85,
    },
    './src/application/use-cases/': {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85,
    },
  },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
      },
    ],
  },
};

export default config;
