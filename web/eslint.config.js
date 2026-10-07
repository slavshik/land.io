import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettierConfig from "eslint-config-prettier";
import unusedImports from "eslint-plugin-unused-imports";

export default tseslint.config(
    js.configs.recommended,
    ...tseslint.configs.recommended,
    prettierConfig,
    {
        files: ["src/**/*.{ts,tsx}", "tests/**/*.ts", "unit/**/*.ts", "stories/**/*.{ts,tsx}", ".storybook/**/*.{ts,tsx}", "vitest.config.ts"],
        plugins: {"unused-imports": unusedImports},
        rules: {
            "unused-imports/no-unused-imports": "error",
            "@typescript-eslint/no-unused-vars": ["warn", {argsIgnorePattern: "^_"}],
            "@typescript-eslint/no-explicit-any": "warn"
        }
    },
    // Layers, top to bottom: app → features → core → shared. A layer imports
    // only the layers below it, and one feature reaches another only through
    // that slice's index.ts. See docs/adr/0072.
    layer(["src/shared/**"], "(^|/)(core|features|app)(/|$)", "shared/ holds no game knowledge: it may not import core/, features/ or app/."),
    // Relative paths only: package subpaths like `firebase/app` are not layers.
    layer(["src/core/**"], "^\\..*/(features|app)(/|$)", "core/ may not import features/ or app/."),
    layer(
        ["src/features/**"],
        "(^|/)app(/|$)|^\\.\\./[^./][^/]*/|features/[^/]+/",
        "A feature never imports app/, and uses another feature only through its index.ts."
    ),
    layer(["src/app/**"], "features/[^/]+/", "app/ uses a feature only through its index.ts."),
    {
        ignores: ["dist/", "node_modules/"]
    }
);

/** Forbid imports whose path matches `regex` in `files`. */
function layer(files, regex, message) {
    return {
        files,
        rules: {"no-restricted-imports": ["error", {patterns: [{regex, message}]}]}
    };
}
