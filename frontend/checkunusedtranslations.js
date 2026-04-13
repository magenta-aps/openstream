// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import fs from 'fs';
import { glob } from 'glob';

const srcDir = 'src';
const translationsFile = 'src/assets/utils/translations.json';

const translatableVars = ['title', 'description', 'pageTitle'];

const transRegex = /{%\s*trans\s+["']([^"']+)["']\s*%}/g;
const gettextRegex = /gettext\s*\(\s*["']([^"']+)["']\s*\)/g;
const pgettextRegex = /pgettext\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)/g;
const pgettextTransRegex = /{%\s*pgettext\s+["']([^"']+)["']\s+["']([^"']+)["']\s*%}/g;
const variableRegex = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
const partialRegex = /\{\{[#>]?\s*([^}]+)\}\}/g;

async function extractUsedKeys() {
  const files = await glob(`${srcDir}/**/*`, { nodir: true });
  const usedKeys = new Set();

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf-8');
    let match;

    while ((match = transRegex.exec(content)) !== null) usedKeys.add(match[1]);
    transRegex.lastIndex = 0;

    while ((match = gettextRegex.exec(content)) !== null) usedKeys.add(match[1]);
    gettextRegex.lastIndex = 0;

    while ((match = pgettextRegex.exec(content)) !== null) usedKeys.add(match[2]);
    pgettextRegex.lastIndex = 0;

    while ((match = pgettextTransRegex.exec(content)) !== null) usedKeys.add(match[2]);
    pgettextTransRegex.lastIndex = 0;

    while ((match = variableRegex.exec(content)) !== null) {
      if (translatableVars.includes(match[1])) usedKeys.add(match[1]);
    }
    variableRegex.lastIndex = 0;

    while ((match = partialRegex.exec(content)) !== null) {
      const params = match[1];
      const paramRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"([^"]+)"/g;
      let paramMatch;
      while ((paramMatch = paramRegex.exec(params)) !== null) {
        if (translatableVars.includes(paramMatch[1])) usedKeys.add(paramMatch[2]);
      }
    }
    partialRegex.lastIndex = 0;
  }

  return usedKeys;
}

async function main() {
  const remove = process.argv.includes('--remove') || process.env.npm_config_remove === 'true';

  if (!fs.existsSync(translationsFile)) {
    console.error(`Translations file not found: ${translationsFile}`);
    process.exit(1);
  }

  const translations = JSON.parse(fs.readFileSync(translationsFile, 'utf-8'));
  const definedKeys = Object.keys(translations);
  const usedKeys = await extractUsedKeys();

  const unused = definedKeys.filter(
    key => !usedKeys.has(key) && !key.includes('{{') && !key.includes('}}'),
  );

  if (unused.length === 0) {
    console.log('No unused translation keys found.');
    return;
  }

  console.log(`Found ${unused.length} unused translation key(s):\n`);
  for (const key of unused) {
    console.log(`  "${key}"`);
  }

  if (remove) {
    for (const key of unused) {
      delete translations[key];
    }
    fs.writeFileSync(translationsFile, JSON.stringify(translations, null, 2));
    console.log(`\nRemoved ${unused.length} key(s) from ${translationsFile}.`);
  } else {
    console.log('\nRun with --remove to delete these keys from translations.json.');
  }
}

main().catch(console.error);
