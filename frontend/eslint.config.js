import js from "@eslint/js";
import unusedImports from "eslint-plugin-unused-imports";
import globals from "globals";

const gettextLiteralsOnly = {
  rules: {
    "gettext-literal-only": {
      create(context) {
        function checkArgs(node, args) {
          args.forEach((arg) => {
            if (arg.type === "TemplateLiteral") {
              context.report({
                node: arg,
                message:
                  "gettext/pgettext arguments must be string literals, not template literals.",
              });
            } else if (arg.type !== "Literal" || typeof arg.value !== "string") {
              context.report({
                node: arg,
                message:
                  "gettext/pgettext arguments must be plain string literals.",
              });
            }
          });
        }
        return {
          CallExpression(node) {
            const name =
              node.callee.type === "Identifier" ? node.callee.name : null;
            if (name === "gettext") checkArgs(node, node.arguments.slice(0, 1));
            if (name === "pgettext") checkArgs(node, node.arguments.slice(0, 2));
          },
        };
      },
    },
  },
};

export default [
  js.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    plugins: {
      "unused-imports": unusedImports,
    },
    rules: {
      "no-unused-vars": "off",
      "unused-imports/no-unused-imports": "error",
      "unused-imports/no-unused-vars": [
        "error",
        {
          vars: "all",
          varsIgnorePattern: "^_",
          args: "after-used",
          argsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // The Express render path runs in Node, not a browser: it reads process.env
    // and Buffer, neither of which the browser globals above cover.
    files: ["server/**/*.js", "*.js", "*.cjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["src/**/*.js"],
    ignores: ["src/assets/utils/locales.js"],
    plugins: {
      "gettext-literals": gettextLiteralsOnly,
    },
    rules: {
      "gettext-literals/gettext-literal-only": "error",
    },
  },
  {
    ignores: ["node_modules/**", "dist/**"],
  },
];
