"""Tests for the osauth app: sign-in, the account console and sign-out.

This package exists because it has to: `manage.py test` discovers from
`backend/openstream/`, and an unpackaged directory is skipped silently rather
than reported — the same trap the CI job's comment warns about one level up. A
`test_*.py` dropped in here without this file would find 0 tests and pass.

Until now every test in the repo lived in `app/tests/`, including
`test_keycloak_role_sync.py`, which tests `osauth.utils` from the other app.
New tests for osauth code belong here instead.
"""
