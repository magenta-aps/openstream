// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import fs from "fs";
import { execSync } from "child_process";
import { glob } from "glob";
import {
  isNumeric,
  makeTransTagRegex,
  makePgettextTagRegex,
  makeGettextCallRegex,
  makePgettextCallRegex,
  makeDataI18nRegex,
} from "./src/assets/utils/translation-patterns.js";

const SUPPORTED_LANGS = ["da", "sv", "de", "no"];

const distDir = "dist";
const srcDir = "src";
const translationsFile = "src/assets/utils/translations.json";

/**
 * @description Runs a pgettext-style regex over content, recording each matched
 * key in usedKeys and mapping the key to its context in contextMap.
 */
function collectPgettextMatches(regex, content, usedKeys, contextMap) {
  let match;
  while ((match = regex.exec(content)) !== null) {
    const { context, key } = match.groups;
    usedKeys.add(key);
    if (!contextMap.has(key)) contextMap.set(key, new Set());
    contextMap.get(key).add(context);
  }
}

/**
 * @description Scans compiled HTML dist files and JS source files to build the set of
 * translation keys actually used in the application. HTML is preferred over source
 * templates because Handlebars has already resolved partials/props, so dynamic keys
 * like {% trans "{{text}}" %} appear in their final form (e.g. {% trans "Cancel" %}).
 * @returns {{ usedKeys: Set<string>, contextMap: Map<string, Set<string>> }}
 */
async function extractUsedKeys() {
  const usedKeys = new Set();
  const contextMap = new Map(); // key -> Set<context>

  // Scan compiled HTML — Handlebars has resolved all partial/prop chains, so
  // {% trans "{{text}}" %} becomes {% trans "Cancel" %} etc.
  const htmlFiles = await glob(`${distDir}/**/*.html`, { nodir: true });
  for (const file of htmlFiles) {
    const content = fs
      .readFileSync(file, "utf-8")
      .replace(/&#x27;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    let match;

    const transRx = makeTransTagRegex();
    while ((match = transRx.exec(content)) !== null)
      usedKeys.add(match.groups.key);

    collectPgettextMatches(
      makePgettextTagRegex(),
      content,
      usedKeys,
      contextMap,
    );

    const dataI18nRx = makeDataI18nRegex();
    while ((match = dataI18nRx.exec(content)) !== null)
      usedKeys.add(match.groups.content.trim());
  }

  // Scan JS source files for gettext() — bundled JS may be minified/mangled
  // Exclude translation-patterns.js itself: its JSDoc comments contain literal
  // gettext("key")/pgettext("context","key") examples that the regexes would match.
  const jsFiles = (
    await glob(`${srcDir}/assets/**/*.js`, { nodir: true })
  ).filter((f) => !f.endsWith("translation-patterns.js"));
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, "utf-8");
    let match;

    const gettextRx = makeGettextCallRegex();
    while ((match = gettextRx.exec(content)) !== null)
      usedKeys.add(match.groups.key);

    collectPgettextMatches(
      makePgettextCallRegex(),
      content,
      usedKeys,
      contextMap,
    );
  }

  return { usedKeys, contextMap };
}

/**
 * @description Returns true if a translation value is empty — either an empty string
 * or an object (contextual entry) where any context value is empty.
 */
function isEmptyValue(value) {
  if (typeof value === "string") return value === "";
  if (typeof value === "object" && value !== null)
    return Object.values(value).some((v) => v === "");
  return false;
}

/**
 * @description Builds an empty translation entry for a key. Returns an object keyed
 * by context names (plus "default") if the key has pgettext contexts, otherwise an
 * empty string.
 */
function emptyEntry(key, contextMap) {
  const contexts = contextMap.get(key);
  if (contexts && contexts.size > 0) {
    return Object.fromEntries([
      ["default", ""],
      ...Array.from(contexts).map((ctx) => [ctx, ""]),
    ]);
  }
  return "";
}

/**
 * @description Interactively prompts for translations of missing and untranslated keys.
 * For missing keys, prompts for all supported languages. For untranslated keys,
 * shows existing values (if any) and only prompts for languages that are empty.
 * If a key has contexts, prompts separately for each context and a default value.
 * @returns {Promise<Object>} All the translations entered by the prompted user,
 * as a map of key -> {lang: value} entries to merge into translations.
 */
async function promptTranslations(
  missing,
  untranslated,
  translations,
  contextMap,
) {
  const { createInterface } = await import("readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const results = {};

  // Combine both lists; label each so we can explain context to the user.
  const queue = [
    ...missing.map((key) => ({ key, isNew: true })),
    ...untranslated.map((key) => ({ key, isNew: false })),
  ];

  console.log(
    '\nEnter translations below without quotation marks (""), or press Enter to skip:\n',
  );

  for (let i = 0; i < queue.length; i++) {
    const { key, isNew } = queue[i];
    const contexts = contextMap.get(key);
    const hasContexts = contexts && contexts.size > 0;

    console.log(`[${i + 1}/${queue.length}]${isNew ? " (new)" : ""} "${key}"`);

    results[key] = isNew ? {} : { ...translations[key] };

    for (const lang of SUPPORTED_LANGS) {
      if (hasContexts) {
        const existing = isNew ? {} : (translations[key]?.[lang] ?? {});
        const entry = { ...existing };
        if (!entry.default)
          entry.default = await rl.question(`  [${lang}] default: `);
        for (const ctx of contexts) {
          if (!entry[ctx])
            entry[ctx] = await rl.question(`  [${lang}] (${ctx}): `);
        }
        results[key][lang] = entry;
      } else {
        const existing = isNew ? "" : (translations[key]?.[lang] ?? "");
        if (!existing) {
          results[key][lang] = await rl.question(`  [${lang}]: `);
        } else {
          results[key][lang] = existing;
        }
      }
    }
    console.log();
  }

  rl.close();
  return results;
}

async function main() {
  const fix =
    process.argv.includes("--fix") || process.env.npm_config_fix === "true";
  const fixInteractive =
    process.argv.includes("--fix-interactive") ||
    process.env.npm_config_fix_interactive === "true";
  const noBuild =
    process.argv.includes("--skip-build") ||
    process.env.npm_config_skip_build === "true";

  if (!fs.existsSync(translationsFile)) {
    console.error(`Translations file not found: ${translationsFile}`);
    process.exit(1);
  }

  if (noBuild) {
    if (!fs.existsSync(distDir)) {
      console.error(
        `Dist directory not found. Run "npm run build" first or omit --skip-build.`,
      );
      process.exit(1);
    }
  } else {
    console.log("Building project...");
    execSync("npm run build", { stdio: "inherit" });
  }

  const translations = JSON.parse(fs.readFileSync(translationsFile, "utf-8"));
  const { usedKeys, contextMap } = await extractUsedKeys();
  const definedKeys = Object.keys(translations);

  const isTemplateArtifact = (key) => key.includes("{{") || key.includes("}}");

  // Keys present in translations.json, but is not used in application
  const unused = definedKeys.filter(
    (key) => (!usedKeys.has(key) || isNumeric(key)) && !isTemplateArtifact(key),
  );

  // Keys exist in application, but is missing in translations.json
  const missing = Array.from(usedKeys)
    .filter(
      (key) =>
        !translations[key] && !isTemplateArtifact(key) && !isNumeric(key),
    )
    .sort();

  // Keys present in translations.json but lacking an entry for one or more supported languages
  const incomplete = definedKeys
    .filter((key) =>
      SUPPORTED_LANGS.some((lang) => translations[key][lang] === undefined),
    )
    .sort();

  // Keys that have a language entry but the translation value is empty
  const untranslated = definedKeys
    .filter((key) => {
      if (isTemplateArtifact(key)) return false;
      if (isNumeric(key)) return false;
      return SUPPORTED_LANGS.some((lang) => {
        const entry = translations[key][lang];
        return entry !== undefined && isEmptyValue(entry);
      });
    })
    .sort();

  let hasIssues = false;

  if (missing.length > 0) {
    hasIssues = true;
    console.log(
      `\nMissing (${missing.length} key(s) used in code but not in translations.json):\n`,
    );
    for (const key of missing) console.log(`  "${key}"`);
  }

  if (unused.length > 0) {
    hasIssues = true;
    console.log(
      `\nUnused (${unused.length} key(s) in translations.json but not used in code):\n`,
    );
    for (const key of unused.sort()) console.log(`  "${key}"`);
  }

  if (incomplete.length > 0) {
    hasIssues = true;
    console.log(
      `\nIncomplete (${incomplete.length} key(s) missing entries for some supported languages):\n`,
    );
    for (const key of incomplete) {
      const missingLangs = SUPPORTED_LANGS.filter(
        (lang) => translations[key][lang] === undefined,
      );
      console.log(`  "${key}" (missing: ${missingLangs.join(", ")})`);
    }
  }

  if (untranslated.length > 0) {
    hasIssues = true;
    console.log(
      `\nUntranslated (${untranslated.length} key(s) present but with empty translation value):\n`,
    );
    for (const key of untranslated) {
      const emptyLangs = SUPPORTED_LANGS.filter((lang) => {
        const entry = translations[key][lang];
        return entry !== undefined && isEmptyValue(entry);
      });
      console.log(`  "${key}" (${emptyLangs.join(", ")})`);
    }
  }

  if (!hasIssues && untranslated.length === 0) {
    console.log("All translations are present and accounted for.");
    return;
  }

  if (!fix && !fixInteractive) {
    console.log(
      "\nRun with --fix to add missing and remove unused translations.",
    );
    console.log(
      "Run with --fix-interactive to enter missing translations one by one.",
    );
    console.log(
      "Or run /translate in Claude Code to auto-translate using Claude.",
    );
    process.exit(1);
  }

  let addedCount = 0;

  if (
    fixInteractive &&
    (missing.length > 0 || untranslated.length > 0 || incomplete.length > 0)
  ) {
    const prompted = await promptTranslations(
      missing,
      [...untranslated, ...incomplete],
      translations,
      contextMap,
    );
    for (const [key, val] of Object.entries(prompted)) {
      translations[key] = val;
      addedCount++;
    }
  } else {
    // fix prefix is used: Add empty entries for the missing translations
    for (const key of missing) {
      translations[key] = Object.fromEntries(
        SUPPORTED_LANGS.map((lang) => [lang, emptyEntry(key, contextMap)]),
      );
      addedCount++;
    }
  }

  // Delete unused translations
  for (const key of unused) delete translations[key];

  if (!fixInteractive) {
    for (const key of incomplete) {
      for (const lang of SUPPORTED_LANGS) {
        if (translations[key][lang] === undefined) {
          translations[key][lang] = emptyEntry(key, contextMap);
        }
      }
    }
  }

  fs.writeFileSync(translationsFile, JSON.stringify(translations, null, 2));

  const parts = [];
  if (addedCount) parts.push(`added ${addedCount} missing key(s)`);
  if (unused.length) parts.push(`removed ${unused.length} unused key(s)`);
  if (incomplete.length)
    parts.push(`completed ${incomplete.length} incomplete key(s)`);
  console.log(`\nFixed: ${parts.join(", ")}.`);
}

main().catch(console.error);
