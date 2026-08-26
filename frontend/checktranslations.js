import fs from "fs";
import { glob } from "glob";
import {
  isNumeric,
  makeGettextCallRegex,
  makePgettextCallRegex,
} from "./src/assets/utils/translation-patterns.js";
import { renderPage, listPages, SUPPORTED_LANGS } from "./server/render.js";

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
 * @description Renders every page and scans JS source files to build the set of
 * translation keys actually used in the application. Rendering (rather than
 * scanning template source) is what resolves the partial/prop chains, so a
 * shared component's {{t text}} contributes the labels its callers pass.
 * @returns {{ usedKeys: Set<string>, contextMap: Map<string, Set<string>> }}
 */
async function extractUsedKeys() {
  const usedKeys = new Set();
  const contextMap = new Map(); // key -> Set<context>

  const record = (key, context) => {
    if (typeof key !== "string" || key === "") return;
    usedKeys.add(key);
    if (context === undefined) return;
    if (!contextMap.has(key)) contextMap.set(key, new Set());
    contextMap.get(key).add(context);
  };

  // Render through the same engine the server uses, recording what {{t}}/{{pt}}
  // are asked for. dev:true keeps this off dist/.vite/manifest.json, so no
  // build is needed; the default language returns the source strings.
  //
  // Every page is rendered once with each flag that gates translated markup on
  // and once with all of them off, and the two runs are unioned. Forcing them on
  // alone is not enough: a gate with an {{else}} branch — the tags page opens
  // with a different line in suborg scope — would hide the other branch's string,
  // which would then read as unused and be dropped from the catalogue. Two runs
  // cover both sides of every boolean gate without enumerating combinations.
  //
  // A new gate belongs in GATES, or the strings behind it go the same way.
  const GATES = ["showUserSettings", "isGlobalBranch"];

  // Not boolean gates but value ones: subOrgName is the suborganisation's name,
  // which the pages that title themselves after it also gate their intro line on,
  // so the "on" pass needs something non-empty for those branches to be taken. It
  // is interpolated, never translated, so the placeholder is not a catalogue key.
  const VALUE_GATES = { subOrgName: "Suborg" };

  const RENDER_PASSES = [
    { ...Object.fromEntries(GATES.map((gate) => [gate, true])), ...VALUE_GATES },
    Object.fromEntries(GATES.map((gate) => [gate, false])),
  ];

  for (const page of await listPages()) {
    for (const gates of RENDER_PASSES) {
      await renderPage(page, {
        dev: true,
        hidePages: [],
        ...gates,
        onTranslate: record,
      });
    }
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
  if (!fs.existsSync(translationsFile)) {
    console.error(`Translations file not found: ${translationsFile}`);
    process.exit(1);
  }

  const translations = JSON.parse(fs.readFileSync(translationsFile, "utf-8"));
  const { usedKeys, contextMap } = await extractUsedKeys();
  const definedKeys = Object.keys(translations);

  // Keys present in translations.json, but is not used in application
  const unused = definedKeys.filter(
    (key) => !usedKeys.has(key) || isNumeric(key),
  );

  // Keys exist in application, but is missing in translations.json
  const missing = Array.from(usedKeys)
    .filter((key) => !translations[key] && !isNumeric(key))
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
