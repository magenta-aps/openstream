import logging
import os
import uuid

from django.conf import settings
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.validators import (
    MaxValueValidator,
    MinLengthValidator,
    MinValueValidator,
    ProhibitNullCharactersValidator,
)
from django.db import models, transaction
from django.utils import timezone
from django.utils.text import slugify
from django.utils.translation import gettext_lazy as _

from .utils import (
    calculate_aspect_ratio,
    create_hashed_filename,
    generate_content_hash,
)

logger = logging.getLogger(__name__)


def default_content_timezone():
    """Default IANA timezone for planned content (the server timezone)."""
    return settings.TIME_ZONE


###############################################################################
# Users
###############################################################################


class UserExtended(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    language_preference = models.CharField(max_length=255, default="en")

    # The Keycloak `sub` — the only stable, realm-independent handle on the
    # identity behind this account. `username` cannot serve that purpose: it is
    # unique only within a Keycloak realm, so two realms may each hold a
    # different person named `anders.jensen`.
    # Keycloak IDs are unique across the whole instance, hence no realm column.
    # Nullable because a Django account need not have a Keycloak identity at all
    # (`root`), and because it is backfilled — see the
    # `backfill_keycloak_uuids` management command.
    kc_uuid = models.UUIDField(null=True, blank=True, unique=True)

    def __str__(self):
        return self.user.username


###############################################################################
# Organisation
###############################################################################


class Organisation(models.Model):
    name = models.CharField(max_length=255, unique=True)
    uri_name = models.SlugField(max_length=255, unique=True)
    # The organisation's official registration number — for Danish
    # organisations the CVR number, as carried in the `O=` attribute of SAML
    # payloads. Required for a Context Handler managed organisation, which is
    # identified by it (see the constraint in Meta); optional for the rest,
    # which may have none. `unique` still holds, as Postgres does not count
    # NULLs as duplicates.
    organisation_number = models.CharField(
        max_length=64,
        unique=True,
        null=True,
        blank=True,
        help_text="Official registration number, e.g. the CVR number.",
    )
    # Whether this organisation's users sign in through KOMBIT's Context
    # Handler, in the Keycloak realm shared by every such organisation, rather
    # than through a realm of the organisation's own. It decides how a sign-in
    # is matched to the organisation (by CVR rather than by realm) and where
    # its users' roles are managed.
    context_handler_managed = models.BooleanField(
        default=False,
        help_text=(
            "Users sign in through KOMBIT's Context Handler and are matched to "
            "this organisation by its organisation number (CVR), which is then "
            "required."
        ),
    )
    show_user_settings = models.BooleanField(
        default=False,
        help_text=(
            "Offer users the Keycloak account console, where they manage their "
            "own username, email, name and password. Turn off for an "
            "organisation whose accounts are administered centrally: this hides "
            "the navbar row and makes OpenStream's link to the console 404. "
            "This applies to the accounts this organisation issued, wherever "
            "their owner is browsing — and not to visitors from another "
            "organisation, whose credentials it does not hold. It does not "
            "close the console itself — Keycloak still serves it to anyone who "
            "knows its URL, which only a realm setting there changes."
        ),
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(context_handler_managed=False)
                | (
                    models.Q(organisation_number__isnull=False)
                    & ~models.Q(organisation_number="")
                ),
                name="context_handler_org_has_organisation_number",
                violation_error_message=(
                    "A Context Handler managed organisation needs an "
                    "organisation number."
                ),
            ),
        ]

    def __str__(self):
        return self.name

    def _generate_unique_uri_name(self, base_slug):
        """Create a slug based on the supplied base and keep it unique."""
        candidate = base_slug
        suffix = 2

        while (
            Organisation.objects.exclude(pk=self.pk).filter(uri_name=candidate).exists()
        ):
            candidate = f"{base_slug}-{suffix}"
            suffix += 1

        return candidate

    def save(self, *args, **kwargs):
        """Ensure the URI-safe name exists, defaulting to a slug of the display name."""
        slug_input = self.uri_name or self.name
        desired_slug = slugify(slug_input or "")

        if not desired_slug:
            desired_slug = f"organisation-{uuid.uuid4().hex[:8]}"

        self.uri_name = self._generate_unique_uri_name(desired_slug)

        super().save(*args, **kwargs)


class SubOrganisation(models.Model):
    name = models.CharField(max_length=255)
    # Stable identifier for use outside this database: identity providers name
    # suborgs by it in the privileges they assert. The integer pk differs
    # between environments and is lost when a suborg is recreated, so an IdP
    # configured against it would break silently.
    uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    organisation = models.ForeignKey(
        Organisation, related_name="suborganisations", on_delete=models.CASCADE
    )

    def __str__(self):
        return f"{self.organisation.name} - {self.name}"


class Branch(models.Model):
    """
    Each SubOrganisation can have multiple Branches.
    Content (Slideshow, Playlist, etc.) is now owned at the Branch level.
    """

    name = models.CharField(max_length=255)
    # Same purpose as SubOrganisation.uuid: what an IdP names the branch by.
    uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    suborganisation = models.ForeignKey(
        SubOrganisation, related_name="branches", on_delete=models.CASCADE
    )
    # Each suborganisation has exactly one "shared assets" branch (named
    # "<Suborg> - Shared Assets"). It holds the suborg's shared templates' media
    # and its shared media library, and is identified by this flag rather than by
    # name so it survives suborg renames.
    is_shared_assets = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.suborganisation.organisation.name} / {self.suborganisation.name} / {self.name}"

    class Meta:
        # Ensure branch names are unique within the same suborganisation
        unique_together = (("suborganisation", "name"),)
        constraints = [
            models.UniqueConstraint(
                condition=models.Q(("is_shared_assets", True)),
                fields=("suborganisation",),
                name="unique_shared_assets_branch_per_suborganisation",
            ),
        ]


class BranchURLCollectionItem(models.Model):
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        related_name="url_collection_items",
    )
    url = models.URLField(
        max_length=255, help_text="Enter the URL of the frequently used website."
    )

    def __str__(self):
        return f"{self.branch} - {self.url}"


class OrganisationMembership(models.Model):
    class Role(models.TextChoices):
        SUPER_ADMIN = "super_admin", _("Super Admin")
        ORG_ADMIN = "org_admin", _("Organisation Admin")
        ORG_USER = "org_user", _("Organisation User")
        SUBORG_ADMIN = "suborg_admin", _("Suborganisation Admin")
        BRANCH_ADMIN = "branch_admin", _("Branch Admin")
        EMPLOYEE = "employee", _("Employee")

    user = models.ForeignKey(
        User, related_name="organisation_memberships", on_delete=models.CASCADE
    )
    organisation = models.ForeignKey(
        Organisation,
        related_name="memberships",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
    )
    suborganisation = models.ForeignKey(
        SubOrganisation,
        related_name="memberships",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
    )
    branch = models.ForeignKey(
        Branch,
        related_name="memberships",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
    )
    role = models.CharField(max_length=20, choices=Role.choices)

    class Source(models.TextChoices):
        MANUAL = "manual", _("Manual")
        # Synced from the Context Handler token on every CH sign-in, so it is
        # read-only in OpenStream: the municipality manages it in KOMBIT.
        CONTEXT_HANDLER = "context_handler", _("KOMBIT")

    source = models.CharField(
        max_length=20, choices=Source.choices, default=Source.MANUAL
    )

    class Meta:
        # Includes role and source so that a manual grant and a Context Handler
        # grant of the same place can coexist; access is the union of both.
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "user",
                    "organisation",
                    "suborganisation",
                    "branch",
                    "role",
                    "source",
                ],
                nulls_distinct=False,
                name="unique_membership",
            )
        ]

    def clean(self):
        # Validation logic broken down into readable steps
        self._validate_super_admin()
        self._validate_hierarchy_consistency()
        self._validate_role_requirements()
        super().clean()

    def _validate_super_admin(self):
        """Super Admin cannot have suborg/branch; others must have organisation."""
        if self.role == self.Role.SUPER_ADMIN:
            if self.suborganisation or self.branch:
                raise ValidationError("Super Admin must not have suborg or branch.")
        elif self.organisation is None:
            raise ValidationError(
                f"{self.get_role_display()} must specify an organisation."
            )

    def _validate_hierarchy_consistency(self):
        """Ensure Branch belongs to the Suborganisation, and the
        Suborganisation to the Organisation."""
        if self.branch and (
            not self.suborganisation
            or self.branch.suborganisation != self.suborganisation
        ):
            raise ValidationError(
                "Branch must belong to the specified suborganisation."
            )

        # The Suborganisation must belong to the named Organisation. Without
        # this, a suborg_admin can pair their own suborg with a *foreign*
        # organisation and mint themselves org-level access to it, since every
        # downstream access check reads the `organisation` field and ignores
        # the suborganisation. Enforced here (not only in the membership view)
        # so every writer -- the API, the Keycloak role sync, the Django admin
        # and the management commands -- is covered.
        if (
            self.suborganisation
            and self.organisation
            and self.suborganisation.organisation_id != self.organisation_id
        ):
            raise ValidationError(
                "Suborganisation must belong to the specified organisation."
            )

    def _validate_role_requirements(self):
        """Ensure specific roles have specific hierarchy fields set."""
        if self.role == self.Role.ORG_ADMIN:
            if self.suborganisation or self.branch:
                raise ValidationError("Org Admin cannot specify suborg or branch.")

        elif self.role == self.Role.SUBORG_ADMIN:
            if not self.suborganisation or self.branch:
                raise ValidationError(
                    "Suborg Admin must specify suborganisation but no branch."
                )

        elif self.role == self.Role.BRANCH_ADMIN:
            if not self.suborganisation or not self.branch:
                raise ValidationError(
                    "Branch Admin must specify suborganisation and branch."
                )

        elif self.role == self.Role.EMPLOYEE:
            if not self.suborganisation or not self.branch:
                raise ValidationError(
                    "Employee must specify both suborganisation and branch."
                )

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        if self.role == self.Role.SUPER_ADMIN:
            return f"[SUPER ADMIN] {self.user.username}"
        return f"[{self.get_role_display().upper()}] {self.user.username}"


###############################################################################
# Content
###############################################################################


class TaxonomyDomain(models.TextChoices):
    """The kind of entity a Category or Tag belongs to.

    Tags and categories are scoped to a single domain so each entity type
    (slideshows, templates, media files) has its own independent vocabulary.
    """

    SLIDESHOW = "slideshow", "Slideshow"
    TEMPLATE = "template", "Template"
    MEDIA = "media", "Media"


class Category(models.Model):
    """
    A simple Category to be optionally assigned to a Slideshow, template, or
    media file. Scoped to a single domain (see TaxonomyDomain).
    """

    name = models.CharField(max_length=100, validators=[MinLengthValidator(1)])
    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, null=True, blank=True
    )
    # When set, the category belongs to a single suborganisation (and its
    # branches). When null, it is an organisation-level category available to
    # every suborganisation. Suborg-level rows also store ``organisation`` (the
    # parent) so a single org-scoped query can return both tiers.
    suborganisation = models.ForeignKey(
        SubOrganisation, on_delete=models.CASCADE, null=True, blank=True
    )
    domain = models.CharField(
        max_length=20,
        choices=TaxonomyDomain.choices,
        default=TaxonomyDomain.SLIDESHOW,
    )

    def __str__(self):
        return self.name

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["name", "organisation", "domain"],
                condition=models.Q(suborganisation__isnull=True),
                name="unique_category_name_per_organisation",
            ),
            models.UniqueConstraint(
                fields=["name", "suborganisation", "domain"],
                condition=models.Q(suborganisation__isnull=False),
                name="unique_category_name_per_suborganisation",
            ),
        ]


class Tag(models.Model):
    """
    A simple Tag to be optionally assigned to a Slideshow, template, or media
    file. Scoped to a single domain (see TaxonomyDomain).
    One entity can have multiple Tags.
    """

    name = models.CharField(max_length=100, validators=[MinLengthValidator(1)])
    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, null=True, blank=True
    )
    # See Category.suborganisation: null = organisation-level, set = suborg-level.
    suborganisation = models.ForeignKey(
        SubOrganisation, on_delete=models.CASCADE, null=True, blank=True
    )
    domain = models.CharField(
        max_length=20,
        choices=TaxonomyDomain.choices,
        default=TaxonomyDomain.SLIDESHOW,
    )

    def __str__(self):
        return self.name

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["name", "organisation", "domain"],
                condition=models.Q(suborganisation__isnull=True),
                name="unique_tag_name_per_organisation",
            ),
            models.UniqueConstraint(
                fields=["name", "suborganisation", "domain"],
                condition=models.Q(suborganisation__isnull=False),
                name="unique_tag_name_per_suborganisation",
            ),
        ]


###############################################################################
# Slideshow
###############################################################################


SLIDESHOW_MODE_CHOICES = (
    ("slideshow", "Slideshow"),
    ("interactive", "Interactive"),
)


class Slideshow(models.Model):
    name = models.CharField(max_length=255)

    # Optional foreign key to Category
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="manage_content",
    )

    # Optional ManyToMany for Tags
    tags = models.ManyToManyField(
        Tag,
        blank=True,
        related_name="manage_content",
    )

    # Mode choice
    mode = models.CharField(
        max_length=20,
        choices=SLIDESHOW_MODE_CHOICES,
        default="slideshow",
    )

    is_emergency_slideshow = models.BooleanField(default=False, null=True, blank=True)

    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        related_name="manage_content",
        null=True,
        blank=True,
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="slideshows_created",
    )
    preview_width = models.IntegerField(validators=[MinValueValidator(1)], default=1920)
    preview_height = models.IntegerField(
        validators=[MinValueValidator(1)], default=1080
    )
    slideshow_data = models.JSONField(default=dict, blank=True, null=True)
    is_legacy = models.BooleanField(
        default=False,
        help_text="Set to True for older manage_content that must stay on the fixed 200x200 grid",
    )
    # Track when this slideshow was last edited (auto-updated on save)
    updated_at = models.DateTimeField(auto_now=True)

    # The wayfinding systems used by wayfinding elements in the *published*
    # version. Derived by the backend on publish (see
    # app.wayfinding.usage.sync_slideshow_wayfinding_systems); never written by
    # the client. The display group UI reads it to know which systems need a
    # point of view per display.
    wayfinding_systems = models.ManyToManyField(
        "WayfindingSystem",
        blank=True,
        related_name="slideshows",
        through="SlideshowWayfindingSystem",
    )

    # The version currently released to screens. `slideshow_data` above is the
    # live working copy (continuously autosaved by the collab sidecar); screens
    # read from this published snapshot instead, so edits only go live on
    # publish. Null until the slideshow has been published at least once.
    published_version = models.ForeignKey(
        "SlideshowVersion",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    @property
    def aspect_ratio(self):
        """Calculate and return the aspect ratio based on preview_width and preview_height."""
        return calculate_aspect_ratio(self.preview_width, self.preview_height)


class SlideshowVersion(models.Model):
    """An immutable published snapshot of a Slideshow.

    Each publish creates one row capturing the working copy at that moment.
    `Slideshow.published_version` points at the snapshot screens currently show;
    older rows remain available for restore. Restoring copies a version's data
    back into the live working copy (it does not change which version is
    published until the user publishes again).
    """

    slideshow = models.ForeignKey(
        Slideshow,
        on_delete=models.CASCADE,
        related_name="versions",
    )
    name = models.CharField(max_length=255)
    mode = models.CharField(
        max_length=20,
        choices=SLIDESHOW_MODE_CHOICES,
        default="slideshow",
    )
    preview_width = models.IntegerField(validators=[MinValueValidator(1)], default=1920)
    preview_height = models.IntegerField(
        validators=[MinValueValidator(1)], default=1080
    )
    slideshow_data = models.JSONField(default=dict, blank=True, null=True)
    published_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="slideshow_versions_published",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} @ {self.created_at:%Y-%m-%d %H:%M}"


class SlideTemplate(models.Model):
    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, related_name="slide_templates"
    )
    suborganisation = models.ForeignKey(
        SubOrganisation,
        on_delete=models.CASCADE,
        related_name="slide_templates",
        null=True,
        blank=True,
        help_text="If set, this template is only available to branches in this suborganisation",
    )
    parent_template = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="suborg_copies",
        help_text="If this is a suborg template, reference to the global template it was created from",
    )

    name = models.CharField(max_length=255)
    slide_data = models.JSONField(default=dict, blank=True, null=True)
    is_legacy = models.BooleanField(
        default=False,
        help_text="Legacy templates stay on the fixed 200x200 grid instead of per-pixel cells",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="slide_templates",
    )
    tags = models.ManyToManyField(Tag, blank=True, related_name="slide_templates")

    aspect_ratio = models.CharField(
        max_length=10,
        default="16:9",
        help_text='The aspect ratio for this template, e.g. "16:9", "4:3", "9:16"',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class GlobalSlideTemplate(models.Model):
    """Org-less template managed centrally by the application team."""

    name = models.CharField(max_length=255)
    slide_data = models.JSONField(default=dict, blank=True, null=True)
    thumbnail_url = models.TextField(
        blank=True,
        null=True,
        help_text="Base64 encoded data URL representing the template thumbnail",
    )
    preview_width = models.IntegerField(validators=[MinValueValidator(1)], default=1920)
    preview_height = models.IntegerField(
        validators=[MinValueValidator(1)], default=1080
    )
    aspect_ratio = models.CharField(
        max_length=10,
        default="16:9",
        help_text='The aspect ratio for this template, e.g. "16:9", "4:3", "9:16"',
    )
    is_legacy = models.BooleanField(
        default=False,
        help_text="Legacy templates stay on the fixed 200x200 grid instead of per-pixel cells",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


###############################################################################
# Playlist
###############################################################################


class AspectRatioValidatorMixin:
    """Mixin to validate aspect ratio compatibility."""

    def validate_aspect_ratio_match(
        self, source_ratio, target_ratio, error_message=None
    ):
        if source_ratio != target_ratio:
            if not error_message:
                error_message = _(
                    f"Aspect ratio ({source_ratio}) does not match target aspect ratio ({target_ratio})."
                )
            raise ValidationError(error_message)


class SlideshowPlaylist(models.Model):
    name = models.CharField(max_length=255)
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        related_name="playlists",
        null=True,
        blank=True,
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="playlists_created",
    )
    # Track when this playlist was last edited (auto-updated on save)
    updated_at = models.DateTimeField(auto_now=True)

    # Aspect ratio for this playlist - all slideshows in this playlist must match this ratio
    aspect_ratio = models.CharField(
        max_length=10,
        default="16:9",
        help_text='The aspect ratio for this playlist, e.g. "16:9", "4:3", "9:16". All slideshows in this playlist must have the same aspect ratio.',
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class SlideshowPlaylistItem(AspectRatioValidatorMixin, models.Model):
    slideshow_playlist = models.ForeignKey(
        SlideshowPlaylist, on_delete=models.CASCADE, related_name="items"
    )
    slideshow = models.ForeignKey(
        Slideshow, on_delete=models.CASCADE, related_name="slideshow_playlist_items"
    )
    position = models.IntegerField(
        validators=[MinValueValidator(1)], null=True, blank=True
    )

    class Meta:
        ordering = ["position"]

    def __str__(self):
        return f"{self.slideshow_playlist.name} - {self.slideshow.name} (Position: {self.position})"

    def clean(self):
        # Ensure interactive manage_content are not added to playlists.
        if self.slideshow and self.slideshow.mode == "interactive":
            raise ValidationError(
                _("Interactive manage_content cannot be added to playlists.")
            )

        # Ensure slideshow aspect ratio matches playlist aspect ratio
        if self.slideshow and self.slideshow_playlist:
            self.validate_aspect_ratio_match(
                self.slideshow.aspect_ratio,
                self.slideshow_playlist.aspect_ratio,
                _(
                    f"Slideshow aspect ratio ({self.slideshow.aspect_ratio}) does not match playlist aspect ratio ({self.slideshow_playlist.aspect_ratio}). Only slideshows with matching aspect ratios can be added to this playlist."
                ),
            )

        super().clean()

    def save(self, *args, **kwargs):
        # Call full_clean to ensure our custom validation is run.
        self.full_clean()

        with transaction.atomic():
            # If no position is specified, automatically set the next available position.
            if self.position is None:
                # Lock the playlist to prevent concurrent additions
                _ = SlideshowPlaylist.objects.select_for_update().get(
                    pk=self.slideshow_playlist_id
                )
                max_position = (
                    SlideshowPlaylistItem.objects.filter(
                        slideshow_playlist=self.slideshow_playlist
                    ).aggregate(models.Max("position"))["position__max"]
                    or 0
                )
                self.position = max_position + 1
            super().save(*args, **kwargs)

        # Touch the parent playlist's updated_at so changes to items are reflected
        try:
            SlideshowPlaylist.objects.filter(pk=self.slideshow_playlist_id).update(
                updated_at=timezone.now()
            )
        except Exception:
            # Don't let failures here stop normal save
            pass

    def delete(self, *args, **kwargs):
        playlist_id = self.slideshow_playlist_id
        super().delete(*args, **kwargs)
        try:
            if playlist_id:
                SlideshowPlaylist.objects.filter(pk=playlist_id).update(
                    updated_at=timezone.now()
                )
        except Exception:
            pass


###############################################################################
# Screens
###############################################################################


class DisplayWebsiteGroup(AspectRatioValidatorMixin, models.Model):
    name = models.CharField(max_length=255)
    # Required: a group is always created under a branch (the only creation path
    # is DisplayWebsiteGroupAPIView.post, which saves it with the branch from the
    # URL), and everything that reads a group treats its branch as present --
    # permission checks pass group.branch straight to user_can_access_branch, and
    # the branch-wide emergency all-clear selects groups by branch.
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        related_name="display_website_groups",
    )
    default_slideshow = models.ForeignKey(
        Slideshow,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="default_slideshow_groups",
    )
    default_playlist = models.ForeignKey(
        SlideshowPlaylist,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="default_playlist_groups",
    )
    # Wayfinding is only supported as default content, never in schedules.
    # PROTECT: a system can't be deleted while a group shows it.
    default_wayfinding_system = models.ForeignKey(
        "WayfindingSystem",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="default_wayfinding_groups",
    )

    # Aspect ratio for this display group - only displays with matching aspect ratios can be added
    aspect_ratio = models.CharField(
        max_length=10,
        default="16:9",
        help_text='The aspect ratio for this display group, e.g. "16:9", "4:3", "9:16". Only displays with matching aspect ratios can be added to this group.',
    )

    def clean(self):
        # Ensure exactly one is set
        default_contents = [
            self.default_slideshow,
            self.default_playlist,
            self.default_wayfinding_system,
        ]
        if sum(content is not None for content in default_contents) != 1:
            raise ValidationError(
                "Exactly one of default_slideshow, default_playlist or "
                "default_wayfinding_system must be set."
            )

        # Scheduled content on a wayfinding group is override only, so a group
        # can't switch to wayfinding while combined schedules would silently
        # change meaning.
        if (
            self.default_wayfinding_system is not None
            and self.branch_id is not None
            and self.default_wayfinding_system.branch_id != self.branch_id
        ):
            raise ValidationError(
                "The wayfinding system must belong to the same branch as the group."
            )

        if self.default_wayfinding_system is not None and self.pk:
            combined = combined_scheduled_content_descriptions(self)
            if combined:
                raise ValidationError(
                    "Wayfinding can't be combined with other content. Switch "
                    "these scheduled entries to override first: " + "; ".join(combined)
                )

        # Validate aspect ratio compatibility with default content
        if self.default_slideshow:
            self.validate_aspect_ratio_match(
                self.default_slideshow.aspect_ratio,
                self.aspect_ratio,
                f"Default slideshow aspect ratio ({self.default_slideshow.aspect_ratio}) does not match group aspect ratio ({self.aspect_ratio}).",
            )

        if self.default_playlist:
            self.validate_aspect_ratio_match(
                self.default_playlist.aspect_ratio,
                self.aspect_ratio,
                f"Default playlist aspect ratio ({self.default_playlist.aspect_ratio}) does not match group aspect ratio ({self.aspect_ratio}).",
            )

    def save(self, *args, **kwargs):
        self.clean()  # Validate before saving
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class DisplayWebsite(AspectRatioValidatorMixin, models.Model):
    name = models.CharField(max_length=255)
    # Optional UID provided by external management systems to uniquely
    # identify a screen across hostname changes. Not required.
    uid = models.CharField(max_length=64, null=True, blank=True, db_index=True)
    display_website_group = models.ForeignKey(
        DisplayWebsiteGroup,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="display_websites",
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="display_websites",
    )

    # Aspect ratio for this screen/display
    aspect_ratio = models.CharField(
        max_length=10,
        default="16:9",
        help_text='The aspect ratio for this display screen, e.g. "16:9", "4:3", "9:16"',
    )

    def clean(self):
        # Validate that the display's aspect ratio matches the group's aspect ratio
        if self.display_website_group:
            self.validate_aspect_ratio_match(
                self.aspect_ratio,
                self.display_website_group.aspect_ratio,
                f"Display aspect ratio ({self.aspect_ratio}) does not match group aspect ratio ({self.display_website_group.aspect_ratio}). Only displays with matching aspect ratios can be added to this group.",
            )

        # Ensure uid is globally unique within the same organisation
        if self.uid:
            org = None
            if getattr(self.branch, "suborganisation", None):
                org = getattr(self.branch.suborganisation, "organisation", None)
            # If we have an organisation, search for same uid within that organisation
            if org:
                if (
                    DisplayWebsite.objects.filter(
                        uid=self.uid, branch__suborganisation__organisation=org
                    )
                    .exclude(pk=self.pk)
                    .exists()
                ):
                    raise ValidationError(
                        f"UID '{self.uid}' must be unique within the same organisation."
                    )
        super().clean()

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    class Meta:
        # Preserve name uniqueness within a branch. Additionally allow
        # lookups by uid within a branch. uid itself is optional so we do
        # not enforce uniqueness across null uids at the DB level here.
        unique_together = (("name", "branch"),)

    def __str__(self):
        return self.name


###############################################################################
# Scheduling
###############################################################################


def combined_scheduled_content_descriptions(group):
    """Human-readable list of the group's schedules that combine with default."""
    descriptions = []
    for scheduled in ScheduledContent.objects.filter(
        display_website_group=group, combine_with_default=True
    ).select_related("slideshow", "playlist"):
        descriptions.append(str(scheduled))
    for recurring in RecurringScheduledContent.objects.filter(
        display_website_group=group, combine_with_default=True
    ).select_related("slideshow", "playlist"):
        descriptions.append(str(recurring))
    return descriptions


class ContentValidationMixin:
    """Mixin to validate content selection and aspect ratios."""

    def clean_wayfinding_override(self):
        """Scheduled content on a wayfinding group must replace it, not combine."""
        group = self.display_website_group
        if (
            self.combine_with_default
            and group is not None
            and group.default_wayfinding_system_id is not None
        ):
            raise ValidationError(
                {
                    "combine_with_default": "Wayfinding can't be combined with "
                    "other content."
                }
            )

    def clean_content_and_ratios(self):
        # 1. Validate exactly one content source
        if (self.slideshow is None and self.playlist is None) or (
            self.slideshow is not None and self.playlist is not None
        ):
            raise ValidationError("Exactly one of slideshow or playlist must be set.")

        # 2. Validate Aspect Ratios
        if self.display_website_group:
            group_ratio = self.display_website_group.aspect_ratio

            if self.slideshow and self.slideshow.aspect_ratio != group_ratio:
                raise ValidationError(
                    f"Slideshow aspect ratio ({self.slideshow.aspect_ratio}) "
                    f"does not match group ({group_ratio})."
                )

            if self.playlist and self.playlist.aspect_ratio != group_ratio:
                raise ValidationError(
                    f"Playlist aspect ratio ({self.playlist.aspect_ratio}) "
                    f"does not match group ({group_ratio})."
                )


class ScheduledContent(ContentValidationMixin, models.Model):
    start_time = models.DateTimeField(null=True, blank=True)
    end_time = models.DateTimeField(null=True, blank=True)
    timezone = models.CharField(
        max_length=64,
        default=default_content_timezone,
        help_text="IANA timezone the start/end wall-clock times are expressed in",
    )
    combine_with_default = models.BooleanField(default=False)
    description = models.CharField(blank=True, null=True, max_length=2048)
    display_website_group = models.ForeignKey(
        DisplayWebsiteGroup, on_delete=models.CASCADE
    )
    slideshow = models.ForeignKey(
        Slideshow,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="scheduled_slideshows",
    )
    playlist = models.ForeignKey(
        SlideshowPlaylist,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="scheduled_playlists",
    )

    def clean(self):
        from .services import validate_scheduled_content

        # 1. Run Shared Validation (Content Source & Aspect Ratios)
        self.clean_content_and_ratios()
        self.clean_wayfinding_override()

        # 2. Run ScheduledContent Specific Validation
        if self.start_time is None or self.end_time is None:
            raise ValidationError(
                "Start and End times are required when scheduling content."
            )

        validate_scheduled_content(
            self.start_time,
            self.end_time,
            self.display_website_group,
            self.combine_with_default,
            instance_id=self.pk,
        )

        super().clean()

    def save(self, *args, **kwargs):
        self.full_clean()  # Validate before saving
        super().save(*args, **kwargs)

    def __str__(self):
        content = self.slideshow if self.slideshow is not None else self.playlist
        return f"Scheduled Content for {content}"


class RecurringScheduledContent(ContentValidationMixin, models.Model):
    """
    Model for recurring scheduled content that repeats weekly on specific days
    """

    WEEKDAY_CHOICES = [
        (0, "Monday"),
        (1, "Tuesday"),
        (2, "Wednesday"),
        (3, "Thursday"),
        (4, "Friday"),
        (5, "Saturday"),
        (6, "Sunday"),
    ]

    weekday = models.IntegerField(
        choices=WEEKDAY_CHOICES, help_text="Day of the week (0=Monday, 6=Sunday)"
    )
    start_time = models.TimeField(help_text="Start time for the recurring event")
    end_time = models.TimeField(help_text="End time for the recurring event")
    timezone = models.CharField(
        max_length=64,
        default=default_content_timezone,
        help_text="IANA timezone the weekday/start/end times are evaluated in",
    )
    combine_with_default = models.BooleanField(default=False)
    description = models.CharField(blank=True, null=True, max_length=2048)
    display_website_group = models.ForeignKey(
        DisplayWebsiteGroup, on_delete=models.CASCADE
    )
    slideshow = models.ForeignKey(
        Slideshow,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="recurring_scheduled_slideshows",
    )
    playlist = models.ForeignKey(
        SlideshowPlaylist,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="recurring_scheduled_playlists",
    )
    # Date range for when this recurring event is active
    active_from = models.DateField(
        help_text="Date from which this recurring event is active"
    )
    active_until = models.DateField(
        null=True,
        blank=True,
        help_text="Date until which this recurring event is active (leave blank for indefinite)",
    )

    def clean(self):
        from .services import validate_recurring_content

        # 1. Run Shared Validation (Content Source & Aspect Ratios)
        self.clean_content_and_ratios()
        self.clean_wayfinding_override()

        # 2. Run RecurringContent Specific Validation
        if self.start_time >= self.end_time:
            raise ValidationError("Start time must be before end time.")

        if self.active_until and self.active_from > self.active_until:
            raise ValidationError("Active from date must be before active until date.")

        validate_recurring_content(
            self.weekday,
            self.start_time,
            self.end_time,
            self.active_from,
            self.active_until,
            self.display_website_group,
            self.combine_with_default,
            self.timezone,
            instance_id=self.pk,
        )

        super().clean()

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

    def __str__(self):
        content = self.slideshow if self.slideshow is not None else self.playlist
        weekday_name = dict(self.WEEKDAY_CHOICES)[self.weekday]
        return (
            f"Recurring {content} on {weekday_name} {self.start_time}-{self.end_time}"
        )

    def get_weekday_display_name(self):
        return dict(self.WEEKDAY_CHOICES)[self.weekday]


class EmergencySlideshow(models.Model):
    """Emergency slideshow configuration per set of display groups."""

    slideshow = models.ForeignKey(
        Slideshow,
        on_delete=models.CASCADE,
        related_name="emergency_slideshows",
        help_text="Slideshow that overrides normal scheduling when active.",
    )
    display_website_groups = models.ManyToManyField(
        DisplayWebsiteGroup,
        related_name="emergency_slideshows",
        help_text="Display groups affected by this emergency slideshow.",
    )
    is_active = models.BooleanField(
        default=False,
        help_text="Whether this emergency slideshow is currently active.",
    )

    class Meta:
        verbose_name = "Emergency Slideshow"
        verbose_name_plural = "Emergency Slideshows"

    def __str__(self):
        return f"Emergency Slideshow: {self.slideshow.name}"

    @staticmethod
    def lock_display_groups(group_ids):
        """Take the display-group locks that guard emergency activation.

        Every write path that goes on to call `deactivate_conflicting()` must
        call this first, inside the same transaction and *before* writing its own
        EmergencySlideshow row. The takeover writes other emergencies' rows while
        holding these group locks, so a request that wrote its own row first
        would sit on a row the other request needs while waiting for a group the
        other request holds -- two saves of active emergencies on a shared group
        deadlock instead of queueing. Locking the groups up front turns that into
        a plain wait.

        The groups are locked in primary key order so overlapping claims cannot
        deadlock against each other either.
        """
        group_ids = list(group_ids)
        if not group_ids:
            return
        list(
            DisplayWebsiteGroup.objects.select_for_update()
            .filter(pk__in=group_ids)
            .order_by("pk")
        )

    def deactivate_conflicting(self):
        """Enforce one active emergency slideshow per display group.

        A group can only ever show one emergency slideshow (screens read the
        single winner in GetActiveContentAPIView), so activating one takes over
        from whatever was already active on the groups it covers. Call this
        after saving an active instance, inside the same transaction as that
        save; the superseded rows are deactivated and returned so callers can
        report what was taken over.

        Must run in a transaction, and behind `lock_display_groups()`: the group
        locks are what make two activations racing for the same group queue up
        instead of each reading the other as active and switching it off, which
        would leave the group with no active emergency at all.
        """
        if not self.is_active or self.pk is None:
            return []

        group_ids = list(self.display_website_groups.values_list("pk", flat=True))
        if not group_ids:
            return []

        self.lock_display_groups(group_ids)

        superseded = list(
            EmergencySlideshow.objects.filter(
                is_active=True,
                display_website_groups__in=group_ids,
            )
            .exclude(pk=self.pk)
            .select_related("slideshow")
            .prefetch_related("display_website_groups")
            .distinct()
            # Primary key order so that two takeovers claiming different groups
            # write any emergency they both supersede in the same order.
            .order_by("pk")
        )
        # Saved one row at a time on purpose: `QuerySet.update()` sends no
        # signals, and app.signals.notify_express_of_change is what tells the
        # screens (and other admins' pages) over SSE that these emergencies
        # stopped. A bulk update would switch them off silently and leave the
        # superseded slideshow on screen until the next poll.
        for other in superseded:
            other.is_active = False
            other.save(update_fields=["is_active"])
        return superseded


###############################################################################
# Documents
###############################################################################


class Document(models.Model):
    class FileType(models.TextChoices):
        PDF = "pdf"
        PNG = "png"
        JPEG = "jpeg"
        SVG = "svg"
        GIF = "gif"
        MP4 = "mp4"
        WEBP = "WebP"
        WEBM = "WebM"
        OTHER = "Other"

    class ProcessingStatus(models.TextChoices):
        PENDING = "PENDING", _("Pending")
        PROCESSING = "PROCESSING", _("Processing")
        COMPLETED = "COMPLETED", _("Completed")
        FAILED = "FAILED", _("Failed")

    VALID_EXTENSIONS = {
        ".pdf": FileType.PDF,
        ".png": FileType.PNG,
        ".jpeg": FileType.JPEG,
        ".jpg": FileType.JPEG,  # Use same as jpeg
        ".svg": FileType.SVG,
        ".gif": FileType.GIF,
        ".mp4": FileType.MP4,
        ".webp": FileType.WEBP,
        ".webm": FileType.WEBM,
    }

    file_type = models.CharField(
        max_length=10, choices=FileType.choices, editable=False, default=FileType.OTHER
    )
    processing_status = models.CharField(
        max_length=20,
        choices=ProcessingStatus.choices,
        default=ProcessingStatus.COMPLETED,
        help_text=_("Status of background processing (e.g. PDF conversion)."),
    )

    # Postgres can't store NUL characters; reject them in full_clean() rather
    # than failing on INSERT, after the file is already in storage.
    title = models.CharField(
        max_length=255, validators=[ProhibitNullCharactersValidator()]
    )
    file = models.FileField(upload_to="uploads/", max_length=255)
    uploaded_at = models.DateTimeField(auto_now_add=True)
    tags = models.ManyToManyField(Tag, blank=True)
    category = models.ForeignKey(
        Category, blank=True, null=True, on_delete=models.SET_NULL
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        related_name="documents",
        null=True,
        blank=True,
    )

    class Meta:
        ordering = ["-uploaded_at"]

    def clean(self):
        # Ensure uploaded file has a valid extension
        ext = os.path.splitext(self.file.name)[1].lower()
        if ext not in self.VALID_EXTENSIONS:
            raise ValidationError({"error": f"Unsupported file type: {ext}"})
        return ext

    def save(self, *args, **kwargs):
        # 1. Validation and Setup
        ext = self.clean()  # Returns extension, raises ValidationError if invalid
        detected_type = self.VALID_EXTENSIONS[ext]
        self.file_type = detected_type

        # 2. Skip processing if this is an update and file hasn't changed
        if self.pk:
            try:
                orig = Document.objects.get(pk=self.pk)
                if orig.file == self.file:
                    # Keep original type if exists, else update it
                    self.file_type = orig.file_type or detected_type
                    return super().save(*args, **kwargs)
            except Document.DoesNotExist:
                pass  # Proceed as new object

        # 3. Hash the new file's name so different files never share a name.
        # The stored name is upload_to + this name, and must fit the column.
        file_field = self._meta.get_field("file")
        self.file.name = create_hashed_filename(
            self.file.name,
            generate_content_hash(self.file),
            max_length=file_field.max_length - len(file_field.upload_to),
        )

        # 4. PDFs wait for background conversion to a PNG thumbnail; all
        # other files are completed immediately.
        if detected_type == self.FileType.PDF:
            self.processing_status = self.ProcessingStatus.PENDING
        else:
            self.processing_status = self.ProcessingStatus.COMPLETED

        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        # Several Document rows can point at the same stored object: uploading
        # the same image twice (identical bytes + name) yields an identical
        # hashed filename that the storage backend de-duplicates, so both rows
        # share one physical file. Only remove that file once no *other*
        # Document still references it — otherwise deleting one row would
        # orphan the others (DB entry intact, underlying file gone).
        shared_file = None
        if self.file:
            file_name = self.file.name
            others_reference_file = (
                Document.objects.filter(file=file_name).exclude(pk=self.pk).exists()
            )
            if not others_reference_file:
                shared_file = self.file

        if shared_file:
            shared_file.delete(save=False)
        super().delete(*args, **kwargs)


###############################################################################
# Assets
###############################################################################


class CustomColor(models.Model):
    organisation = models.ForeignKey(Organisation, on_delete=models.CASCADE)
    name = models.CharField(max_length=100)
    hex_value = models.CharField(max_length=7)  # e.g., '#RRGGBB'
    type = models.CharField(
        max_length=50,
        choices=[
            ("primary", "Primary"),
            ("secondary", "Secondary"),
            ("accent", "Accent"),
            ("background", "Background"),
            ("text", "Text"),
        ],
    )
    position = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        unique_together = (
            "organisation",
            "name",
        )  # Ensure unique names within an organisation
        ordering = ["organisation", "position", "name"]

    def __str__(self):
        return f"{self.organisation.name} - {self.type}: {self.name} ({self.hex_value})"

    def save(self, *args, **kwargs):
        with transaction.atomic():
            if self.position in (None, 0) and self.organisation_id:
                # Lock the organisation
                _ = Organisation.objects.select_for_update().get(
                    pk=self.organisation_id
                )
                max_position = (
                    CustomColor.objects.filter(organisation=self.organisation)
                    .exclude(pk=self.pk)
                    .aggregate(models.Max("position"))["position__max"]
                    or 0
                )
                self.position = max_position + 1
            super().save(*args, **kwargs)


class CustomFont(models.Model):
    """
    Represents a custom font linked to an Organisation.

    Slides never store `name`: they reference the font by `css_family`, the
    CSS family its @font-face is registered under, so renaming a font is a
    change to this row alone.
    """

    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, related_name="custom_fonts"
    )
    name = models.CharField(
        max_length=100,
        help_text=_("Display name of the font (e.g., 'Roboto Slab')"),
    )
    uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    font_url = models.URLField(
        max_length=500, help_text=_("URL to the font file (e.g., WOFF2, TTF)")
    )
    position = models.PositiveIntegerField(null=True, blank=True)

    def __str__(self):
        return f"{self.name} ({self.organisation.name})"

    class Meta:
        verbose_name = _("Custom Font")
        verbose_name_plural = _("Custom Fonts")
        unique_together = (
            "organisation",
            "name",
        )  # Ensure unique font names per organisation
        ordering = ["organisation", "position", "name"]

    @property
    def css_family(self):
        """The family name slides store and the frontend registers the font as.

        Prefixed so it can't be mistaken for a global or system font name, which
        slides store as-is, and so it is a valid unquoted CSS identifier (a bare
        UUID may start with a digit). Keep the prefix in sync with
        FONT_FAMILY_PREFIX in migration 0081.
        """
        return f"osf-{self.uuid}"

    def save(self, *args, **kwargs):
        with transaction.atomic():
            if self.position in (None, 0) and self.organisation_id:
                # Lock the organisation
                _ = Organisation.objects.select_for_update().get(
                    pk=self.organisation_id
                )
                max_position = (
                    CustomFont.objects.filter(organisation=self.organisation)
                    .exclude(pk=self.pk)
                    .aggregate(models.Max("position"))["position__max"]
                    or 0
                )
                self.position = max_position + 1
            super().save(*args, **kwargs)


class TextFormattingSettings(models.Model):
    organisation = models.OneToOneField(
        Organisation,
        on_delete=models.CASCADE,
        related_name="text_formatting_settings",
    )
    allow_bold = models.BooleanField(default=True)
    allow_italic = models.BooleanField(default=True)
    allow_underline = models.BooleanField(default=True)

    def __str__(self):
        return f"Text formatting settings for {self.organisation.name}"


###############################################################################
# Auth
###############################################################################


class SlideshowPlayerAPIKey(models.Model):
    branch = models.OneToOneField(
        "Branch",
        on_delete=models.CASCADE,
        related_name="api_key",
        help_text="This API key is automatically tied to the branch.",
    )
    key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.branch} - {self.key}"


###############################################################################
# Integrations
###############################################################################


class OrganisationAPIAccess(models.Model):
    class ApiService(models.TextChoices):
        WINKAS = "winkas", "WinKAS"
        KMD = "kmd", "KMD"

    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, related_name="api_access"
    )
    api_name = models.CharField(
        max_length=20,
        choices=ApiService.choices,
        help_text="The external API this organisation has access to",
    )
    is_active = models.BooleanField(
        default=True, help_text="Whether this API access is currently active"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("organisation", "api_name")
        verbose_name = "Organisation API Access"
        verbose_name_plural = "Organisation API Access"

    def __str__(self):
        status = "Active" if self.is_active else "Inactive"
        return f"{self.organisation.name} - {self.get_api_name_display()} ({status})"


class RegisteredSlideTypes(models.Model):
    """
    Grants an organisation access to a *restricted* slide type.

    Only slide types backed by a closed integration (WinKAS, KMD,
    Frontdesk) need a row here - every other slide type is available to
    every organisation without any registration. See RESTRICTED_SLIDE_TYPES.
    """

    class SlideType(models.IntegerChoices):
        DDF_EVENTS_API = 1, "DDF Events API"
        NEWSFEED_IMAGE = 3, "Newsfeed with Image"
        DREAMBROKER = 4, "Dreambroker"
        NEWSTICKER = 5, "Newsticker"
        CLOCK = 7, "Clock"
        DR_STREAMS = 8, "DR Streams"
        KMD_FORENING = 9, "KMD Foreningsportalen"
        FRONTDESK = 10, "Frontdesk LTK Borgerservice"
        WINKAS = 11, "WinKAS"
        DATE = 12, "Date"
        DDF_OPENING_HOURS = 13, "DDF Opening hours"
        DDF_EVENTS_ROLLING = 14, "DDF Events Rolling"
        CALENDAR_EVENTS = 15, "Calendar Events"
        COUNTDOWN = 16, "Countdown"

    # Slide types that talk to a closed integration and therefore have to be
    # granted per organisation. Everything else is open to all organisations.
    RESTRICTED_SLIDE_TYPES = frozenset(
        {
            SlideType.KMD_FORENING,
            SlideType.FRONTDESK,
            SlideType.WINKAS,
        }
    )

    @classmethod
    def open_slide_types(cls):
        """Slide types every organisation may use without a registration."""
        return [
            choice
            for choice in cls.SlideType
            if choice not in cls.RESTRICTED_SLIDE_TYPES
        ]

    @classmethod
    def restricted_slide_types(cls):
        """Slide types that require a registration to be usable."""
        return [
            choice for choice in cls.SlideType if choice in cls.RESTRICTED_SLIDE_TYPES
        ]

    @classmethod
    def granted_slide_types(cls, organisation):
        """Restricted slide types this organisation has been granted."""
        granted = set(
            cls.objects.filter(
                organisation=organisation,
                slide_type_id__in=[int(c) for c in cls.RESTRICTED_SLIDE_TYPES],
            ).values_list("slide_type_id", flat=True)
        )
        return [choice for choice in cls.restricted_slide_types() if choice in granted]

    @classmethod
    def allowed_slide_types(cls, organisation):
        """Every slide type this organisation may use, ordered by id."""
        allowed = cls.open_slide_types() + cls.granted_slide_types(organisation)
        return sorted(allowed, key=int)

    organisation = models.ForeignKey(
        Organisation, on_delete=models.CASCADE, related_name="registered_slide_types"
    )

    slide_type_id = models.IntegerField(
        choices=SlideType.choices,
        help_text=(
            "Restricted slide type to grant this organisation. Open slide "
            "types do not need a registration."
        ),
    )

    name = models.CharField(
        blank=True,
        null=True,
        max_length=255,
        help_text="Human-readable name for this slide type (auto-populated from choices if not provided)",
    )
    description = models.TextField(
        blank=True, null=True, help_text="Optional description of this slide type"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["slide_type_id"]
        unique_together = ["organisation", "slide_type_id"]
        verbose_name = "Registered Slide Type"
        verbose_name_plural = "Registered Slide Types"

    def save(self, *args, **kwargs):
        # Auto-populate name from choices if not provided
        if not self.name:
            self.name = self.get_slide_type_id_display()
        super().save(*args, **kwargs)

    def __str__(self):
        display_name = self.name or self.get_slide_type_id_display()
        return f"{self.organisation.name} - {display_name} (ID: {self.slide_type_id})"


###############################################################################
# Wayfinding
###############################################################################

# Languages the wayfinding display UI supports (UI strings + on-screen keyboard
# layout + search normalisation). Adding one is a data task: translations and a
# keyboard layout on the frontend, then the code here.
WAYFINDING_LANGUAGES = ("da", "en")

# Coordinates are normalized to the map image: (0, 0) top-left, (1, 1)
# bottom-right.
NORMALIZED_COORDINATE_VALIDATORS = [MinValueValidator(0.0), MaxValueValidator(1.0)]
ROTATION_VALIDATORS = [MaxValueValidator(359)]


class WayfindingMarker(models.TextChoices):
    """How a place shows on the display's map."""

    PIN = "pin", _("Pin")
    TEXT = "text", _("Text")
    NONE = "none", _("Nothing")


def default_wayfinding_languages():
    return ["da"]


class WayfindingSystem(models.Model):
    """A set of maps (floors, outdoor areas) sharing one routing graph."""

    branch = models.ForeignKey(
        Branch, on_delete=models.CASCADE, related_name="wayfinding_systems"
    )
    name = models.CharField(max_length=255)
    # Display appearance: title, panel_side, map_dim, colors (custom color
    # ids per role), font (css_family), idle_timeout. See
    # app.wayfinding.settings for the defaults and validation.
    display_settings = models.JSONField(default=dict, blank=True)
    # A real FK (not inside display_settings) so document usage checks find it.
    logo = models.ForeignKey(
        Document,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    default_language = models.CharField(max_length=8, default="da")
    languages = models.JSONField(default=default_wayfinding_languages, blank=True)
    # IANA timezone the opening hours are expressed in.
    timezone = models.CharField(max_length=64, default=default_content_timezone)
    # Weekly opening hours for POIs whose hours_mode is "building":
    # {"mon": [["10:00", "20:00"]], ..., "sun": []}. [] means closed; an
    # interval whose end is <= its start crosses midnight.
    building_hours = models.JSONField(default=dict, blank=True)
    # Precomputed screen -> POI route options, rebuilt on every save. See
    # app.wayfinding.routing.compute_routes for the format.
    routes = models.JSONField(default=dict, blank=True)
    # Number of validation problems found on the last save (list badge).
    issue_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = (("branch", "name"),)
        ordering = ["name"]

    def __str__(self):
        return self.name

    def clean(self):
        if self.default_language not in WAYFINDING_LANGUAGES:
            raise ValidationError(
                {"default_language": f"Unsupported language: {self.default_language}"}
            )
        languages = self.languages or []
        unsupported = [lang for lang in languages if lang not in WAYFINDING_LANGUAGES]
        if unsupported:
            raise ValidationError(
                {"languages": f"Unsupported languages: {', '.join(unsupported)}"}
            )
        if self.default_language not in languages:
            raise ValidationError(
                {"languages": "The default language must be enabled."}
            )


class WayfindingMap(models.Model):
    """One uploaded image: a floor of a building, or an outdoor area."""

    class Kind(models.TextChoices):
        INDOOR = "indoor", _("Indoor")
        OUTDOOR = "outdoor", _("Outdoor")

    system = models.ForeignKey(
        WayfindingSystem, on_delete=models.CASCADE, related_name="maps"
    )
    name = models.CharField(max_length=255)
    image = models.ForeignKey(
        Document, on_delete=models.PROTECT, related_name="wayfinding_maps"
    )
    # Downscaled copy of the image for the player (long edge capped), and the
    # intrinsic size of the image. The size makes distances aspect-correct.
    display_image = models.FileField(
        upload_to="wayfinding/", max_length=255, null=True, blank=True
    )
    image_width = models.PositiveIntegerField(default=0)
    image_height = models.PositiveIntegerField(default=0)
    level = models.SmallIntegerField(default=0)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.INDOOR)
    building = models.CharField(max_length=255, blank=True)
    # Metres per unit of image width; null = uncalibrated.
    metres_per_width = models.FloatField(
        null=True, blank=True, validators=[MinValueValidator(0.0)]
    )
    # Rotation offset relative to the system's reference map (the first map
    # added), degrees clockwise. Always 0 for the reference map.
    rotation = models.PositiveSmallIntegerField(
        default=0, validators=ROTATION_VALIDATORS
    )
    # {"nodes": [{"id": "n1", "x": 0.12, "y": 0.40}],
    #  "edges": [{"id": "e1", "a": "n1", "b": "n2"}]}
    walkways = models.JSONField(default=dict, blank=True)
    # How places on this map show on the display, unless a place says
    # otherwise. "none" suits images that already name every shop.
    poi_marker = models.CharField(
        max_length=8,
        choices=WayfindingMarker.choices,
        default=WayfindingMarker.PIN,
    )

    class Meta:
        unique_together = (("system", "name"),)
        ordering = ["building", "level", "id"]

    def __str__(self):
        return f"{self.system.name} / {self.name}"


class WayfindingScreen(models.Model):
    """A pin on a map that stands for a physical screen."""

    map = models.ForeignKey(
        WayfindingMap, on_delete=models.CASCADE, related_name="screens"
    )
    name = models.CharField(max_length=255)
    x = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)
    y = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)
    # The direction the viewer faces, degrees clockwise relative to the image.
    rotation = models.PositiveSmallIntegerField(
        default=0, validators=ROTATION_VALIDATORS
    )
    # The point-of-view link: the display that stands at this marker. Edited
    # from the editor and from the display group UI. Unique per system
    # (validated in app.wayfinding.services, since it spans maps).
    display = models.ForeignKey(
        DisplayWebsite,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="wayfinding_screens",
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class WayfindingCategory(models.Model):
    system = models.ForeignKey(
        WayfindingSystem, on_delete=models.CASCADE, related_name="categories"
    )
    name = models.CharField(max_length=100)
    icon = models.CharField(max_length=64, blank=True)
    color = models.CharField(max_length=7, default="#486373")
    # Amenities are quick buttons on the display that route to the nearest POI.
    is_amenity = models.BooleanField(default=False)
    position = models.PositiveIntegerField(default=0)
    # {"en": {"name": "..."}}; the default language lives in the normal fields.
    translations = models.JSONField(default=dict, blank=True)

    class Meta:
        unique_together = (("system", "name"),)
        ordering = ["position", "name"]

    def __str__(self):
        return self.name


class WayfindingPOI(models.Model):
    class HoursMode(models.TextChoices):
        BUILDING = "building", _("Same as building")
        OWN = "own", _("Own hours")
        ALWAYS_OPEN = "always_open", _("Always open")
        NONE = "none", _("No hours")

    map = models.ForeignKey(
        WayfindingMap, on_delete=models.CASCADE, related_name="pois"
    )
    name = models.CharField(max_length=255)
    x = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)
    y = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)
    # The direction the entrance faces, degrees clockwise relative to the
    # image. Routes join the first walkway in that direction; null = the
    # nearest walkway.
    entrance_direction = models.PositiveSmallIntegerField(
        null=True, blank=True, validators=ROTATION_VALIDATORS
    )
    # The place's shape on the map, [{"x", "y"}, ...] (normalized), drawn on
    # the display when it's selected. [] = no shape.
    outline = models.JSONField(default=list, blank=True)
    # Entrances, [{"x", "y"}, ...] (normalized). With any, routes go to the
    # nearest entrance instead of the pin, and entrance_direction is unused.
    doors = models.JSONField(default=list, blank=True)
    # How the place shows on the display's map; blank = the map's default.
    marker = models.CharField(
        max_length=8, choices=WayfindingMarker.choices, blank=True
    )
    # RESTRICT, not PROTECT: a category in use can't be deleted on its own,
    # but deleting the whole system takes its POIs and categories together.
    category = models.ForeignKey(
        WayfindingCategory, on_delete=models.RESTRICT, related_name="pois"
    )
    # Blank = use the category's icon.
    icon = models.CharField(max_length=64, blank=True)
    logo = models.ForeignKey(
        Document,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="wayfinding_poi_logos",
    )
    description = models.CharField(max_length=255, blank=True)
    hours_mode = models.CharField(
        max_length=16, choices=HoursMode.choices, default=HoursMode.BUILDING
    )
    # Weekly schedule, same format as WayfindingSystem.building_hours. Only
    # used when hours_mode is "own".
    opening_hours = models.JSONField(default=dict, blank=True)
    opening_hours_note = models.CharField(max_length=255, blank=True)
    keywords = models.CharField(max_length=500, blank=True)
    # {"en": {"name", "description", "opening_hours_note", "keywords"}};
    # missing fields fall back to the default language.
    translations = models.JSONField(default=dict, blank=True)

    class Meta:
        unique_together = (("map", "name"),)
        ordering = ["name"]

    def __str__(self):
        return self.name


class WayfindingHoursException(models.Model):
    """Closed days or special hours, entered once and applied to many POIs."""

    system = models.ForeignKey(
        WayfindingSystem, on_delete=models.CASCADE, related_name="hours_exceptions"
    )
    date_from = models.DateField()
    date_to = models.DateField()  # inclusive
    # [] = closed; otherwise [["10:00", "14:00"], ...] on every day in range.
    intervals = models.JSONField(default=list, blank=True)
    label = models.CharField(max_length=100, blank=True)
    translations = models.JSONField(default=dict, blank=True)
    applies_to_building_hours = models.BooleanField(default=False)
    pois = models.ManyToManyField(
        WayfindingPOI, blank=True, related_name="hours_exceptions"
    )

    class Meta:
        ordering = ["date_from", "id"]

    def __str__(self):
        return f"{self.label or 'Exception'} {self.date_from}–{self.date_to}"

    def clean(self):
        if self.date_to and self.date_from and self.date_to < self.date_from:
            raise ValidationError(
                {"date_to": "The end date must not be before the start date."}
            )


class FloorConnector(models.Model):
    """A way of moving between maps: stairs, elevator, escalator, ramp, exit."""

    class Type(models.TextChoices):
        ELEVATOR = "elevator", _("Elevator")
        STAIRS = "stairs", _("Stairs")
        ESCALATOR = "escalator", _("Escalator")
        RAMP = "ramp", _("Ramp")
        EXIT = "exit", _("Exit / entrance")

    class Direction(models.TextChoices):
        BOTH = "both", _("Both ways")
        UP_ONLY = "up_only", _("Up only")
        DOWN_ONLY = "down_only", _("Down only")

    system = models.ForeignKey(
        WayfindingSystem, on_delete=models.CASCADE, related_name="floor_connectors"
    )
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=16, choices=Type.choices)
    direction = models.CharField(
        max_length=16, choices=Direction.choices, default=Direction.BOTH
    )
    # Prefilled from the type's defaults (app.wayfinding.routing.CONNECTOR_DEFAULTS)
    # and editable per connector. Costs are "equivalent walking metres".
    base_cost = models.FloatField(default=0, validators=[MinValueValidator(0.0)])
    cost_per_level = models.FloatField(default=0, validators=[MinValueValidator(0.0)])
    step_free = models.BooleanField(default=False)

    class Meta:
        unique_together = (("system", "name"),)
        ordering = ["name"]

    def __str__(self):
        return self.name


class FloorConnectorStop(models.Model):
    connector = models.ForeignKey(
        FloorConnector, on_delete=models.CASCADE, related_name="stops"
    )
    map = models.ForeignKey(
        WayfindingMap, on_delete=models.CASCADE, related_name="connector_stops"
    )
    x = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)
    y = models.FloatField(validators=NORMALIZED_COORDINATE_VALIDATORS)

    class Meta:
        unique_together = (("connector", "map"),)

    def __str__(self):
        return f"{self.connector.name} @ {self.map.name}"


class SlideshowWayfindingSystem(models.Model):
    """Through model for Slideshow.wayfinding_systems.

    PROTECT on the system side: a system used by a published slideshow can't
    be deleted.
    """

    slideshow = models.ForeignKey(Slideshow, on_delete=models.CASCADE)
    wayfinding_system = models.ForeignKey(WayfindingSystem, on_delete=models.PROTECT)

    class Meta:
        unique_together = (("slideshow", "wayfinding_system"),)
