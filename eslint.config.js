import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['dist', 'public', 'src/data'] },
  js.configs.recommended,
  { files: ['src/**/*.js'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser } },
  { files: ['tools/**/*.mjs', '*.js'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser } } },
]
