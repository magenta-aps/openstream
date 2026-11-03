from django.contrib import admin
from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from osauth.views import (
    AccountConsoleAPIView,
    AuthCodeAPIView,
    ContextHandlerAuthCodeAPIView,
    ContextHandlerSignInAPIView,
    SignInOrganisationsAPIView,
    SignInViewAPIView,
    SignOutAPIView,
)

# DRF API Views grouped by module
from app.views.assets import (
    BranchURLCollectionItemAPIView,
    CategoryAPIView,
    CustomColorAPIView,
    CustomFontAPIView,
    RegisteredSlideTypesAPIView,
    TagDetailAPIView,
    TagListAPIView,
    TagListCreateAPIView,
    TextFormattingSettingsAPIView,
)
from app.views.auth import (
    BranchAPIKeyView,
    FrontdeskAPIKey,
    ValidateTokenView,
)
from app.views.collab import (
    CollabAuthorizeView,
    CollabLoadView,
    CollabPersistView,
    CollabTemplateAuthorizeView,
    CollabTemplateLoadView,
    CollabTemplatePersistView,
)
from app.views.content import (
    GlobalSlideTemplateAPIView,
    LatestEditedPlaylistsAPIView,
    LatestEditedSlideshowsAPIView,
    SlideTemplateAPIView,
    SlideshowCRUDView,
    SlideshowPlaylistAPIView,
    SlideshowPlaylistItemAPIView,
    SlideshowPublishAPIView,
    SlideshowVersionAPIView,
    SuborgTemplateAPIView,
)
from app.views.documents import (
    DocumentAPIView,
    DocumentBase64View,
    DocumentFileTokenView,
    DocumentListView,
)
from app.views.integrations import (
    CalendarICSAPIView,
    DDFEventAPIView,
    DDFEventOptionsAPIView,
    KMDDataAPIView,
    KMDLocationsAPIView,
    RSSToJSONAPIView,
    WeatherAPIView,
    WeatherLocationsAPIView,
    WinKASBookingsAPIView,
    WinKASLocationsAPIView,
)
from app.views.organisation import (
    BranchDetailAPIView,
    BranchListCreateAPIView,
    BranchNameAPIView,
    OrganisationAPIView,
    OrganisationNameAPIView,
    SubOrganisationDetailAPIView,
    SubOrganisationListCreateAPIView,
    SubOrganisationNameAPIView,
    UserSuborganisationsAPIView,
)
from app.views.scheduling import (
    BranchActiveContentAPIView,
    BranchUpcomingContentAPIView,
    DisplayWebsiteAPIView,
    DisplayWebsiteGroupAPIView,
    EmergencySlideshowAPIView,
    EmergencySlideshowDeactivateAllAPIView,
    EmergencySlideshowToggleAPIView,
    GetActiveContentAPIView,
    RecurringScheduledContentAPIView,
    ScheduledContentAPIView,
)
from app.views.screens import (
    CheckScreenGroupAPIView,
    CreateScreenAPIView,
)
from app.views.users import (
    MembershipAPIView,
    MembershipDetailAPIView,
    OrganisationUsersListAPIView,
    UserDetailAPIView,
    UserInfoView,
    UserLanguagePreferenceView,
)
from app.views.wayfinding import (
    WayfindingDisplayGroupAPIView,
    WayfindingDisplayGroupsAPIView,
    WayfindingHoursExceptionDetailAPIView,
    WayfindingHoursExceptionListAPIView,
    WayfindingPDFImportAPIView,
    WayfindingPlayerAPIView,
    WayfindingSystemDetailAPIView,
    WayfindingSystemDuplicateAPIView,
    WayfindingSystemListAPIView,
)

urlpatterns = [
    ###############################################################################
    # Admin & developer tooling
    ###############################################################################
    path("admin/", admin.site.urls),
    ###############################################################################
    # Assets (app.views.assets)
    ###############################################################################
    path("api/categories/", CategoryAPIView.as_view(), name="category-list-create"),
    path(
        "api/categories/<int:pk>/",
        CategoryAPIView.as_view(),
        name="category-detail",
    ),
    path("api/tags/", TagListCreateAPIView.as_view(), name="tag-list-create"),
    path("api/tags/<int:pk>/", TagDetailAPIView.as_view(), name="tag-detail"),
    path("api/tags/list/", TagListAPIView.as_view(), name="tag-list"),
    path(
        "api/organisations/slide-types/",
        RegisteredSlideTypesAPIView.as_view(),
        name="organisation_slide_types",
    ),
    path(
        "api/branch-url-items/",
        BranchURLCollectionItemAPIView.as_view(),
        name="branch_url_items_list_create",
    ),
    path(
        "api/branch-url-items/<int:pk>/",
        BranchURLCollectionItemAPIView.as_view(),
        name="branch_url_item_detail_crud",
    ),
    path("api/custom-colors/", CustomColorAPIView.as_view(), name="custom_colors_list"),
    path(
        "api/custom-colors/<int:pk>/",
        CustomColorAPIView.as_view(),
        name="custom_colors_detail",
    ),
    path("api/fonts/", CustomFontAPIView.as_view(), name="fonts_list_create"),
    path("api/fonts/<int:pk>/", CustomFontAPIView.as_view(), name="font_detail_crud"),
    path(
        "api/text-formatting-settings/",
        TextFormattingSettingsAPIView.as_view(),
        name="text_formatting_settings",
    ),
    ###############################################################################
    # Auth (app.views.auth + osauth.views)
    ###############################################################################
    path("api/token/validate/", ValidateTokenView.as_view(), name="token_validate"),
    path("api/token/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("api/branch-api-key", BranchAPIKeyView.as_view(), name="branch_api_key"),
    path(
        "api/frontdesk_ltk_borgerservice_api_key",
        FrontdeskAPIKey.as_view(),
        name="frontdesk_api_key",
    ),
    path("auth/signin/", SignInViewAPIView.as_view(), name="osauth_signin"),
    path(
        "auth/signin/organisations/",
        SignInOrganisationsAPIView.as_view(),
        name="osauth_signin_organisations",
    ),
    path(
        "auth/signin/context-handler/",
        ContextHandlerSignInAPIView.as_view(),
        name="osauth_signin_context_handler",
    ),
    path("auth/account/", AccountConsoleAPIView.as_view(), name="osauth_account"),
    path("auth/code/", AuthCodeAPIView.as_view(), name="osauth_code"),
    path(
        "auth/code/context-handler/",
        ContextHandlerAuthCodeAPIView.as_view(),
        name="osauth_code_context_handler",
    ),
    path("auth/signout/api", SignOutAPIView.as_view(), name="osauth_signout_api"),
    ###############################################################################
    # Content (app.views.content)
    ###############################################################################
    ###############################################################################
    # Collaborative editing (app.views.collab)
    ###############################################################################
    path(
        "api/collab/authorize/",
        CollabAuthorizeView.as_view(),
        name="collab_authorize",
    ),
    path(
        "api/collab/load/<int:pk>/",
        CollabLoadView.as_view(),
        name="collab_load",
    ),
    path(
        "api/collab/persist/<int:pk>/",
        CollabPersistView.as_view(),
        name="collab_persist",
    ),
    path(
        "api/collab/authorize-template/",
        CollabTemplateAuthorizeView.as_view(),
        name="collab_authorize_template",
    ),
    path(
        "api/collab/load-template/<str:scope>/<int:pk>/",
        CollabTemplateLoadView.as_view(),
        name="collab_load_template",
    ),
    path(
        "api/collab/persist-template/<str:scope>/<int:pk>/",
        CollabTemplatePersistView.as_view(),
        name="collab_persist_template",
    ),
    path("api/manage_content/", SlideshowCRUDView.as_view(), name="slideshow_crud"),
    path(
        "api/manage_content/<int:pk>/",
        SlideshowCRUDView.as_view(),
        name="slideshow_detail_crud",
    ),
    path(
        "api/manage_content/<int:pk>/publish/",
        SlideshowPublishAPIView.as_view(),
        name="slideshow_publish",
    ),
    path(
        "api/manage_content/<int:pk>/versions/",
        SlideshowVersionAPIView.as_view(),
        name="slideshow_versions",
    ),
    path(
        "api/manage_content/<int:pk>/versions/<int:version_id>/",
        SlideshowVersionAPIView.as_view(),
        name="slideshow_version_detail",
    ),
    path(
        "api/slideshow-playlists/",
        SlideshowPlaylistAPIView.as_view(),
        name="slideshow_sequences_crud",
    ),
    path(
        "api/slideshow-playlists/<int:pk>/",
        SlideshowPlaylistAPIView.as_view(),
        name="slideshow_sequence_detail_crud",
    ),
    path(
        "api/slideshow-playlist-items/",
        SlideshowPlaylistItemAPIView.as_view(),
        name="slideshow_sequence_items_crud",
    ),
    path(
        "api/slideshow-playlist-items/<int:pk>/",
        SlideshowPlaylistItemAPIView.as_view(),
        name="slideshow_sequence_item_detail_crud",
    ),
    path(
        "api/slide-templates/",
        SlideTemplateAPIView.as_view(),
        name="slide_templates_list_create",
    ),
    path(
        "api/slide-templates/<int:pk>/",
        SlideTemplateAPIView.as_view(),
        name="slide_templates_detail",
    ),
    path(
        "api/suborg-templates/",
        SuborgTemplateAPIView.as_view(),
        name="suborg_templates_list_create",
    ),
    path(
        "api/suborg-templates/<int:pk>/",
        SuborgTemplateAPIView.as_view(),
        name="suborg_templates_detail",
    ),
    path(
        "api/global-templates/",
        GlobalSlideTemplateAPIView.as_view(),
        name="global_templates_list_create",
    ),
    path(
        "api/global-templates/<int:pk>/",
        GlobalSlideTemplateAPIView.as_view(),
        name="global_templates_detail",
    ),
    path(
        "api/branch/latest-edited-slideshows/",
        LatestEditedSlideshowsAPIView.as_view(),
        name="branch_latest_edited_slideshows",
    ),
    path(
        "api/branch/latest-edited-playlists/",
        LatestEditedPlaylistsAPIView.as_view(),
        name="branch_latest_edited_playlists",
    ),
    ###############################################################################
    # Documents (app.views.documents)
    ###############################################################################
    path("api/documents/", DocumentAPIView.as_view(), name="document-api"),
    path("api/documents/list/", DocumentListView.as_view(), name="document-api"),
    path(
        "api/documents/<int:document_id>/",
        DocumentAPIView.as_view(),
        name="document-api",
    ),
    path(
        "api/documents/base64/<int:document_id>/",
        DocumentBase64View.as_view(),
        name="document-base64",
    ),
    path(
        "api/documents/file-token/<int:document_id>/",
        DocumentFileTokenView.as_view(),
        name="document-file-token",
    ),
    ###############################################################################
    # Integrations (app.views.integrations)
    ###############################################################################
    path("api/ddf/options/", DDFEventOptionsAPIView.as_view(), name="ddf_options"),
    path("api/ddf/events/", DDFEventAPIView.as_view(), name="ddf_events"),
    path("api/calendar-ics/", CalendarICSAPIView.as_view(), name="calendar_ics"),
    path("api/rss/rss-to-json/", RSSToJSONAPIView.as_view(), name="rss_to_json"),
    path("api/rss/weather/", WeatherAPIView.as_view(), name="weather_data"),
    path(
        "api/rss/weather/locations/",
        WeatherLocationsAPIView.as_view(),
        name="weather_locations",
    ),
    path(
        "api/winkas/locations/",
        WinKASLocationsAPIView.as_view(),
        name="winkas_locations",
    ),
    path(
        "api/winkas/bookings/",
        WinKASBookingsAPIView.as_view(),
        name="winkas_bookings",
    ),
    path("api/kmd/", KMDDataAPIView.as_view(), name="kmd_data"),
    path("api/kmd/locations/", KMDLocationsAPIView.as_view(), name="kmd_locations"),
    ###############################################################################
    # Organisation (app.views.organisation)
    ###############################################################################
    path("api/organisations/", OrganisationAPIView.as_view(), name="organisation_list"),
    path(
        "api/organisations/<str:identifier>/name/",
        OrganisationNameAPIView.as_view(),
        name="organisation_name",
    ),
    path(
        "api/suborganisations/",
        SubOrganisationListCreateAPIView.as_view(),
        name="suborg_list_create",
    ),
    path(
        "api/suborganisations/<int:pk>/",
        SubOrganisationDetailAPIView.as_view(),
        name="suborg_detail",
    ),
    path(
        "api/suborganisations/<int:pk>/name/",
        SubOrganisationNameAPIView.as_view(),
        name="suborganisation_name",
    ),
    path(
        "api/branches/",
        BranchListCreateAPIView.as_view(),
        name="branches_list_create",
    ),
    path(
        "api/branches/<int:pk>/",
        BranchDetailAPIView.as_view(),
        name="branch_detail",
    ),
    path(
        "api/branches/<int:pk>/name/",
        BranchNameAPIView.as_view(),
        name="branch_name",
    ),
    path(
        "api/user/suborganisations/",
        UserSuborganisationsAPIView.as_view(),
        name="user_suborganisations",
    ),
    ###############################################################################
    # Scheduling (app.views.scheduling)
    ###############################################################################
    path(
        "api/display-websites/",
        DisplayWebsiteAPIView.as_view(),
        name="display_website_crud",
    ),
    path(
        "api/display-websites/<int:pk>/",
        DisplayWebsiteAPIView.as_view(),
        name="display_website_detail_crud",
    ),
    path(
        "api/display-website-groups/",
        DisplayWebsiteGroupAPIView.as_view(),
        name="display_website_groups_crud",
    ),
    path(
        "api/display-website-groups/<int:pk>/",
        DisplayWebsiteGroupAPIView.as_view(),
        name="display_website_groups_crud",
    ),
    path(
        "api/scheduled-contents/",
        ScheduledContentAPIView.as_view(),
        name="scheduled_contents_crud",
    ),
    path(
        "api/scheduled-contents/<int:pk>/",
        ScheduledContentAPIView.as_view(),
        name="scheduled_contents_crud_detail",
    ),
    path(
        "api/recurring-scheduled-contents/",
        RecurringScheduledContentAPIView.as_view(),
        name="recurring_scheduled_contents_crud",
    ),
    path(
        "api/recurring-scheduled-contents/<int:pk>/",
        RecurringScheduledContentAPIView.as_view(),
        name="recurring_scheduled_contents_crud_detail",
    ),
    path(
        "api/emergency-slideshows/",
        EmergencySlideshowAPIView.as_view(),
        name="emergency_slideshows_crud",
    ),
    path(
        "api/emergency-slideshows/deactivate-all/",
        EmergencySlideshowDeactivateAllAPIView.as_view(),
        name="emergency_slideshows_deactivate_all",
    ),
    path(
        "api/emergency-slideshows/<int:pk>/toggle/",
        EmergencySlideshowToggleAPIView.as_view(),
        name="emergency_slideshows_toggle",
    ),
    path(
        "api/emergency-slideshows/<int:pk>/",
        EmergencySlideshowAPIView.as_view(),
        name="emergency_slideshows_detail_crud",
    ),
    path(
        "api/display-website/get-active-content",
        GetActiveContentAPIView.as_view(),
        name="get_active_content",
    ),
    path(
        "api/branch/get-active-content/",
        BranchActiveContentAPIView.as_view(),
        name="branch_get_active_content",
    ),
    path(
        "api/branch/get-upcoming-content/",
        BranchUpcomingContentAPIView.as_view(),
        name="branch_get_upcoming_content",
    ),
    ###############################################################################
    # Screens (app.views.screens)
    ###############################################################################
    path("api/create-screen/", CreateScreenAPIView.as_view(), name="create_screen_api"),
    path(
        "api/check-screen-group/",
        CheckScreenGroupAPIView.as_view(),
        name="check_screen_group_api",
    ),
    ###############################################################################
    # Users (app.views.users)
    ###############################################################################
    path("api/users/<int:pk>/", UserDetailAPIView.as_view(), name="user_detail"),
    # Not "user_detail" as well: two patterns under one name resolve by whichever
    # matches the arguments given, so reverse("user_detail") with none happened to
    # land here — a coincidence of this route taking no pk, and not something for
    # a caller to rely on.
    path("api/user/info/", UserInfoView.as_view(), name="user_info"),
    path(
        "api/organisations/<str:org_identifier>/users/",
        OrganisationUsersListAPIView.as_view(),
        name="org_users",
    ),
    path(
        "api/memberships/",
        MembershipAPIView.as_view(),
        name="membership_list_create",
    ),
    path(
        "api/memberships/<int:pk>/",
        MembershipDetailAPIView.as_view(),
        name="membership_detail",
    ),
    path(
        "api/user-language-preference/",
        UserLanguagePreferenceView.as_view(),
        name="user_language_preference",
    ),
    ###############################################################################
    # Wayfinding
    ###############################################################################
    path(
        "api/wayfinding-systems/",
        WayfindingSystemListAPIView.as_view(),
        name="wayfinding_systems",
    ),
    path(
        "api/wayfinding-systems/pdf-pages/",
        WayfindingPDFImportAPIView.as_view(),
        name="wayfinding_pdf_pages",
    ),
    path(
        "api/wayfinding-systems/<int:pk>/",
        WayfindingSystemDetailAPIView.as_view(),
        name="wayfinding_system_detail",
    ),
    path(
        "api/wayfinding-systems/<int:pk>/duplicate/",
        WayfindingSystemDuplicateAPIView.as_view(),
        name="wayfinding_system_duplicate",
    ),
    path(
        "api/wayfinding-systems/<int:system_pk>/hours-exceptions/",
        WayfindingHoursExceptionListAPIView.as_view(),
        name="wayfinding_hours_exceptions",
    ),
    path(
        "api/wayfinding-systems/<int:system_pk>/hours-exceptions/<int:pk>/",
        WayfindingHoursExceptionDetailAPIView.as_view(),
        name="wayfinding_hours_exception_detail",
    ),
    path(
        "api/wayfinding-systems/<int:pk>/player/",
        WayfindingPlayerAPIView.as_view(),
        name="wayfinding_player",
    ),
    path(
        "api/wayfinding/display-groups/",
        WayfindingDisplayGroupsAPIView.as_view(),
        name="wayfinding_display_groups",
    ),
    path(
        "api/wayfinding/display-groups/<int:group_pk>/",
        WayfindingDisplayGroupAPIView.as_view(),
        name="wayfinding_display_group",
    ),
]
