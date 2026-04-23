// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
//
// Reads a JSON payload from stdin and merges it into translations.json.
//
// Payload shape:
//   { "English key": "Danish string" }           — simple entry
//   { "English key": { "default": "...", "ctx": "..." } }  — contextual entry
//
// Usage:
//   node .claude/scripts/apply-translations.js <<'EOF'
//   { "Cancel": "Annuller", "Save": "Gem" }
//   EOF
//
//   node .claude/scripts/apply-translations.js --lang sv <<'EOF'
//   { "Cancel": "Avbryt", "Save": "Spara" }
//   EOF

import fs from 'fs';

const translationsFile = 'frontend/src/assets/utils/translations.json';

const langFlagIdx = process.argv.indexOf('--lang');
const lang = langFlagIdx !== -1 ? process.argv[langFlagIdx + 1] : 'da';

const raw = fs.readFileSync('/dev/stdin', 'utf-8').trim();
if (!raw) {
  console.error('No input. Pipe a JSON payload to stdin.');
  process.exit(1);
}

let payload;
try {
  payload = JSON.parse(raw);
} catch (e) {
  console.error('Invalid JSON:', e.message);
  process.exit(1);
}

const translations = JSON.parse(fs.readFileSync(translationsFile, 'utf-8'));

let count = 0;
for (const [key, value] of Object.entries(payload)) {
  if (!translations[key]) translations[key] = {};
  translations[key][lang] = value;
  count++;
}

fs.writeFileSync(translationsFile, JSON.stringify(translations, null, 2) + '\n');
console.log(`Applied ${count} translation(s) (lang: ${lang}) to ${translationsFile}.`);
