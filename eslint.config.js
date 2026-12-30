import labegStyle from "@labeg/code-style";

/** @type {import("eslint").Linter.Config} */
export default [
    ...labegStyle,
    {
        files: ["src/Bretrics.ts"],
        rules: {
            // These public methods configure browser monitoring, not React hooks.
            "@eslint-react/no-unnecessary-use-prefix": "off"
        }
    }
];
