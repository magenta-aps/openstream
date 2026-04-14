# Translate missing frontend strings to Danish

## Step 1 — find what needs translating

```bash
cd frontend && npm run checktranslations -- --skip-build 2>&1
```

If the output says "All translations are present", stop — nothing to do.

## Step 2 — translate

Look at the keys listed under **Missing** and **Untranslated**. Translate each one to natural UI text for the target language.

Rules:
- Short action labels stay short (e.g. "Cancel" → "Annuller", not "Annullér handlingen")
- Preserve HTML tags, `{{ }}`, `{0}`, `%s` and other placeholders exactly as-is
- For keys shown with pgettext contexts, produce a nested object: `{"default": "...", "context-name": "..."}`
- For all other keys, produce a plain string

## Step 3 — apply

Pass all translations at once as a JSON heredoc.

For Danish (`da`, the default):
```bash
node .claude/scripts/apply-translations.js <<'EOF'
{
  "Cancel": "Annuller",
  "Save": "Gem"
}
EOF
```

For Swedish (`sv`):
```bash
node .claude/scripts/apply-translations.js --lang sv <<'EOF'
{
  "Cancel": "Avbryt",
  "Save": "Spara"
}
EOF
```

## Step 4 — verify

```bash
cd frontend && npm run checktranslations -- --skip-build 2>&1
```

Confirm the output is clean. If any keys are still flagged, fix and re-apply.
