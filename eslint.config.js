import tseslint from 'typescript-eslint';

const headless = {
  patterns: [
    { group: ['three', 'three/*'], message: 'Simulation, data and bot code must run headless.' },
    { regex: '(^|/)(render|ui|audio|platform)(/|$)|(^|/)main(\\.ts)?$', message: 'Simulation, data and bot code must not depend on the client.' },
  ],
};

export default tseslint.config(
  { ignores: ['dist', 'worker/site.gen.js', '.wrangler', 'node_modules', '.claude'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      'prefer-const': 'error',
      eqeqeq: 'error',
    },
  },
  {
    files: ['src/sim/**', 'src/data/**', 'src/bot/**'],
    rules: {
      'no-restricted-imports': ['error', headless],
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'performance', 'self', 'globalThis', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'location'],
        ...['requestAnimationFrame', 'setTimeout', 'setInterval', 'fetch', 'crypto', 'Image', 'Audio', 'AudioContext', 'HTMLElement', 'matchMedia', 'screen'],
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'Import statically, so that the headless rule can check it.' },
        { selector: "NewExpression[callee.name='Date']", message: 'Use state.tick.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use sim.rng so runs are reproducible.' },
        { object: 'Date', property: 'now', message: 'Use state.tick.' },
      ],
    },
  },
);
