# Translate missing frontend strings to Danish

## Before you start — locate required files

Before running any commands, verify both of these files exist at their expected paths:

```bash
ls frontend/package.json .claude/scripts/apply-translations.js
```

If either file is missing, search for it from the repo root before giving up:

```bash
find . -name "package.json" -path "*/frontend/*" 2>/dev/null
find . -name "apply-translations.js" 2>/dev/null
```

Use the located paths in all subsequent commands. If a file still cannot be found after searching, tell the user which file is missing and stop. Do not proceed until both are present.

---

## Step 0 — ask about the build

Ask the user:

> "Should the translation check skip the frontend build step, or run a full build first?"
> - **Skip build** (faster, use if the frontend is already built)
> - **Full build** (slower, use if you want a fresh build before checking)

Wait for their answer. Use `--skip-build` in all `checktranslations` calls if they choose to skip.

---

## Step 1 — find what needs translating

```bash
cd frontend && npm run checktranslations -- --skip-build 2>&1
```

*(Remove `--skip-build` if the user chose full build.)*

If the output says "All translations are present", stop — nothing to do.

---

## Step 2 — translate

Look at the keys listed under **Missing** and **Untranslated**. Translate each one to natural UI text for the target language.

Rules:
- Short action labels stay short (e.g. "Cancel" → "Annuller", not "Annullér handlingen")
- Preserve HTML tags, `{{ }}`, `{0}`, `%s` and other placeholders exactly as-is
- For keys shown with pgettext contexts, produce a nested object: `{"default": "...", "context-name": "..."}`
- For all other keys, produce a plain string

---

## Step 3 — apply

Pass all translations at once as a JSON heredoc.

Use the absolute path for apply-translations.js , since you just cd'ed into /frontend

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

---

## Step 4 — verify

```bash
cd frontend && npm run checktranslations -- --skip-build 2>&1
```

*(Remove `--skip-build` if the user chose full build.)*

Confirm the output is clean. If any keys are still flagged, fix and re-apply.