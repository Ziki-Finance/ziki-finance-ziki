import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // next/core-web-vitals only switches on a handful of jsx-a11y checks
  // (alt-text, aria-* validity, role requirements). The full recommended set
  // adds the interaction and labelling rules the components actually need
  // (label-has-associated-control, click-events-have-key-events, ...).
  // Rules only: eslint-config-next already registers the "jsx-a11y" plugin and
  // flat config refuses to register the same name twice.
  {
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // Labels that group their text in a stacking <span> (the theme radios)
      // put the text at depth 3, which the default depth of 2 reads as "no
      // accessible text".
      "jsx-a11y/label-has-associated-control": ["error", { depth: 3 }],
    },
  },
  // #ai (docs/ai.md): lib/ai.ts is the one way Ziki calls an AI model. Every call there is dated, charged to an
  // organisation, made once and written to the AI usage log, so nothing else may reach a provider.
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    ignores: ["lib/ai.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@anthropic-ai/*", "openai", "openai/*", "@google/genai", "@google/generative-ai", "@openrouter/*"], message: "Call AI only through lib/ai.ts (docs/ai.md)." }],
      }],
      "no-restricted-syntax": ["error",
        { selector: "Literal[value=/api\\.anthropic\\.com|openrouter\\.ai\\/api|api\\.openai\\.com|generativelanguage\\.googleapis/]", message: "Call AI only through lib/ai.ts (docs/ai.md)." },
        { selector: "TemplateElement[value.raw=/api\\.anthropic\\.com|openrouter\\.ai\\/api|api\\.openai\\.com|generativelanguage\\.googleapis/]", message: "Call AI only through lib/ai.ts (docs/ai.md)." },
        { selector: "MemberExpression[object.object.name='process'][object.property.name='env'][property.name=/^(ZIKI_CLAUDE_API_KEY|OPENROUTER_API_KEY|OPENROUTER_KEY|OPEN_ROUTER_KEY|OPEN_ROUTER_API_KEY|ANTHROPIC_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY)$/]", message: "AI keys are read only in lib/ai.ts (docs/ai.md)." },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    ".worktrees/**",
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
