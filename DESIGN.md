# Sign-in through FK Adgangsstyring (KOMBIT Context Handler)

Status: agreed design, partly implemented. See [Implementation status](#implementation-status).

## Background

Danish municipalities sign in to KOMBIT-connected systems through KOMBIT's
Context Handler (CH), part of Fælleskommunal Adgangsstyring. A system is
registered with KOMBIT as one *Brugervendt System* in FK Administration, with
its own OCES3 certificate. The certificate must be unique to that registration.
A Keycloak realm has one entityID and one key set, so **one realm is one
registration**.

Today OpenStream has one Keycloak realm per organisation (realm name ==
`Organisation.uri_name`). Some of those realms broker CH themselves. Each would
need its own KOMBIT registration and certificate, so we are moving every CH
organisation into a single shared realm. Inside that realm, users are told
apart by CVR.

The KOMBIT documentation this is based on lives in the sibling repositories
`idp_kombit_exttext` (text extracts, architecture notes, worklog) and
`kombit-context-handler-keycloak-mappers-and-docs` (PDFs, Keycloak mappers).
Requirement IDs below (G1, G3, …) refer to *Drejebog styring af adgange og
rettigheder*.

## Requirements from KOMBIT

- **G1:** every login of the system's users goes through Context Handler.
- **G3:** enforce everything in the token, including brugersystemroller and
  dataafgrænsninger (constraints).
- **G5:** reject tokens below the required NSIS assurance level.
- **G14:** one instance serving several municipalities must keep their data
  apart by the CVR in the token.
- **G16:** our own inactivity timeout, configurable, default 60 minutes.
- **G17:** single logout in both directions (send LogoutRequest to CH, accept
  them from CH).

Any CH-connected municipality can use our registration unless we set a
whitelist ("Afgrænsning af myndighed") in FK Administration. A municipality
gets no rights until it maps its jobfunktionsroller to our brugersystemroller.

## Realms

| Realm | Who | Organisation lookup |
| --- | --- | --- |
| `fk-adgangsstyring` (shared) | Users of every CH-managed organisation | Each PrivilegeGroup's `Scope` CVR → `Organisation.organisation_number` |
| One per organisation (`<uri_name>`) | Users of organisations that manage their own accounts ("Direct Login") | The realm *is* the organisation, as today |

- The CH realm name is set by the `KEYCLOAK_CONTEXT_HANDLER_REALM` environment
  variable (default `fk-adgangsstyring`) and never repeated as a literal. The
  name is part of the SP entityID registered with KOMBIT, so changing it in an
  environment means registering again.
- Non-CH organisations keep their own realm. The realm is the boundary between
  tenants in Keycloak, so an organisation's admins can get `manage-users` in
  their realm without seeing anyone else's users. Usernames only need to be
  unique within one organisation.
- Non-CH users are **never** mapped to an organisation by a hand-typed CVR or
  `O=` attribute. It would look exactly like the value KOMBIT vouches for in
  the CH realm. If the per-organisation realms are ever merged, map users with
  Keycloak Organizations (an admin-only assignment and its own `organization`
  claim), or have OpenStream create the users and their memberships itself.

## Entry point and sign-in flow

The entry point moves from `/<org>/sign-in` to the root URL (production:
`openstream.dk`). The root page offers two sign-in options:

**FK Adgangsstyring**
1. OpenStream redirects to the `fk-adgangsstyring` realm. Keycloak sends the
   user on to Context Handler, where they pick their municipality's IdP. The SP
   cannot pre-select the IdP.
2. The callback is a dedicated route **without `?org=`**. The realm comes from
   the setting, so nothing in the request can choose it.
3. OpenStream redirects according to the memberships the token gives:
   - none: a clear "no access" page;
   - one organisation: `/<uri_name>/select-sub-org`;
   - several (delegation, or several `Scope` CVRs): the existing
     select-organisation page.

**Direct Login**
1. The user picks their organisation from a list, as on aula.dk. The list
   offers a search box and pre-selects the last choice, kept in the browser's
   `localStorage`.
   - The list includes only organisations with their own realm. Today that is
     `context_handler_managed=False`.
   - The list is public, so it exposes only `name` and `uri_name`, never
     `organisation_number` or internal IDs.
2. From there the flow is today's per-organisation realm sign-in, mostly
   unchanged.
3. Old `/<org>/sign-in` links go straight into that organisation's direct
   login.

**After sign-in** every user works under the existing organisation URLs
(`/<uri_name>/suborg/<id>/branch/<id>/…`), so shared links keep working.

**Sign-out** already ends the session in the realm that issued the token, so
CH users are logged out of `fk-adgangsstyring`, and Keycloak handles SLO with
CH. Afterwards the browser must go to the root page, not `/<realm>/sign-in`.

**Account console** stays closed for CH users. No organisation is named
`fk-adgangsstyring`, so `AccountConsoleAPIView` returns 404. The "No
organisation for realm" warning should be quiet for this realm, since the 404
is expected there.

## Trust model

Django knows a payload came from realm X because it chose X and talked to it
directly. The browser only hands over a one-time code. Django exchanges it at
X's token endpoint and fetches userinfo from X itself, and a code issued by
one realm cannot be redeemed at another. The rules below protect what a
payload is allowed to grant:

1. **Only the CH realm grants CVR-scoped roles.** Privileges and CVR are read
   only when the realm Django exchanged the code with equals
   `KEYCLOAK_CONTEXT_HANDLER_REALM`. For every other realm `sso_privilege_list`
   is ignored. It is an ordinary user attribute, so a customer admin could
   otherwise forge a `Scope` naming another municipality's CVR.
2. **CH organisations accept only CH sign-ins.** The per-organisation lookup
   (realm == organisation) skips organisations with
   `context_handler_managed=True`.
3. **Reserved names.** `fk-adgangsstyring` and every root-level frontend path
   are reserved as `uri_name` values, so no organisation URL or realm lookup
   can collide with them.
4. **The CH realm is locked down in Keycloak.**
   - Context Handler is its only login: no password form, no other IdPs. This
     enforces G1 by configuration.
   - The broker validates CH's signatures (`validateSignature`,
     `wantAssertionsSigned`).
   - `sso_privilege_list` and the CVR are imported with sync mode **Force**.
     They are admin-only in the user profile and not editable in the account
     console.
   - Only Magenta operators administer the realm.
5. **Network.** The token and userinfo calls in production go over TLS, or a
   network nobody else can reach.

## Organisation identity (models)

- `Organisation.organisation_number`: the CVR, as in the NameID's `O=`.
  - Unique. NULL is allowed: Postgres does not count NULLs as duplicates.
  - The lookup key for CH organisations, informational for the rest.
- `Organisation.context_handler_managed`: the organisation signs in through
  FK Adgangsstyring. A check constraint
  (`context_handler_org_has_organisation_number`) requires an organisation
  number when it is set.
- `SubOrganisation.uuid`, `Branch.uuid`: stable identifiers, so privilege
  constraints can grant access to a suborg or branch. Integer ids differ
  between environments and change when a row is recreated. The select-sub-org
  page shows them with a copy button for whoever configures the IdP side.

## Roles from the privilege list

CH sends one `PrivilegeGroup` per role, each with its own `Scope` and
constraints:

```xml
<bpp:PrivilegeList xmlns:bpp="http://digst.dk/oiosaml/basic_privilege_profile">
  <PrivilegeGroup Scope="urn:dk:gov:saml:cvrNumberIdentifier:25052943">
    <Privilege>http://test.openstream.dk/roles/usersystemrole/org_user/1</Privilege>
    <Constraint Name="http://test.openstream.dk/constraints/afdeling/1">…</Constraint>
  </PrivilegeGroup>
</bpp:PrivilegeList>
```

- **Parsing**
  - A group is (Scope, privileges, constraints). The group's constraints apply
    to every privilege in it. The OIO-BPP format allows several privileges per
    group even though CH sends one.
  - The organisation comes from **`Scope`**, not from the NameID's `O=`. With
    delegation they differ: `Scope` is the CVR the user acts on behalf of.
  - Groups are never merged across Scopes. Today's
    `parse_kc_sso_privilege_list` merges them and must be replaced.
  - Both the unprefixed (`Privilege`) and the namespaced (`bpp:Privilege`)
    element forms are accepted.
- **Constraints**
  - Values in one constraint are comma-separated and combined with OR. Several
    constraints in one group are combined with AND.
  - Suborg and branch constraint values are UUIDs. The constraint types are
    registered in FK Administration with a UUID-list regex, e.g.
    `^[0-9a-f-]{36}(,[0-9a-f-]{36})*$`, so names cannot be entered. Names are
    only unique within one suborg and break on rename or on a comma.
  - Every UUID must belong to the organisation of the group's `Scope`, because
    KOMBIT does not stop a municipality from entering another customer's UUID.
    A group that fails is dropped with a warning. The login is refused only
    when no valid group remains.
- **Mapping roles to OpenStream roles:** to be decided (see open questions).
  The working idea is one brugersystemrolle per OpenStream role with a fixed
  constraint type: `org_admin` (none), `suborg_admin` (suborg constraint),
  `employee` (branch constraint). A role arriving without a required
  constraint, or with an unexpected one, is rejected rather than guessed at.

## Role sync

For CH users, roles flow strictly one way: municipality IdP → Context Handler
→ `fk-adgangsstyring` → Django. Additions **and removals** are synced, so the
municipality can fully offboard someone from its own side. Nothing is ever
written back to Keycloak.

- `OrganisationMembership.source` (TextChoices): `manual`, `context_handler`.
  - Rows created by today's realm-role sync stay `manual`. That sync only adds,
    and revocation (`revoke_keycloak_org_roles`) goes by role name, so it needs
    no source of its own.
  - A `keycloak_role` value can be added if that sync is ever made forced.
- **Sync on each CH login**
  - Build the desired set of (organisation, role, suborg, branch) from the
    token. Only groups whose `Scope` matches an organisation with
    `context_handler_managed=True` count.
  - In one transaction: delete the user's `source=context_handler` rows not in
    the set, and create the missing ones.
  - `manual` rows, `super_admin`, and organisations that are not CH-managed are
    never touched.
- **Read-only in OpenStream:** `context_handler` rows cannot be edited or
  deleted through the membership API. The Manage Users UI shows them as
  managed in KOMBIT. `revoke_keycloak_org_roles` skips them.
- **Uniqueness:** today's `unique_together = (user, organisation,
  suborganisation, branch)` must become a `UniqueConstraint` that includes
  `role` and `source`, with `nulls_distinct=False`.
  - A manual grant and a CH grant of the same scope can then coexist, and
    access is the union of both.
  - Organisation-level rows (NULL suborg and branch) also become truly unique.
  - Check existing data for duplicates before migrating.
- When an organisation stops being CH-managed, its `context_handler` rows are
  deleted.

## Account lifecycle and offboarding

- `User.last_login` is set on every Keycloak sign-in, in
  `configure_keycloak_session`. Before this, nothing set it.
- **Inactivity cleanup:** CH users whose last login is more than 6 months ago
  are deleted from Django entirely. If they sign in again, the payload restores
  their memberships and `kc_uuid` matches the new account.
  - Users with no `last_login` yet must be skipped, or treated as "now" on the
    first run. Before this change existed, nobody had one.
  - **Lost on deletion:** language preference, and "who created and published
    content". `Slideshow.created_by`, `SlideshowPlaylist.created_by` and
    `SlideshowVersion.published_by` are `SET_NULL`.
  - A returning user gets a new primary key. Logs should include the Keycloak
    `sub` or the `<CVR>_<Serial>` username, so support can still follow one
    person over time.
- **Support:** CH memberships are kept after logout, so support can see a
  user's roles when there is an issue. They are not deleted on logout or
  session timeout.
- **Offboarding is enforced at sign-in.** An offboarded user can no longer
  authenticate at the municipality's IdP. What closes access that is already
  open is a short session:
  - `SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"]` is currently 99999 minutes (about
    69 days) for every user. It must be shortened, with the 1-day refresh
    rotation doing the work, to satisfy G16 and to end an offboarded user's
    access within the session timeout.
  - Logout requests from CH (G17) must end the OpenStream session, not just
    the Keycloak one.

## Moving existing CH organisations (LTK)

LTK signs in through CH via its own realm today. In `fk-adgangsstyring` the
same people get new Keycloak user ids, so `match_local_user` will not find
their existing Django accounts. They would get new accounts, and their old
memberships and "created by" credit would stay with the old ones.

Before moving, decide between two options:
- accept the new accounts and clean up the old ones;
- a one-off step that links old accounts to the new identities, e.g. by
  `<CVR>_<Serial>`.

## Open questions

1. Which brugersystemroller and constraint types to register in FK
   Administration, and how each maps to an OpenStream role. Settle this before
   implementing the sync.
2. Whether a CH organisation may grant extra **manual** roles to a user who
   signs in through CH. Under KOMBIT's model the municipality is the authority
   (G3). A narrower option is to allow manual grants in CH organisations only
   for users who do not sign in through CH, e.g. external contractors.
3. Whether a CH organisation needs **Direct Login** too, for such contractors.
   If so, that is a separate organisation flag ("has own realm"). It is not
   implied by `context_handler_managed`.
4. Ask KOMBIT what CH sends for a user whose municipality has mapped no roles:
   an empty PrivilegeList, or a refused login?
5. Does Keycloak's attribute importer clear `sso_privilege_list` when a login
   carries no privileges? If not, a stale list could restore removed roles.
   Verify in the CH realm.
6. The fate of authorship data when a user is deleted: accept `SET_NULL`,
   or deactivate first and delete later.

## Implementation status

Done, on branch `context_handler_org_identity`:
- `Organisation.organisation_number`, `Organisation.context_handler_managed`
  and its check constraint (migrations 0083, 0087).
- `SubOrganisation.uuid` and `Branch.uuid`, with existing rows given UUIDs
  (0084–0086). They are shown with copy buttons on the select-sub-org page.
- `last_login` recorded on every Keycloak sign-in.
- A first CH callback: each `Scope` CVR picks a CH-managed organisation, and
  `org_admin`/`org_user` are added the way the realm-role sync adds them. No
  constraints and no forced sync yet.
- CH organisations accept only CH sign-ins: the per-organisation callback
  refuses them, and their old `/<org>/sign-in` links go to FK Adgangsstyring.
- CH users are sent to the root page after sign-out.

To do:
- The `KEYCLOAK_CONTEXT_HANDLER_REALM` setting and the reserved `uri_name`
  values.
- The root sign-in page (FK Adgangsstyring / Direct Login with the
  organisation list), the CH callback route and the post-login redirect.
- Sign-out redirect to the root page for Direct Login users too, and a quiet
  account-console warning for the CH realm.
- `OrganisationMembership.source` and the uniqueness change.
- The new privilege parser, the forced role sync and read-only CH memberships.
- A shorter access-token lifetime.
- The 6-month inactivity cleanup job.
- The LTK migration.
