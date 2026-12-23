import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.netlify', 'server/db/generated', '.pglite']),
  {
    // Spec 0005 rule 4: raw SQL only through the $queryRaw tagged template, which binds every value.
    // The Unsafe variants take a string and invite SQL injection. Only this rule runs on these files.
    files: ['server/**/*.{js,mjs}', 'netlify/**/*.js', 'scripts/**/*.{js,mjs}'],
    rules: {
      'no-restricted-properties': [
        'error',
        { property: '$queryRawUnsafe', message: 'Use the $queryRaw tagged template (spec 0005 rule 4).' },
        { property: '$executeRawUnsafe', message: 'Use $executeRaw or a Prisma write (spec 0005 rule 4).' },
      ],
    },
  },
  {
    // Spec 0020: field rules live once, in netlify/lib/fields/. These two old regex copies must not come back.
    files: ['src/**/*.{js,jsx}', 'server/**/*.{js,mjs}', 'netlify/**/*.js', 'scripts/**/*.{js,mjs}'],
    ignores: ['netlify/lib/fields/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "Literal[regex.pattern='^[^\\\\s@]+@[^\\\\s@]+\\\\.[^\\\\s@]+$']", message: 'Use the email kind from netlify/lib/fields/kinds.js (spec 0020).' },
        { selector: "Literal[regex.pattern='^[6-9]\\\\d{9}$']", message: 'Use the indianMobile kind from netlify/lib/fields/kinds.js (spec 0020).' },
      ],
    },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // Backup vault Worker (spec 0005, slice 4): runs on Cloudflare Workers, tested under Node.
    files: ['ops/r2-vault/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: { ...globals.serviceworker, ...globals.node, FixedLengthStream: 'readonly' },
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
  {
    files: ['netlify/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: globals.node,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
])
