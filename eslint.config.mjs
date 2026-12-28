import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  { ignores: ["public/pdf-worker.js", "public/pptx-worker.js", "public/pptx-writer.js"] },
  ...nextVitals,
  ...nextTs,
  {
    files: ["tests/cvflow-r0/**/*.cjs"],
    languageOptions: { sourceType: "commonjs" },
    rules: {
      // The standalone R0 runners use Node's CommonJS loader.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);
