"""Backfill `UserExtended.kc_uuid` from Keycloak.

Matching a Keycloak identity to a Django account on username alone is unsafe:
usernames are unique only within a realm, so two realms can each hold a
different person with the same one. This command records the Keycloak `sub` for
each existing account while no such collision exists yet, so sign-ins can match
on the `sub` instead.

It is read-only against Keycloak and never reassigns an identity that is already
recorded and still valid, so it is safe to re-run. Anything it cannot resolve
unambiguously is reported and skipped rather than guessed at, and the command
then exits non-zero.

It doubles as the repair tool once identities are in place: run it to find
accounts whose recorded Keycloak user has been deleted, and `--force` to
re-point one at a recreated Keycloak user of the same name.
"""

from logging import getLogger

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from app.models import Organisation, UserExtended
from osauth.keycloak import KeycloakError, kc_adm_client_from_settings

logger = getLogger("django.management.cmd")

# Keycloak's admin user listing is paginated; this is its `max` per request.
_PAGE_SIZE = 100

# What a planned write does, for reporting.
_LINK = "link"  # account had no identity recorded
_RELINK = "relink"  # recorded identity is gone; re-pointed under --force


class Command(BaseCommand):
    help = (
        "Record each Django user's Keycloak UUID (sub) on UserExtended, by "
        "matching usernames across every realm. Skips and reports any user "
        "whose Keycloak identity is ambiguous or missing."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing anything.",
        )
        parser.add_argument(
            "--realm",
            action="append",
            dest="realms",
            help=(
                "Limit the search to this realm (repeatable). Defaults to every "
                "Organisation.uri_name, which is also its realm name. Narrowing "
                "the search can make a match look unambiguous when it is not, so "
                "prefer the default except when deliberately resolving a known "
                "collision in favour of one realm."
            ),
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help=(
                "Re-point an account whose recorded Keycloak user no longer "
                "exists at a Keycloak user of the same name (i.e. one that was "
                "deleted and recreated). Without this such accounts are only "
                "reported."
            ),
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        realms = options["realms"] or list(
            Organisation.objects.order_by("uri_name").values_list("uri_name", flat=True)
        )
        if not realms:
            raise CommandError("No realms to search: no Organisation rows exist.")

        index, uuid_realms = self._build_keycloak_index(realms)

        outcome = self._resolve(
            index, uuid_realms, bool(options["realms"]), force=options["force"]
        )

        if dry_run:
            self.stdout.write(self.style.WARNING("\n-- dry run, nothing written --"))
        else:
            self._apply(outcome["plan"])

        self._report(outcome, realms, dry_run)

        if outcome["problems"]:
            raise CommandError(
                f"{len(outcome['problems'])} user(s) could not be resolved; "
                "see the report above. No guesses were made for them."
            )

    # -- Keycloak ------------------------------------------------------------

    def _build_keycloak_index(self, realms):
        """Read every searched realm's users.

        Returns (index, uuid_realms): lowercased username -> [(realm, uuid)] for
        matching accounts that have no identity recorded yet, and uuid -> realm
        for confirming the ones that do and naming the realm in the report.

        Keycloak normalises usernames to lowercase while Django's are
        case-sensitive, so both sides are compared lowercased.
        """
        kc_adm_client = kc_adm_client_from_settings()
        index = {}
        uuid_realms = {}

        for realm in realms:
            # Re-authenticate per realm: admin tokens are short-lived (60s by
            # default) and listing many realms can outlive a single one.
            try:
                token = kc_adm_client.auth(
                    settings.KEYCLOAK_ADMIN_USERNAME,
                    settings.KEYCLOAK_ADMIN_PASSWORD,
                )
            except KeycloakError as e:
                raise CommandError(f"Keycloak admin authentication failed: {e}")

            try:
                if not kc_adm_client.realm_exists(token, realm):
                    self.stdout.write(
                        self.style.WARNING(
                            f"realm '{realm}': does not exist in Keycloak, skipped"
                        )
                    )
                    continue
                users = self._list_realm_users(kc_adm_client, token, realm)
            except KeycloakError as e:
                raise CommandError(f"realm '{realm}': listing users failed: {e}")

            for kc_user in users:
                kc_uuid = kc_user.get("id")
                username = kc_user.get("username")
                if not kc_uuid or not username:
                    self.stdout.write(
                        self.style.WARNING(
                            f"realm '{realm}': ignoring a user with no id/username"
                        )
                    )
                    continue
                index.setdefault(username.lower(), []).append((realm, kc_uuid))
                uuid_realms[kc_uuid] = realm

            self.stdout.write(f"realm '{realm}': {len(users)} user(s)")

        return index, uuid_realms

    def _list_realm_users(self, kc_adm_client, token, realm):
        """Every user in a realm, as raw dicts.

        Deliberately not `list_realm_users`: that validates into
        `UserRepresentation`, which requires `email`, and a Keycloak account is
        allowed to have none (federated users in particular). Only `id` and
        `username` are needed here, so the raw payload avoids rejecting a user
        over a field this command does not read.
        """
        users = []
        first = 0
        while True:
            batch = kc_adm_client.get_users(
                token, realm, query={"first": first, "max": _PAGE_SIZE}
            )
            users.extend(batch)
            if len(batch) < _PAGE_SIZE:
                return users
            first += _PAGE_SIZE

    # -- Matching ------------------------------------------------------------

    def _resolve(self, index, uuid_realms, narrowed, force):
        """Decide, per Django user, which Keycloak identity is theirs.

        An account that already has a valid `kc_uuid` is settled by that alone —
        its username is never consulted. That matters in both directions: a
        username legitimately shared by two realms must not be reported as
        ambiguous once the accounts are linked, and an account whose local
        username was disambiguated to `name@realm` no longer matches any
        Keycloak username, so username-based checks would misreport it forever.

        `problems` (a fault, exits non-zero) is kept apart from `no_identity`
        (ordinary — a Django-only account such as `root`), or the exit code
        would be useless. `narrowed` says whether `--realm` limited the sweep,
        which decides whether an unfound identity can be called missing.
        """
        plan = []  # (user, kc_uuid, realm, action)
        problems = []  # (user, reason)
        no_identity = []  # user
        already_correct = 0
        out_of_scope = 0

        # Which UUIDs are already spoken for, so an assignment cannot collide
        # with an existing row and trip the unique constraint.
        claimed = {
            str(kc_uuid): user_id
            for kc_uuid, user_id in UserExtended.objects.exclude(
                kc_uuid__isnull=True
            ).values_list("kc_uuid", "user_id")
        }
        accounted_uuids = set()

        for user in User.objects.order_by("username").select_related("userextended"):
            extended = getattr(user, "userextended", None)
            current = str(extended.kc_uuid) if extended and extended.kc_uuid else None
            candidates = index.get(user.username.lower(), [])

            if current:
                accounted_uuids.add(current)

                if current in uuid_realms:
                    already_correct += 1
                    continue

                # The identity was not found — but a narrowed run has only looked
                # at some realms, and a Keycloak id says nothing about which realm
                # it belongs to, so the account may simply live in one that was
                # not searched. Only a full sweep can call an identity missing.
                if narrowed:
                    out_of_scope += 1
                    continue

                if force and len(candidates) == 1:
                    realm, kc_uuid = candidates[0]
                    owner_id = claimed.get(kc_uuid)
                    if owner_id in (None, user.id):
                        accounted_uuids.add(kc_uuid)
                        plan.append((user, kc_uuid, realm, _RELINK))
                        claimed[kc_uuid] = user.id
                        continue

                    # Say what actually blocked the re-point, rather than
                    # falling through to the "no such identity" message below.
                    owner = User.objects.filter(id=owner_id).first()
                    problems.append(
                        (
                            user,
                            f"recorded kc_uuid {current} exists in no realm, and "
                            f"the {realm} user of the same name ({kc_uuid}) is "
                            "already recorded against Django user "
                            f"'{owner.username if owner else owner_id}', so "
                            "--force cannot re-point this account at it.",
                        )
                    )
                    continue

                problems.append(
                    (
                        user,
                        f"recorded kc_uuid {current} exists in no realm — the "
                        "Keycloak user may have been deleted. Re-point it with "
                        "--force, or paste the new UUID into Django admin.",
                    )
                )
                continue

            if not candidates:
                no_identity.append(user)
                continue

            # Accounted for either way, so an ambiguous username is not also
            # reported below as a Keycloak identity nobody claims.
            accounted_uuids.update(kc_uuid for _, kc_uuid in candidates)

            if len(candidates) > 1:
                where = ", ".join(f"{realm}:{uuid}" for realm, uuid in candidates)
                problems.append(
                    (
                        user,
                        "username claimed by more than one realm, and this "
                        f"account records no Keycloak identity to settle it ({where})",
                    )
                )
                continue

            realm, kc_uuid = candidates[0]
            owner_id = claimed.get(kc_uuid)
            if owner_id is not None and owner_id != user.id:
                owner = User.objects.filter(id=owner_id).first()
                problems.append(
                    (
                        user,
                        f"Keycloak user {realm}:{kc_uuid} is already recorded "
                        f"against Django user '{owner.username if owner else owner_id}'",
                    )
                )
                continue

            plan.append((user, kc_uuid, realm, _LINK))
            claimed[kc_uuid] = user.id

        unmatched_kc = [
            (realm, kc_uuid)
            for candidates in index.values()
            for realm, kc_uuid in candidates
            if kc_uuid not in accounted_uuids
        ]
        return {
            "plan": plan,
            "problems": problems,
            "no_identity": no_identity,
            "unmatched_kc": unmatched_kc,
            "already_correct": already_correct,
            "out_of_scope": out_of_scope,
        }

    def _apply(self, plan):
        with transaction.atomic():
            for user, kc_uuid, realm, action in plan:
                UserExtended.objects.update_or_create(
                    user=user, defaults={"kc_uuid": kc_uuid}
                )
                logger.info(
                    "%s: user '%s' -> %s:%s", action, user.username, realm, kc_uuid
                )

    # -- Reporting -----------------------------------------------------------

    def _report(self, outcome, realms, dry_run):
        would = "would " if dry_run else ""
        self.stdout.write("")

        for user, kc_uuid, realm, action in outcome["plan"]:
            if action == _RELINK:
                message = f"{would}re-point '{user.username}' to {realm}:{kc_uuid}"
            else:
                message = f"{would}record {realm}:{kc_uuid} for '{user.username}'"
            self.stdout.write(self.style.SUCCESS(f"  {message}"))

        for user, reason in outcome["problems"]:
            self.stdout.write(
                self.style.ERROR(f"  skipped '{user.username}': {reason}")
            )

        for user in outcome["no_identity"]:
            self.stdout.write(
                self.style.WARNING(
                    f"  '{user.username}': no Keycloak identity in any realm "
                    "searched — cannot sign in via Keycloak"
                )
            )

        for realm, kc_uuid in outcome["unmatched_kc"]:
            self.stdout.write(
                self.style.WARNING(
                    f"  no Django user for Keycloak {realm}:{kc_uuid} "
                    "(has never signed in)"
                )
            )

        summary = (
            "\n{would}written: {planned}, already correct: {ok}, unresolved: "
            "{problems}, no Keycloak identity: {none}, Keycloak-only: {kc_only} "
            "(across {realms} realm(s))".format(
                would=would,
                planned=len(outcome["plan"]),
                ok=outcome["already_correct"],
                problems=len(outcome["problems"]),
                none=len(outcome["no_identity"]),
                kc_only=len(outcome["unmatched_kc"]),
                realms=len(realms),
            )
        )
        if outcome["out_of_scope"]:
            summary += (
                f"\n{outcome['out_of_scope']} account(s) belong to realms this "
                "run did not search and were left alone."
            )
        self.stdout.write(summary)
