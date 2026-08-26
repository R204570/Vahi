import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import vahi from 'eslint-plugin-vahi';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/node_modules/**',
      '**/generated/**',
      'Prototype/**',
      '**/*.config.{js,mjs,cjs}',
      'tools/eslint-plugin-vahi/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // ---------------------------------------------------------------------------
  // Tooling that runs under Node rather than in the app.
  //
  // Build scripts and tool configs legitimately use `console` and the Node
  // globals. Given the Node environment rather than added to `ignores`, so a
  // genuine typo in a setup script is still caught — these are the files that
  // create the test database, and a silent failure there produces test results
  // that mean nothing.
  // ---------------------------------------------------------------------------
  {
    files: ['**/scripts/**/*.{js,mjs,cjs}', '.dependency-cruiser.cjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        module: 'writable',
        require: 'readonly',
        __dirname: 'readonly',
        URL: 'readonly',
        Buffer: 'readonly',
      },
    },
  },

  // ---------------------------------------------------------------------------
  // Baseline for all TypeScript.
  // ---------------------------------------------------------------------------
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { vahi },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: 'SEC/money: parseFloat on money loses precision.' },
      ],
      // SEC-5.2 — no string-concatenated SQL, anywhere.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'TaggedTemplateExpression[tag.property.name="unsafe"], CallExpression[callee.property.name="$queryRawUnsafe"], CallExpression[callee.property.name="$executeRawUnsafe"]',
          message:
            'SEC-5.2 violation: unparameterised SQL. Use $queryRaw / $executeRaw tagged templates.',
        },
      ],
      'vahi/no-role-checks': 'error',
      'vahi/no-float-money': 'error',
    },
  },

  // ---------------------------------------------------------------------------
  // Backend modules: boundaries and domain purity (TR-3.1).
  // ---------------------------------------------------------------------------
  {
    files: ['apps/api/src/**/*.ts'],
    plugins: { vahi },
    rules: {
      'vahi/module-boundaries': 'error',
      'vahi/pure-domain': 'error',
      /**
       * Off here, deliberately. NestJS resolves constructor dependencies from
       * the metadata `emitDecoratorMetadata` writes, which requires the class
       * to be a *value* import. A constructor parameter is syntactically a type
       * position, so this rule reports it and its autofix silently breaks
       * dependency injection at runtime. The rule stays on everywhere else.
       */
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },

  // ---------------------------------------------------------------------------
  // Frontend: the skin axis holds only if raw design values are impossible.
  // ---------------------------------------------------------------------------
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { vahi },
    rules: {
      'vahi/no-raw-design-values': 'error',
    },
  },

  // Tests may reach further than production code.
  {
    files: ['**/*.spec.ts', '**/*.test.ts', '**/test/**/*.ts'],
    rules: {
      'vahi/module-boundaries': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
