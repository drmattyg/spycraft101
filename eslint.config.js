import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Sim code must be deterministic: seeded RNG only, no wall clock.
    files: ['packages/shared/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded Rng from util/rng.ts.' },
        { object: 'Date', property: 'now', message: 'Sim code must not read the wall clock.' },
        {
          object: 'performance',
          property: 'now',
          message: 'Sim code must not read the wall clock.',
        },
      ],
    },
  },
  prettier,
);
