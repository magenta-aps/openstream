"""Serializers for content objects such as categories, slideshows, and playlists."""

import base64
import binascii

from rest_framework import serializers

from app.models import (
    Category,
    GlobalSlideTemplate,
    Organisation,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SlideshowVersion,
    SlideTemplate,
    SubOrganisation,
    Tag,
    TaxonomyDomain,
)
from app.validation import (
    normalize_name,
    sanitize_slide_elements,
    sanitize_slideshow_data,
)

from .organisation import OrganisationSerializer, SubOrganisationSerializer


def _validate_unique_in_scope(model, instance, attrs):
    """Enforce name uniqueness within the correct scope for Tag/Category.

    Organisation-level rows (suborganisation is null) are unique per
    (name, organisation, domain); suborganisation-level rows are unique per
    (name, suborganisation, domain). Mirrors the model's partial constraints
    so the client gets a clean validation error instead of an IntegrityError.
    """

    def current(field):
        if field in attrs:
            return attrs[field]
        return getattr(instance, field, None)

    name = current("name")
    domain = current("domain")
    suborganisation = current("suborganisation")
    organisation = current("organisation")

    queryset = model.objects.filter(name=name, domain=domain)
    if suborganisation is not None:
        queryset = queryset.filter(suborganisation=suborganisation)
    else:
        queryset = queryset.filter(
            organisation=organisation, suborganisation__isnull=True
        )
    if instance is not None:
        queryset = queryset.exclude(pk=instance.pk)

    if queryset.exists():
        raise serializers.ValidationError({"name": "unique_in_scope"})
    return attrs


class NormalizedNameMixin:
    """Strip invisible characters from `name` on the way in.

    Mixed into every serializer that writes a user-supplied name rather than
    applied once, because there is no shared base class to hang it on -- each
    of these subclasses ModelSerializer directly. Put it first in the bases so
    validate_name runs regardless of what the serializer itself defines.

    The client is not the right place for this on its own: the same names are
    written by the public API and the Django admin, and the content-engine
    title rename feeds its input from the rendered (hyphenated) title, so a
    per-page guard would have to be repeated on every page that can rename
    anything and would still miss the non-browser writers.
    """

    def validate_name(self, value):
        return normalize_name(value)


class CategorySerializer(serializers.ModelSerializer):
    organisation = OrganisationSerializer(read_only=True)
    organisation_id = serializers.PrimaryKeyRelatedField(
        source="organisation",
        queryset=Organisation.objects.all(),
        write_only=True,
        required=False,
    )
    suborganisation = serializers.PrimaryKeyRelatedField(read_only=True)
    suborganisation_id = serializers.PrimaryKeyRelatedField(
        source="suborganisation",
        queryset=SubOrganisation.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Category
        fields = [
            "id",
            "name",
            "organisation",
            "organisation_id",
            "suborganisation",
            "suborganisation_id",
            "domain",
        ]
        # Uniqueness is enforced by validate() below (scope-aware); disable
        # DRF's auto-generated UniqueTogetherValidators, which would otherwise
        # mark suborganisation_id required for the partial constraints.
        validators = []

    def validate(self, attrs):
        return _validate_unique_in_scope(Category, self.instance, attrs)

    def to_representation(self, instance):
        """Customize the output representation."""
        ret = super().to_representation(instance)
        if "organisation" in ret and self.context.get("simple_response", False):
            ret.pop("organisation")
        return ret


class TagSerializer(serializers.ModelSerializer):
    organisation = OrganisationSerializer(read_only=True)
    organisation_id = serializers.PrimaryKeyRelatedField(
        source="organisation",
        queryset=Organisation.objects.all(),
        write_only=True,
        required=False,
    )
    suborganisation = serializers.PrimaryKeyRelatedField(read_only=True)
    suborganisation_id = serializers.PrimaryKeyRelatedField(
        source="suborganisation",
        queryset=SubOrganisation.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Tag
        fields = [
            "id",
            "name",
            "organisation",
            "organisation_id",
            "suborganisation",
            "suborganisation_id",
            "domain",
        ]
        # Uniqueness is enforced by validate() below (scope-aware); disable
        # DRF's auto-generated UniqueTogetherValidators, which would otherwise
        # mark suborganisation_id required for the partial constraints.
        validators = []

    def validate(self, attrs):
        return _validate_unique_in_scope(Tag, self.instance, attrs)

    def to_representation(self, instance):
        """Customize the output representation."""
        ret = super().to_representation(instance)
        if "organisation" in ret and self.context.get("simple_response", False):
            ret.pop("organisation")
        return ret


class SlideshowSerializer(NormalizedNameMixin, serializers.ModelSerializer):
    category = CategorySerializer(read_only=True)
    tags = TagSerializer(many=True, read_only=True)
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=Category.objects.filter(domain=TaxonomyDomain.SLIDESHOW),
        write_only=True,
        allow_null=True,
        required=False,
    )
    tag_ids = serializers.PrimaryKeyRelatedField(
        source="tags",
        queryset=Tag.objects.filter(domain=TaxonomyDomain.SLIDESHOW),
        many=True,
        write_only=True,
        required=False,
    )

    is_published = serializers.SerializerMethodField()

    class Meta:
        model = Slideshow
        fields = [
            "id",
            "name",
            "category",
            "category_id",
            "tags",
            "tag_ids",
            "mode",
            "is_emergency_slideshow",
            "branch",
            "created_by",
            "preview_width",
            "preview_height",
            "slideshow_data",
            "is_legacy",
            "aspect_ratio",
            "is_published",
        ]
        read_only_fields = ("branch", "created_by", "aspect_ratio")

    def get_fields(self):
        """The serialized fields, minus the slide deck where nothing reads it.

        `slideshow_data` holds an entire deck and dwarfs every other field on
        the model, so callers that only need a slideshow's name and id — list
        endpoints, pickers, dropdowns — pass `include_slideshow_data=False` in
        the context to leave it out.

        `published_only` drops the field for a different reason: on that fork
        `to_representation` replaces the value outright with the published
        snapshot's, so the working copy's column has no reader either way. It
        has to be dropped *here* rather than overwritten later, because a field
        left in place is one `super().to_representation()` reads on the way
        past — which is the whole cost this exists to avoid.

        Leaving the field out rather than stripping it off the finished dict
        means the attribute is never touched, so both kinds of caller can pair
        this with `.defer("slideshow_data")` and skip loading the column from
        the database too. Leave it in and that defer turns into a reload per
        row: strictly worse than not deferring at all.

        Only read paths set either flag. The write views build their serializer
        without a context, so the field stays writable.
        """
        fields = super().get_fields()

        if not self.context.get("include_slideshow_data", True) or self.context.get(
            "published_only", False
        ):
            fields.pop("slideshow_data", None)

        return fields

    def get_is_published(self, instance):
        # The FK's id lives on the slideshow row itself, so testing it answers
        # "has this ever been published?" without loading the SlideshowVersion.
        return instance.published_version_id is not None

    def validate_slideshow_data(self, value):
        # Scrub rather than reject: matches CollabPersistView, the other
        # writer of this same field, so a document behaves the same way
        # regardless of which path saved it.
        return sanitize_slideshow_data(value)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        include_slideshow_data = self.context.get("include_slideshow_data", True)

        # Screen-facing paths set published_only=True so displays render the
        # last published snapshot instead of the live working copy. The
        # screen-relevant fields are swapped for the published version's values;
        # if nothing has been published yet, no slides are emitted.
        #
        # `slideshow_data` is *added* here rather than overwritten: get_fields()
        # has already dropped it on this fork, precisely so the working copy's
        # column never has to be read. Which means this is the only writer of
        # the key, and the deck below is the only one any published_only caller
        # pays for.
        #
        # The mode and preview size come off the snapshot too, so a caller that
        # wants those without either deck can pair published_only with
        # include_slideshow_data=False and defer both columns.
        if self.context.get("published_only", False):
            version = instance.published_version
            if version is not None:
                if include_slideshow_data:
                    ret["slideshow_data"] = version.slideshow_data or {"slides": []}
                ret["mode"] = version.mode
                ret["preview_width"] = version.preview_width
                ret["preview_height"] = version.preview_height
            elif include_slideshow_data:
                ret["slideshow_data"] = {"slides": []}

        return ret


class SlideshowOverviewSerializer(serializers.ModelSerializer):
    """A slideshow as a list shows it: enough to name it and link to it.

    Lists opt in to this instead of opting out of SlideshowSerializer. That one
    carries the slide deck plus the category and tag trees, so every list that
    reused it had to remember `include_slideshow_data=False` — and forgetting
    once shipped whole decks to a dropdown. Here the fields simply do not
    exist, so a caller can `.defer()` the deck column with no serializer
    reaching back for it, and a future field added to SlideshowSerializer
    doesn't silently land in every list payload.

    Keep this minimal: add a field only when a list consumer reads it.
    """

    is_published = serializers.SerializerMethodField()

    class Meta:
        model = Slideshow
        fields = ["id", "name", "mode", "is_published"]

    def get_is_published(self, instance):
        # The FK's id lives on the slideshow row, so this costs no extra query.
        return instance.published_version_id is not None


class SlideshowVersionSerializer(serializers.ModelSerializer):
    """Serialize a published snapshot.

    By default returns lightweight metadata for the versions list. Pass
    `include_data=True` in the context to include the full `slideshow_data`
    (used when restoring a version into the editor).
    """

    published_by = serializers.SerializerMethodField()
    is_current = serializers.SerializerMethodField()

    class Meta:
        model = SlideshowVersion
        fields = [
            "id",
            "name",
            "mode",
            "preview_width",
            "preview_height",
            "slideshow_data",
            "published_by",
            "is_current",
            "created_at",
        ]

    def get_published_by(self, obj):
        if obj.published_by is None:
            return None
        return obj.published_by.get_full_name() or obj.published_by.get_username()

    def get_is_current(self, obj):
        return obj.slideshow.published_version_id == obj.id

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if not self.context.get("include_data", False):
            ret.pop("slideshow_data", None)
        return ret


class SlideTemplateSerializer(NormalizedNameMixin, serializers.ModelSerializer):
    """Serializer for SlideTemplate with nested read-only relationships."""

    category = CategorySerializer(read_only=True)
    tags = TagSerializer(many=True, read_only=True)
    organisation = OrganisationSerializer(read_only=True)
    suborganisation = SubOrganisationSerializer(read_only=True)
    parent_template = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)

    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=Category.objects.filter(domain=TaxonomyDomain.TEMPLATE),
        write_only=True,
        allow_null=True,
        required=False,
    )
    tag_ids = serializers.PrimaryKeyRelatedField(
        source="tags",
        queryset=Tag.objects.filter(domain=TaxonomyDomain.TEMPLATE),
        many=True,
        write_only=True,
        required=False,
    )
    organisation_id = serializers.PrimaryKeyRelatedField(
        source="organisation",
        queryset=Organisation.objects.all(),
        write_only=True,
    )
    suborganisation_id = serializers.PrimaryKeyRelatedField(
        source="suborganisation",
        queryset=SubOrganisation.objects.all(),
        write_only=True,
        allow_null=True,
        required=False,
    )
    parent_template_id = serializers.PrimaryKeyRelatedField(
        source="parent_template",
        queryset=SlideTemplate.objects.all(),
        write_only=True,
        allow_null=True,
        required=False,
    )

    class Meta:
        model = SlideTemplate
        fields = [
            "id",
            "name",
            "slide_data",
            "is_legacy",
            "category",
            "tags",
            "organisation",
            "suborganisation",
            "parent_template",
            "category_id",
            "tag_ids",
            "organisation_id",
            "suborganisation_id",
            "parent_template_id",
            "aspect_ratio",
            "created_at",
            "updated_at",
        ]

    def get_parent_template(self, obj):
        if obj.parent_template:
            return {"id": obj.parent_template.id, "name": obj.parent_template.name}
        return None

    def validate_slide_data(self, value):
        return sanitize_slide_elements(value)

    def create(self, validated_data):
        tags = validated_data.pop("tags", [])
        instance = super().create(validated_data)
        instance.tags.set(tags)
        return instance

    def update(self, instance, validated_data):
        tags = validated_data.pop("tags", None)
        updated_instance = super().update(instance, validated_data)
        if tags is not None:
            updated_instance.tags.set(tags)
        return updated_instance


class GlobalSlideTemplateSerializer(NormalizedNameMixin, serializers.ModelSerializer):
    MAX_THUMBNAIL_BYTES = 1_000_000  # 1 MB decoded payload limit

    thumbnail_url = serializers.CharField(
        allow_blank=True, allow_null=True, required=False
    )

    class Meta:
        model = GlobalSlideTemplate
        fields = [
            "id",
            "name",
            "slide_data",
            "thumbnail_url",
            "preview_width",
            "preview_height",
            "aspect_ratio",
            "is_legacy",
            "created_at",
            "updated_at",
        ]

    def validate_slide_data(self, value):
        return sanitize_slide_elements(value)

    def validate_thumbnail_url(self, value):
        if value in (None, ""):
            return None

        if value.startswith("data:"):
            header, _, b64_data = value.partition(",")
            if not b64_data:
                raise serializers.ValidationError("Invalid data URL: missing payload.")

            if "image" not in header:
                raise serializers.ValidationError(
                    "Only image data URLs are supported for thumbnails."
                )

            try:
                decoded = base64.b64decode(b64_data, validate=True)
            except (binascii.Error, ValueError) as exc:
                raise serializers.ValidationError(
                    "Thumbnail data URL is not valid base64."
                ) from exc

            if len(decoded) > self.MAX_THUMBNAIL_BYTES:
                raise serializers.ValidationError(
                    "Thumbnail image exceeds the 1 MB limit."
                )

            return value

        return value


class SlideshowPlaylistItemSerializer(serializers.ModelSerializer):
    slideshow = serializers.PrimaryKeyRelatedField(
        queryset=Slideshow.objects.all(), write_only=True
    )
    slideshow_detail = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = SlideshowPlaylistItem
        fields = (
            "id",
            "slideshow",
            "slideshow_detail",
            "position",
            "slideshow_playlist",
        )

    def get_slideshow_detail(self, obj):
        return SlideshowSerializer(obj.slideshow, context=self.context).data

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep["slideshow"] = rep.pop("slideshow_detail")
        return rep


class SlideshowPlaylistSerializer(NormalizedNameMixin, serializers.ModelSerializer):
    items = serializers.SerializerMethodField()

    class Meta:
        model = SlideshowPlaylist
        fields = "__all__"
        read_only_fields = ("branch",)

    def get_items(self, obj):
        # Items already arrive in position order — SlideshowPlaylistItem.Meta
        # sets that ordering. Don't re-sort with .order_by() here: it builds a
        # fresh queryset that ignores whatever the caller prefetched, which
        # turns one prefetched playlist back into a query for its items plus a
        # query per item for the slideshow nested underneath.
        items_qs = obj.items.all()
        return SlideshowPlaylistItemSerializer(
            items_qs, many=True, context=self.context
        ).data


class SlideshowPlaylistOverviewSerializer(serializers.ModelSerializer):
    """A playlist as a list shows it.

    No `items`: the full serializer expands each one into a whole slideshow,
    and nothing that lists playlists reads them.

    Don't add a `mode` here either, however tempting the symmetry with
    SlideshowOverviewSerializer: playlists have no such field, and
    populateDropdown() in manage-displays groups its options into optgroups as
    soon as the items it is given carry one. Playlists are meant to render flat.
    """

    class Meta:
        model = SlideshowPlaylist
        fields = ["id", "name", "aspect_ratio"]


class SlideshowPlaylistItemOverviewSerializer(serializers.ModelSerializer):
    """A playlist item as the playlist editor lists it: a position and a name."""

    slideshow = SlideshowOverviewSerializer(read_only=True)

    class Meta:
        model = SlideshowPlaylistItem
        fields = ["id", "slideshow", "position"]
