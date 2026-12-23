import stylistic from '@stylistic/eslint-plugin'
import tseslint from 'typescript-eslint'

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.weavefe/**',
      'release/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],

    languageOptions: {
      parser: tseslint.parser,
    },

    plugins: {
      '@stylistic': stylistic,
    },

    rules: {
      '@stylistic/padding-line-between-statements': [
        'error',

        // import 结束后保留空行
        { blankLine: 'always', prev: 'import', next: '*' },
        { blankLine: 'any', prev: 'import', next: 'import' },

        // 函数、类、类型声明前后保留空行
        {
          blankLine: 'always',
          prev: '*',
          next: ['function', 'class', 'interface', 'type', 'export'],
        },
        {
          blankLine: 'always',
          prev: ['function', 'class', 'interface', 'type', 'export'],
          next: '*',
        },

        // 多行变量声明与多行表达式前后保留空行
        {
          blankLine: 'always',
          prev: ['multiline-const', 'multiline-expression'],
          next: '*',
        },
        {
          blankLine: 'always',
          prev: '*',
          next: ['multiline-const', 'multiline-expression'],
        },
      ],

      // class 内部的方法之间保留空行
      '@stylistic/lines-between-class-members': [
        'error',
        'always',
        { exceptAfterSingleLine: true },
      ],
    },
  },
]