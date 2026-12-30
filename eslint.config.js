import labegStyle from "@labeg/code-style";

/** @type {import("eslint").Linter.Config[]} */
export default [
    ...labegStyle,
    {
        files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
        rules: {
            "@stylistic/indent": ["error", 4, { SwitchCase: 1 }],
            "@stylistic/quotes": ["error", "double"],
            "@stylistic/jsx-quotes": ["error", "prefer-double"],
            "@stylistic/jsx-indent-props": ["error", 4],
            "@stylistic/max-len": ["error", { code: 120, comments: 120, tabWidth: 4 }]
        }
    },
    {
        files: ["src/__tests__/*.spec.tsx"],
        rules: {
            // The test runner waits for registered suites and tests.
            "@typescript-eslint/no-floating-promises": ["error", {
                allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["describe", "it", "test"] }]
            }]
        }
    },
    {
        files: ["src/Bretrics.ts"],
        rules: {
            // These public methods configure browser monitoring, not React hooks.
            "@eslint-react/no-unnecessary-use-prefix": "off"
        }
    }
];
