from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.models import User

from app.models import (
    UserExtended,
    Organisation,
    SubOrganisation,
    Branch,
    BranchURLCollectionItem,
    OrganisationMembership,
    Category,
    Tag,
    Slideshow,
    SlideTemplate,
    GlobalSlideTemplate,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    DisplayWebsiteGroup,
    DisplayWebsite,
    ScheduledContent,
    RecurringScheduledContent,
    Document,
    CustomColor,
    CustomFont,
    SlideshowPlayerAPIKey,
    OrganisationAPIAccess,
    RegisteredSlideTypes,
    WayfindingSystem,
    WayfindingMap,
    WayfindingScreen,
    WayfindingCategory,
    WayfindingPOI,
    WayfindingHoursException,
    FloorConnector,
    FloorConnectorStop,
)

###############################################################################
# Users
###############################################################################


class UserExtendedInline(admin.StackedInline):
    model = UserExtended
    can_delete = False
    verbose_name_plural = "User Extended"


class CustomUserAdmin(UserAdmin):
    inlines = [UserExtendedInline]


admin.site.unregister(User)
admin.site.register(User, CustomUserAdmin)


@admin.register(UserExtended)
class UserExtendedAdmin(admin.ModelAdmin):
    # kc_uuid is listed and searchable so a lost link can be repaired by hand:
    # find the user, paste the UUID from the Keycloak console in. Keycloak IDs
    # are unique instance-wide, so the realm it came from need not be recorded.
    list_display = ("user", "language_preference", "kc_uuid")
    search_fields = ("user__username", "kc_uuid")


###############################################################################
# Organisation
###############################################################################


@admin.register(Organisation)
class OrganisationAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "organisation_number",
        "context_handler_managed",
        "show_user_settings",
    )
    list_filter = ("context_handler_managed",)
    search_fields = ("name", "organisation_number")


@admin.register(SubOrganisation)
class SubOrganisationAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "organisation")
    search_fields = ("name",)
    list_filter = ("organisation",)


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "suborganisation")
    search_fields = ("name",)
    list_filter = ("suborganisation",)


@admin.register(BranchURLCollectionItem)
class BranchURLCollectionItemAdmin(admin.ModelAdmin):
    list_display = ("branch", "url")


@admin.register(OrganisationMembership)
class OrganisationMembershipAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "organisation", "suborganisation", "branch", "role")
    list_filter = ("role", "organisation", "suborganisation", "branch")
    search_fields = ("user__username", "user__email")


###############################################################################
# Content
###############################################################################


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("id", "name")
    search_fields = ("name",)


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ("id", "name")
    search_fields = ("name",)


###############################################################################
# Slideshow
###############################################################################


@admin.register(Slideshow)
class SlideshowAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "category",
        "mode",
        "branch",
        "created_by",
        "preview_width",
        "preview_height",
        "updated_at",
    )
    list_filter = ("branch", "category", "mode", "tags")
    search_fields = ("name",)
    filter_horizontal = ("tags",)


@admin.register(SlideTemplate)
class SlideTemplateAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "organisation", "category")
    list_filter = ("organisation", "category", "tags")
    search_fields = ("name",)
    filter_horizontal = ("tags",)


@admin.register(GlobalSlideTemplate)
class GlobalSlideTemplateAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "aspect_ratio", "is_legacy", "updated_at")
    list_filter = ("aspect_ratio", "is_legacy")
    search_fields = ("name",)


###############################################################################
# Playlist
###############################################################################


@admin.register(SlideshowPlaylist)
class SlideshowPlaylistAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "branch", "created_by")
    list_filter = ("branch",)
    search_fields = ("name",)


@admin.register(SlideshowPlaylistItem)
class SlideshowPlaylistItemAdmin(admin.ModelAdmin):
    list_display = ("id", "slideshow_playlist", "slideshow", "position")
    list_filter = ("slideshow_playlist",)
    search_fields = ("slideshow_playlist__name", "slideshow__name")


###############################################################################
# Screens
###############################################################################


@admin.register(DisplayWebsiteGroup)
class DisplayWebsiteGroupAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "branch", "default_content_display")
    list_filter = ("branch",)
    search_fields = ("name",)

    def default_content_display(self, obj):
        """Describe which default content is set."""
        if obj.default_slideshow:
            return f"Slideshow: {obj.default_slideshow.name}"
        if obj.default_playlist:
            return f"Playlist: {obj.default_playlist.name}"
        if obj.default_wayfinding_system:
            return f"Wayfinding: {obj.default_wayfinding_system.name}"
        return "None"

    default_content_display.short_description = "Default Content"


@admin.register(DisplayWebsite)
class DisplayWebsiteAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "branch", "get_suborganisation", "get_organisation")
    list_filter = (
        "branch__suborganisation__organisation",
        "branch__suborganisation",
        "branch",
    )
    search_fields = (
        "name",
        "branch__name",
        "branch__suborganisation__name",
        "branch__suborganisation__organisation__name",
    )

    def get_suborganisation(self, obj):
        if obj.branch:
            return obj.branch.suborganisation
        return None

    get_suborganisation.short_description = "Sub-organisation"
    get_suborganisation.admin_order_field = "branch__suborganisation"

    def get_organisation(self, obj):
        if obj.branch and obj.branch.suborganisation:
            return obj.branch.suborganisation.organisation
        return None

    get_organisation.short_description = "Organisation"
    get_organisation.admin_order_field = "branch__suborganisation__organisation"


###############################################################################
# Scheduling
###############################################################################


@admin.register(ScheduledContent)
class ScheduledContentAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "display_website_group",
        "scheduled_content_display",
        "start_time",
        "end_time",
    )
    list_filter = ("display_website_group", "start_time", "end_time")
    search_fields = ("display_website_group__name",)

    def scheduled_content_display(self, obj):
        """Describe which scheduled content is set."""
        if obj.slideshow:
            return f"Slideshow: {obj.slideshow.name}"
        if obj.playlist:
            return f"Playlist: {obj.playlist.name}"
        return "None"

    scheduled_content_display.short_description = "Scheduled Content"


@admin.register(RecurringScheduledContent)
class RecurringScheduledContentAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "display_website_group",
        "recurring_content_display",
        "weekday_display_name",
        "start_time",
        "end_time",
        "active_from",
        "active_until",
    )
    list_filter = ("display_website_group", "weekday", "active_from", "active_until")
    search_fields = ("display_website_group__name",)

    def recurring_content_display(self, obj):
        """Describe which recurring content is set."""
        if obj.slideshow:
            return f"Slideshow: {obj.slideshow.name}"
        if obj.playlist:
            return f"Playlist: {obj.playlist.name}"
        return "None"

    recurring_content_display.short_description = "Recurring Content"

    def weekday_display_name(self, obj):
        return obj.get_weekday_display_name()

    weekday_display_name.short_description = "Weekday"


###############################################################################
# Documents
###############################################################################


@admin.register(Document)
class DocumentAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "branch", "uploaded_at")
    list_filter = ("branch", "uploaded_at")
    search_fields = ("title",)


###############################################################################
# Assets
###############################################################################


@admin.register(CustomColor)
class CustomColorAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "hex_value", "type", "organisation")
    list_filter = ("organisation", "type")
    search_fields = ("name", "hex_value", "organisation__name")
    ordering = ("organisation", "type", "name")


@admin.register(CustomFont)
class CustomFontAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "font_url",
        "organisation",
    )
    list_filter = ("organisation",)
    search_fields = ("name", "organisation__name")
    ordering = ("organisation", "name")


###############################################################################
# Auth
###############################################################################


@admin.register(SlideshowPlayerAPIKey)
class SlideshowPlayerAPIKeyAdmin(admin.ModelAdmin):
    list_display = ("id", "branch", "key", "is_active", "created_at")
    list_filter = ("is_active", "branch")
    search_fields = ("branch__name", "key")


###############################################################################
# Integrations
###############################################################################


@admin.register(OrganisationAPIAccess)
class OrganisationAPIAccessAdmin(admin.ModelAdmin):
    list_display = ("organisation", "api_name", "is_active", "created_at", "updated_at")
    list_filter = ("api_name", "is_active", "created_at")
    search_fields = ("organisation__name",)
    readonly_fields = ("created_at", "updated_at")

    fieldsets = (
        (None, {"fields": ("organisation", "api_name", "is_active")}),
        (
            "Timestamps",
            {"fields": ("created_at", "updated_at"), "classes": ("collapse",)},
        ),
    )


@admin.register(RegisteredSlideTypes)
class RegisteredSlideTypesAdmin(admin.ModelAdmin):
    """
    Grants access to restricted slide types only. Open slide types are
    available to every organisation and cannot be registered here.
    """

    list_display = (
        "id",
        "organisation",
        "slide_type_id",
        "get_slide_type_name",
        "created_at",
    )
    list_filter = ("organisation", "slide_type_id", "created_at")
    search_fields = ("organisation__name",)
    ordering = ("organisation", "slide_type_id")
    readonly_fields = ("created_at", "updated_at", "name")

    fields = ("organisation", "slide_type_id")

    def formfield_for_choice_field(self, db_field, request, **kwargs):
        """Only offer the slide types that actually need a registration."""
        if db_field.name == "slide_type_id":
            kwargs["choices"] = [
                (int(slide_type), slide_type.label)
                for slide_type in RegisteredSlideTypes.restricted_slide_types()
            ]
        return super().formfield_for_choice_field(db_field, request, **kwargs)

    def get_slide_type_name(self, obj):
        """Display the human-readable name of the slide type."""
        return obj.get_slide_type_id_display()

    get_slide_type_name.short_description = "Slide Type Name"


###############################################################################
# Wayfinding
###############################################################################


class WayfindingMapInline(admin.TabularInline):
    model = WayfindingMap
    extra = 0
    fields = ("name", "image", "level", "kind", "building", "rotation")


@admin.register(WayfindingSystem)
class WayfindingSystemAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "branch", "default_language", "updated_at")
    list_filter = ("branch",)
    search_fields = ("name",)
    inlines = [WayfindingMapInline]
    readonly_fields = ("routes",)


@admin.register(WayfindingMap)
class WayfindingMapAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "system", "level", "kind", "building")
    list_filter = ("system",)


@admin.register(WayfindingScreen)
class WayfindingScreenAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "map", "rotation", "display")
    list_filter = ("map__system",)


@admin.register(WayfindingCategory)
class WayfindingCategoryAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "system", "is_amenity", "position")
    list_filter = ("system",)


@admin.register(WayfindingPOI)
class WayfindingPOIAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "map", "category", "hours_mode")
    list_filter = ("map__system",)
    search_fields = ("name", "keywords")


@admin.register(WayfindingHoursException)
class WayfindingHoursExceptionAdmin(admin.ModelAdmin):
    list_display = ("id", "label", "system", "date_from", "date_to")
    list_filter = ("system",)
    filter_horizontal = ("pois",)


class FloorConnectorStopInline(admin.TabularInline):
    model = FloorConnectorStop
    extra = 0


@admin.register(FloorConnector)
class FloorConnectorAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "system", "type", "direction")
    list_filter = ("system", "type")
    inlines = [FloorConnectorStopInline]
