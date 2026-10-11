import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '.claude/worktrees/',
      'node_modules/',
      'out/',
      'diagram-out/',
      'work/',
      'plugin/runtime/',
      'coverage/',
      'dist/',
      'scripts/**/*.cjs',
      'test/helpers/*.cjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: Object.fromEntries(
        ['process', 'console', 'Buffer', 'URL', 'setTimeout', 'clearTimeout'].map((g) => [
          g,
          'readonly',
        ]),
      ),
    },
  },
);
