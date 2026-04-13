// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import fs from 'fs';
import { execSync } from 'child_process';
import { glob } from 'glob';

const SUPPORTED_LANGS = ['da'];

const distDir = 'dist';
const srcDir = 'src';
const translationsFile = 'src/assets/utils/translations.json';

// Django-style template tags (appear in compiled HTML after Handlebars resolution)
const transRegex = /{%\s*trans\s+["']([^"']+)["']\s*%}/g;
const pgettextTransRegex = /{%\s*pgettext\s+["']([^"']+)["']\s+["']([^"']+)["']\s*%}/g;

// data-i18n elements — key is the text content between the tags
const dataI18nRegex = /<[^>]+\bdata-i18n\b[^>]*>([^<]+)<\/[^>]+>/g;

// JS gettext calls (scanned from source to avoid minification issues)
const gettextRegex = /gettext\s*\(\s*["']([^"']+)["']\s*\)/g;
const pgettextRegex = /pgettext\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)/g;

async function extractUsedKeys() {
  const usedKeys = new Set();
  const contextMap = new Map(); // key -> Set<context>

  // Scan compiled HTML — Handlebars has resolved all partial/prop chains, so
  // {% trans "{{text}}" %} becomes {% trans "Cancel" %} etc.
  const htmlFiles = await glob(`${distDir}/**/*.html`, { nodir: true });
  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, 'utf-8')
      .replace(/&#x27;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
    let match;

    while ((match = transRegex.exec(content)) !== null) usedKeys.add(match[1]);
    transRegex.lastIndex = 0;

    while ((match = pgettextTransRegex.exec(content)) !== null) {
      const [, context, key] = match;
      usedKeys.add(key);
      if (!contextMap.has(key)) contextMap.set(key, new Set());
      contextMap.get(key).add(context);
    }
    pgettextTransRegex.lastIndex = 0;

    while ((match = dataI18nRegex.exec(content)) !== null) usedKeys.add(match[1].trim());
    dataI18nRegex.lastIndex = 0;
  }

  // Scan JS source files for gettext() — bundled JS may be minified/mangled
  const jsFiles = await glob(`${srcDir}/assets/**/*.js`, { nodir: true });
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    let match;

    while ((match = gettextRegex.exec(content)) !== null) usedKeys.add(match[1]);
    gettextRegex.lastIndex = 0;

    while ((match = pgettextRegex.exec(content)) !== null) {
      const [, context, key] = match;
      usedKeys.add(key);
      if (!contextMap.has(key)) contextMap.set(key, new Set());
      contextMap.get(key).add(context);
    }
    pgettextRegex.lastIndex = 0;
  }

  return { usedKeys, contextMap };
}

function isEmptyValue(value) {
  if (typeof value === 'string') return value === '';
  if (typeof value === 'object' && value !== null) return Object.values(value).some(v => v === '');
  return false;
}

function emptyEntry(key, contextMap) {
  const contexts = contextMap.get(key);
  if (contexts && contexts.size > 0) {
    return Object.fromEntries([['default', ''], ...Array.from(contexts).map(ctx => [ctx, ''])]);
  }
  return '';
}

async function main() {
  const fix = process.argv.includes('--fix') || process.env.npm_config_fix === 'true';
  const noBuild = process.argv.includes('--skip-build') || process.env.npm_config_skip_build === 'true';

  if (!fs.existsSync(translationsFile)) {
    console.error(`Translations file not found: ${translationsFile}`);
    process.exit(1);
  }

  if (noBuild) {
    if (!fs.existsSync(distDir)) {
      console.error(`Dist directory not found. Run "npm run build" first or omit --skip-build.`);
      process.exit(1);
    }
  } else {
    console.log('Building project...');
    execSync('npm run build', { stdio: 'inherit' });
  }

  const translations = JSON.parse(fs.readFileSync(translationsFile, 'utf-8'));
  const { usedKeys, contextMap } = await extractUsedKeys();
  const definedKeys = Object.keys(translations);

  const isTemplateArtifact = key => key.includes('{{') || key.includes('}}');

  const isNumeric = key => key.trim() !== '' && !Number.isNaN(Number(key.trim()));

  const unused = definedKeys.filter(key => (!usedKeys.has(key) || isNumeric(key)) && !isTemplateArtifact(key));

  const missing = Array.from(usedKeys)
    .filter(key => !translations[key] && !isTemplateArtifact(key) && !isNumeric(key))
    .sort();

  // Keys present in translations.json but lacking an entry for one or more supported languages
  const incomplete = definedKeys
    .filter(key => SUPPORTED_LANGS.some(lang => translations[key][lang] === undefined))
    .sort();

  // Keys that have a language entry but the translation value is empty
  const untranslated = definedKeys
    .filter(key => {
      if (isTemplateArtifact(key)) return false;
      if (key.trim() !== '' && !Number.isNaN(Number(key.trim()))) return false;
      return SUPPORTED_LANGS.some(lang => {
        const entry = translations[key][lang];
        return entry !== undefined && isEmptyValue(entry);
      });
    })
    .sort();

  let hasIssues = false;

  if (missing.length > 0) {
    hasIssues = true;
    console.log(`\nMissing (${missing.length} key(s) used in code but not in translations.json):\n`);
    for (const key of missing) console.log(`  "${key}"`);
  }

  if (unused.length > 0) {
    hasIssues = true;
    console.log(`\nUnused (${unused.length} key(s) in translations.json but not used in code):\n`);
    for (const key of unused.sort()) console.log(`  "${key}"`);
  }

  if (incomplete.length > 0) {
    hasIssues = true;
    console.log(`\nIncomplete (${incomplete.length} key(s) missing entries for some supported languages):\n`);
    for (const key of incomplete) {
      const missingLangs = SUPPORTED_LANGS.filter(lang => translations[key][lang] === undefined);
      console.log(`  "${key}" (missing: ${missingLangs.join(', ')})`);
    }
  }

  if (untranslated.length > 0) {
    console.log(`\nUntranslated (${untranslated.length} key(s) present but with empty translation value):\n`);
    for (const key of untranslated) {
      const emptyLangs = SUPPORTED_LANGS.filter(lang => {
        const entry = translations[key][lang];
        return entry !== undefined && isEmptyValue(entry);
      });
      console.log(`  "${key}" (${emptyLangs.join(', ')})`);
    }
  }

  if (!hasIssues && untranslated.length === 0) {
    console.log('All translations are present and accounted for.');
    return;
  }

  if (!fix) {
    console.log('\nRun with --fix to add missing and remove unused translations.');
    process.exit(1);
  }

  for (const key of unused) delete translations[key];

  for (const key of missing) {
    translations[key] = Object.fromEntries(
      SUPPORTED_LANGS.map(lang => [lang, emptyEntry(key, contextMap)]),
    );
  }

  for (const key of incomplete) {
    for (const lang of SUPPORTED_LANGS) {
      if (translations[key][lang] === undefined) {
        translations[key][lang] = emptyEntry(key, contextMap);
      }
    }
  }

  fs.writeFileSync(translationsFile, JSON.stringify(translations, null, 2));

  const parts = [];
  if (missing.length) parts.push(`added ${missing.length} missing key(s)`);
  if (unused.length) parts.push(`removed ${unused.length} unused key(s)`);
  if (incomplete.length) parts.push(`completed ${incomplete.length} incomplete key(s)`);
  console.log(`\nFixed: ${parts.join(', ')}.`);
}

main().catch(console.error);
