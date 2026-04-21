#!/usr/bin/env node

// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

const fs = require('fs');
const path = require('path');
const glob = require('glob');
const beautifyHtml = require('js-beautify').html;

const CHECK_MODE = process.argv.includes('--check');
const GLOB_PATTERN = 'src/**/*.hbs';

// Read options from .jsbeautifyrc so the config stays in one place.
const rcPath = path.join(__dirname, '.jsbeautifyrc');
const beautifyOptions = JSON.parse(fs.readFileSync(rcPath, 'utf8')).html;

function applyBeautify(content) {
  return beautifyHtml(content, beautifyOptions);
}

/**
 * @description Re-indents Handlebars partial-block closing tags so they align with their
 * opening `{{#> …}}` / `{{#*inline …}}` tag. Regular `{{# …}}` blocks are left untouched
 * because js-beautify already handles those correctly.
 * @param {string} content - Raw Handlebars template source
 * @returns {string} Source with corrected indentation on closing tags
 */
function fixHandlebarsIndentation(content) {
  const lines = content.split('\n');
  const fixedLines = [];
  // Stack of {partial: bool, indent: number} — tracks every opened block so
  // we only re-indent closing tags that belong to partial blocks, and restore
  // exactly the indent the opening tag had (not a calculated multiple of 4).
  const blockStack = [];

  for (const line of lines) {
    const trimmedLine = line.trim();

    if (trimmedLine.startsWith('{{#>') || trimmedLine.startsWith('{{#*inline')) {
      fixedLines.push(line);
      blockStack.push({ partial: true, indent: line.length - line.trimStart().length });
    } else if (/^\{\{#/.test(trimmedLine)) {
      fixedLines.push(line);
      blockStack.push({ partial: false, indent: 0 });
    } else if (trimmedLine.startsWith('{{/') && blockStack.length > 0) {
      const top = blockStack.pop();
      if (top.partial) {
        fixedLines.push(' '.repeat(top.indent) + trimmedLine);
      } else {
        fixedLines.push(line);
      }
    } else {
      fixedLines.push(line);
    }
  }

  return fixedLines.join('\n');
}

/**
 * @description Applies js-beautify and fixHandlebarsIndentation in alternating passes
 * until the output stabilises (up to 5 iterations). A single pass is not always enough
 * because the two transforms can interact — beautify may re-indent lines that the
 * Handlebars fix just corrected.
 * @param {string} content - Raw Handlebars template source
 * @returns {string} Fully formatted source
 */
function format(content) {
  // Run both passes until the output stabilises — the two transforms can
  // interact (beautify re-indents what the Handlebars fix just moved) so a
  // single pass is sometimes not enough.
  let result = content;
  for (let i = 0; i < 5; i++) {
    const next = fixHandlebarsIndentation(applyBeautify(result));
    if (next === result) break;
    result = next;
  }
  return result;
}

const files = glob.sync(GLOB_PATTERN);
const unformatted = [];
let fixedCount = 0;
let errored = false;

files.forEach(file => {
  try {
    const original = fs.readFileSync(file, 'utf8');
    const formatted = format(original);

    if (original !== formatted) {
      if (CHECK_MODE) {
        unformatted.push(file);
      } else {
        fs.writeFileSync(file, formatted, 'utf8');
        console.log(`Formatted: ${file}`);
        fixedCount++;
      }
    }
  } catch (error) {
    console.error(`Error processing ${file}:`, error.message);
    errored = true;
  }
});

if (CHECK_MODE) {
  if (unformatted.length > 0) {
    console.error(`The following files are not formatted:\n  ${unformatted.join('\n  ')}`);
    console.error('\nRun `npm run format:templates` to fix.');
    process.exit(1);
  }
  console.log(`All ${files.length} Handlebars files are properly formatted.`);
} else {
  console.log(`Done. ${fixedCount} file(s) formatted.`);
}

if (errored) process.exit(1);
