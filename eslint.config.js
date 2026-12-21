import stylistic from "@stylistic/eslint-plugin";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/build/**",
      "**/.npm-cache/**",
      "**/package-lock.json",
    ],
  },
  stylistic.configs.customize({
    indent: 2,
    quotes: "double",
    semi: true,
    jsx: true,
  }),
  {
    files: ["**/*.{js,jsx,mjs,cjs}"],
    languageOptions: {
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    rules: {
      "no-unused-vars": ["error", {
        args: "after-used",
        caughtErrors: "none",
      }],
      "no-duplicate-imports": "error",
      "no-useless-catch": "error",
      "no-unreachable": "error",
      "curly": "error",

      "@stylistic/max-statements-per-line": ["error", { max: 1 }],
      "@stylistic/max-len": ["warn", {
        code: 120,
        ignoreUrls: true,
      }],
    },
  },
];
