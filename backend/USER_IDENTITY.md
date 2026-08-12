# Cross-realm user identity collision — problem statement

Status: problem statement — no fix proposed here
Scope: how a Keycloak identity is matched to a Django `User` at sign-in.

All paths are relative to `backend/openstream/` unless noted.

This describes existing behaviour. It predates the Keycloak migration — nothing here is
a regression from `221adb83`. The document deliberately stops at the problem; the fix is
tracked separately.

---

## 1. Summary

Keycloak treats a realm as a hard namespace boundary: a username is unique *within* a
realm, and two realms may each contain an `anders.jensen` who are different people.

OpenStream does not model that. It matches a Keycloak identity to a local Django user on
username alone, and `User.username` is globally unique. So one Django row can become the
landing point for two unrelated people in two different realms, who then share a single
account together with its organisation memberships — across tenants.

---

## 2. How matching works today

`AuthCodeAPIView` resolves the local user **on username alone, unscoped by realm**
(`osauth/views.py:179-180`):

```python
django_user = User.objects.filter(
    username=keycloak_user_info.preferred_username
).first()
```

`User.username` is `unique=True, max_length=150` globally, while a Keycloak
`preferred_username` is only unique inside its realm. Nothing else in the sign-in path
narrows the lookup — the realm is known (`org.uri_name`, which *is* the Keycloak realm
name) but is not used here.

---

## 3. What that produces

Given a Django user `userA` owning a membership in Org A, and a Keycloak user `userA`
created in realm B, when realm B's `userA` signs in via `/auth/signin/?org=orgB`:

1. Keycloak authenticates them **against realm B only** — the code exchange is realm-scoped, so they cannot authenticate as realm A's user. This part is sound.
2. The lookup in §2 returns **Org A's Django row**.
3. **The access gate is bypassed.** The check is `if not django_user and not kc_user_has_access` (`osauth/views.py:195`). Since `django_user` is truthy, the condition is false regardless of roles — so realm B's user needs no OpenStream role in realm B at all.
4. Membership sync is **purely additive** — `sync_keycloak_realm_roles_org_memberships` only ever calls `get_or_create`, never deletes. Org A's memberships survive alongside any Org B ones added.
5. `configure_keycloak_session` mints a DRF JWT via `RefreshToken.for_user(django_user)` — a session for the row carrying Org A's memberships.
6. `OrganisationAPIView` builds the organisation picker from `OrganisationMembership.objects.filter(user=request.user)`, so **Org A appears in their picker**.
7. Every check in `app/permissions.py` keys on `user=` alone — `user_is_super_admin` (`app/permissions.py:17`) does not scope by organisation at all — so requests against Org A's resources pass.

Net effect: **cross-tenant access**. `OrganisationMembership`'s `unique_together` is
`("user", "organisation", "suborganisation", "branch")` (`app/models.py:170`), so
multi-organisation membership is permitted by design — correct for `super_admin`, but it
means nothing stops the accumulation.

Two secondary effects:

- `configure_keycloak_session` begins with `KeycloakSession.objects.filter(user=django_user).delete()`, so realm B's sign-in evicts realm A's user's session.
- Since `221adb83`, `mirror_keycloak_identity` rewrites `email`/`first_name`/`last_name` from Keycloak on every sign-in. On a shared row those fields now flip to whichever realm signed in last. That is cosmetic next to the access problem above, but it is the symptom most likely to be noticed first.

---

## 4. Reproduced in dev

Confirmed by deliberately creating a second Keycloak user named `ltk_org_admin` in the
`brondby` realm (the `ltk` realm already had one; `realms.json` only ever lists that name
under `ltk`). After signing in, the single Django user held:

```
user ltk_org_admin:
  org=ltk       role=org_admin
  org=brondby   role=org_admin
```

Two distinct Keycloak identities (`2f3ae419…` in ltk, `9764fdd3…` in brondby), one Django
row, memberships in both tenants.

Note this reproduction is **still present in the dev environment** and is currently a
live cross-tenant grant. It should be cleaned up.

---

## 5. How a collision can arise

Nothing namespaces usernames per realm. The entry paths, and whether Django could
guard them at all:

| Path | Guardable from Django? |
|---|---|
| `realms.json` → `create_keycloak_realm._create_and_assign_user` | yes |
| Keycloak admin console / admin API used directly by ops | **no** |
| **OIOSAML / federated first-login** — `preferred_username` comes from the customer's IdP | **no** |
| The planned organisation invite flow | yes |

The dev realms happen to prefix most usernames (`ltk_org_admin`, `brondby_employee`), but
`frederiksberg` already uses bare personal names (`kasper.madsen`, `mikkel.hansen`,
`sofie.larsen`). Two municipalities employing people with the same name is an ordinary
accident, not an attack.

The planned invite flow raises the stakes: if an invited user chooses their own username,
the collision becomes something an invitee can trigger rather than something an operator
has to misconfigure.

---

## 6. Why it cannot be ruled out by convention

Two independent reasons the collision condition is reachable and cannot simply be
forbidden:

- **Keycloak has no cross-realm uniqueness mechanism.** Realms are its isolation boundary by design — there is no constraint, setting, or hook that spans them. Only a custom Java SPI in our Keycloak image could query sibling realms on user creation.
- **For federated realms the username is not ours to choose.** OIOSAML users arrive with a `preferred_username` set by the customer's IdP. Any invariant requiring globally distinct usernames can therefore be broken by a third party with nobody doing anything wrong.

---

## 7. How to tell whether it has already happened

Multi-organisation membership on its own is *not* the signal — it is legitimate, and
`super_admin` gets cross-organisation reach from a single membership plus
`user_is_super_admin`.

The actual condition is: **is any Django username claimed by more than one Keycloak
realm?** That can be checked read-only, per realm, with methods that already exist —
`count_realm_users` (`osauth/keycloak.py:321`) and `list_realm_users` (`:370`), where
`UserRepresentation.id` (`:85`) is the Keycloak `sub` — cross-referenced against the
Django user table.

Run in dev, that check reported 12 of 14 users claimed by exactly one realm,
`ltk_org_admin` claimed by two (the §4 reproduction), and `root` claimed by none — a
Django-only account with no Keycloak identity and no memberships.

Worth running against production before deciding urgency.

---


