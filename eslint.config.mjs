import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist/**', 'build/**', 'playwright-report/**', 'test-results/**'] },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['**/*.{ts,tsx}'] })),
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['client/**/*.{ts,tsx}', 'shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', '**/server/**', '**/database/**', '**/scripts/**', '**/api/**'],
              message: 'Browser and shared code cannot depend on server-only modules.',
            },
          ],
        },
      ],
    },
  },
];
