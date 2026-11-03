import threading
from django.conf import settings
from django.db import transaction
from django.db.models.signals import m2m_changed, post_save, post_delete, pre_delete
from django.dispatch import receiver
from django.utils import timezone
from django.contrib.auth.models import User
import requests
from .models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    EmergencySlideshow,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowPlayerAPIKey,
    SlideshowPlaylist,
    UserExtended,
    Document,
)
from .utils import convert_document_pdf


@receiver(post_save, sender=Branch)
def create_slideshow_player_api_key(sender, instance, created, **kwargs):
    if created:
        SlideshowPlayerAPIKey.objects.create(branch=instance)


@receiver(post_save)
def touch_playlist_on_item_save(sender, instance, created, **kwargs):
    # Also ensure playlist items saved via API/update touch playlist (fallback)
    if sender.__name__ != "SlideshowPlaylistItem":
        return
    try:
        if instance.slideshow_playlist_id:
            SlideshowPlaylist.objects.filter(pk=instance.slideshow_playlist_id).update(
                updated_at=timezone.now()
            )
    except Exception:
        pass


@receiver(post_save, sender=User)
def create_user_extended(sender, instance, created, **kwargs):
    if created:
        UserExtended.objects.create(user=instance)


@receiver(post_save, sender=Document)
def process_document_pdf(sender, instance, created, **kwargs):
    if instance.processing_status == Document.ProcessingStatus.PENDING:
        # Run conversion in a background thread
        thread = threading.Thread(
            target=convert_document_pdf, args=(instance.pk,), daemon=True
        )
        thread.start()


# List all models that affect the final "Active Content"
@receiver(pre_delete, sender=EmergencySlideshow)
def cache_emergency_slideshow_groups(sender, instance, **kwargs):
    """Persist related group IDs for post-delete signals."""
    instance._cached_display_group_ids = list(
        instance.display_website_groups.values_list("id", flat=True)
    )


# Slideshow fields that only affect the live working copy, not what screens
# show. The collab sidecar persists these on every autosave; screens render the
# published snapshot (see Slideshow.published_version), so a save touching only
# these must NOT trigger a screen refresh. Publishing writes `published_version`
# (not in this set), so it still notifies.
_SLIDESHOW_WORKING_COPY_FIELDS = frozenset(
    {"slideshow_data", "preview_width", "preview_height", "updated_at"}
)


@receiver(post_save, sender=Slideshow)
@receiver(post_save, sender=SlideshowPlaylist)
@receiver(post_save, sender=ScheduledContent)
@receiver(post_delete, sender=ScheduledContent)
@receiver(post_save, sender=RecurringScheduledContent)
@receiver(post_delete, sender=RecurringScheduledContent)
@receiver(post_save, sender=DisplayWebsiteGroup)
@receiver(post_delete, sender=DisplayWebsiteGroup)
@receiver(post_save, sender=DisplayWebsite)
@receiver(post_delete, sender=DisplayWebsite)
@receiver(post_save, sender=EmergencySlideshow)
@receiver(post_delete, sender=EmergencySlideshow)
def notify_express_of_change(sender, instance, **kwargs):
    express_refresh_url = getattr(settings, "EXPRESS_REFRESH_URL", None)

    if not express_refresh_url:
        return

    # Skip working-copy-only Slideshow saves (collab autosave). Only changes to
    # the published snapshot should refresh screens.
    if sender is Slideshow:
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and set(update_fields).issubset(
            _SLIDESHOW_WORKING_COPY_FIELDS
        ):
            return

    params = {"reason": sender.__name__, "object_id": instance.pk}

    if sender is EmergencySlideshow:
        # Include extra context so Express can scope emergency refreshes precisely
        params["slideshow_id"] = instance.slideshow_id
        group_ids = getattr(instance, "_cached_display_group_ids", None)
        if group_ids is None:
            group_ids = list(
                instance.display_website_groups.values_list("id", flat=True)
            )
        if group_ids:
            params["group_ids"] = ",".join(str(group_id) for group_id in group_ids)

    if sender is ScheduledContent or sender is RecurringScheduledContent:
        if instance.display_website_group_id:
            params["display_website_group_id"] = instance.display_website_group_id

    if sender is DisplayWebsiteGroup:
        if instance.branch_id:
            params["branch_id"] = instance.branch_id

    if sender is DisplayWebsite:
        params["displaywebsite_id"] = instance.pk
        if instance.branch_id:
            params["branch_id"] = instance.branch_id

    try:
        # Tell Express to refresh whenever relevant content changes.
        requests.get(
            express_refresh_url,
            params=params,
            timeout=2,
        )
    except Exception as e:
        print(f"Failed to notify Express: {e}")


@receiver(m2m_changed, sender=EmergencySlideshow.display_website_groups.through)
def notify_express_on_emergency_groups_change(sender, instance, action, **kwargs):
    if action not in {"post_add", "post_remove", "post_clear"} or instance is None:
        return

    notify_express_of_change(sender=EmergencySlideshow, instance=instance)


def notify_wayfinding_change(system):
    """Tell screens that a wayfinding system's data changed.

    Sent after the transaction commits, so a screen that refetches straight
    away sees the saved data. Screens match the event against the
    wayfinding_system_ids in their active-content metadata, and only reload
    once the wayfinding view is idle.
    """
    express_refresh_url = getattr(settings, "EXPRESS_REFRESH_URL", None)
    if not express_refresh_url:
        return
    params = {
        "reason": "WayfindingSystem",
        "object_id": system.pk,
        "branch_id": system.branch_id,
    }

    def send():
        try:
            requests.get(express_refresh_url, params=params, timeout=2)
        except Exception as e:
            print(f"Failed to notify Express: {e}")

    transaction.on_commit(send)
