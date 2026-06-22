# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
import base64
import logging
import mimetypes
from urllib.parse import urljoin
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db.models import Q
from django.core.signing import SignatureExpired, BadSignature, TimestampSigner
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    Branch,
    DisplayWebsite,
    Document,
    GlobalSlideTemplate,
    Slideshow,
    SlideshowPlayerAPIKey,
    SlideshowVersion,
    SlideTemplate,
    Category,
    Tag,
    TaxonomyDomain,
    SubOrganisation,
)
from app.serializers import (
    DocumentSerializer,
)
from django.conf import settings

logger = logging.getLogger(__name__)

from app.permissions import (
    get_branch_from_request,
    user_can_access_branch,
    get_org_from_user,
    handle_branch_request,
)

# Slide elements that can point at a media Document, and the element fields
# (inside a slide's "elements" list) that hold the Document id:
#   - image / video elements store the id in "content"
#   - mask elements store the source image in "maskSourceId" and the masked
#     image/video in "contentMediaId"
DOCUMENT_REFERENCE_FIELDS = ("content", "maskSourceId", "contentMediaId")

# Cap how many names we list in the "can't delete" message so it stays readable.
MAX_USAGE_NAMES = 10


def _slide_references_document(slide, id_variants):
    """True if any element in a single slide references the document id."""
    if not isinstance(slide, dict):
        return False
    for element in slide.get("elements") or []:
        if not isinstance(element, dict):
            continue
        for field in DOCUMENT_REFERENCE_FIELDS:
            if element.get(field) in id_variants:
                return True
    return False


def _slide_data_references_document(slide_data, id_variants):
    """True if this slide_data blob references the document id.

    Slideshows wrap their slides in a "slides" list; a template's slide_data is
    a single slide object (its own "elements", no "slides" wrapper), so handle
    both shapes.
    """
    if not isinstance(slide_data, dict):
        return False
    slides = slide_data.get("slides")
    if not isinstance(slides, list):
        slides = [slide_data]
    return any(_slide_references_document(slide, id_variants) for slide in slides)


def _slideshow_location(slideshow):
    """Human-readable "Suborg / Branch" locator for a slideshow."""
    branch = slideshow.branch
    if branch is None:
        return ""
    suborg = getattr(branch, "suborganisation", None)
    suborg_name = getattr(suborg, "name", None)
    if suborg_name:
        return f"{suborg_name} / {branch.name}"
    return branch.name


def _slide_template_location(template):
    """Describe a SlideTemplate's scope: org-wide or a specific suborg."""
    suborg = template.suborganisation
    if suborg is not None:
        return f"Suborganisation template · {suborg.name}"
    return "Organisation template"


def find_document_usage(document):
    """Find slideshows and templates that reference ``document``.

    Document references live as ids inside slide JSON rather than as DB
    relations, so we scan the slide blobs in the document's organisation.
    Returns ``(slideshows, templates)`` as ordered, de-duplicated lists of
    ``{"name": ..., "detail": ...}`` dicts, where ``detail`` locates the item
    (suborg/branch for slideshows; org/suborg/global scope for templates).
    Published versions are checked too: a document removed from a working copy
    may still be live on screens via its published snapshot.
    """
    # Ids can appear as ints (org slideshows/templates) or strings; match both.
    id_variants = {document.id, str(document.id)}

    suborganisation = getattr(document.branch, "suborganisation", None)
    organisation = getattr(suborganisation, "organisation", None)

    slideshows = []
    seen_slideshow_ids = set()

    slideshow_qs = Slideshow.objects.select_related("branch__suborganisation")
    version_qs = SlideshowVersion.objects.select_related(
        "slideshow__branch__suborganisation"
    )
    template_qs = SlideTemplate.objects.select_related("suborganisation")
    if organisation is not None:
        slideshow_qs = slideshow_qs.filter(
            branch__suborganisation__organisation=organisation
        )
        version_qs = version_qs.filter(
            slideshow__branch__suborganisation__organisation=organisation
        )
        template_qs = template_qs.filter(organisation=organisation)

    for slideshow in slideshow_qs:
        if _slide_data_references_document(slideshow.slideshow_data, id_variants):
            slideshows.append(
                {"name": slideshow.name, "detail": _slideshow_location(slideshow)}
            )
            seen_slideshow_ids.add(slideshow.id)

    for version in version_qs:
        if version.slideshow_id in seen_slideshow_ids:
            continue
        if _slide_data_references_document(version.slideshow_data, id_variants):
            slideshows.append(
                {
                    "name": version.slideshow.name,
                    "detail": _slideshow_location(version.slideshow),
                }
            )
            seen_slideshow_ids.add(version.slideshow_id)

    templates = []
    for template in template_qs:
        if _slide_data_references_document(template.slide_data, id_variants):
            templates.append(
                {
                    "name": template.name,
                    "detail": _slide_template_location(template),
                }
            )

    # Global (org-less) templates are managed centrally and shared everywhere.
    for template in GlobalSlideTemplate.objects.only("id", "name", "slide_data"):
        if _slide_data_references_document(template.slide_data, id_variants):
            templates.append({"name": template.name, "detail": "Global template"})

    return slideshows, templates


class DocumentListView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def post(self, request, branch):
        # Returns a filtered and paginated list of media files
        # Get the organisation from the branch.
        organisation = branch.suborganisation.organisation

        # Fetch documents across all branches in the same organisation.
        # Organisations intentionally share media assets across branches, so access is org-wide here.
        docs = (
            Document.objects.filter(branch__suborganisation__organisation=organisation)
            .select_related("branch")
            .order_by("-uploaded_at")
        )

        # When a suborg-scoped media page asks for it, default to that
        # suborganisation's own media only. With include_shared=true also pull in
        # the organisation's shared "Global" media (which lives in the dedicated
        # Global suborganisation); those rows render read-only (see
        # is_owned_by_branch below).
        suborg = None
        suborg_id = request.query_params.get("suborg_id")
        if suborg_id:
            suborg = SubOrganisation.objects.filter(
                id=suborg_id, organisation=organisation
            ).first()
            if suborg:
                include_shared = request.query_params.get("include_shared") == "true"
                if include_shared:
                    docs = docs.filter(
                        Q(branch__suborganisation_id=suborg.id)
                        | Q(branch__suborganisation__name__iexact="Global")
                    )
                else:
                    docs = docs.filter(branch__suborganisation_id=suborg.id)

        # (Optional) Log the branch that was passed for auditing.
        logger.info(f"Document images fetched using branch id: {branch.id}")

        # JSON body input
        data = request.data

        title = data.get("title")
        if title:
            docs = docs.filter(title__icontains=title)

        category_ids_input = data.get("categories")
        if (
            category_ids_input is not None and category_ids_input != ""
        ):  # Check for None or empty string
            processed_category_ids = []
            if isinstance(category_ids_input, list):
                for cat_id in category_ids_input:
                    if str(cat_id).strip():  # Ensure not empty or just whitespace
                        try:
                            processed_category_ids.append(int(cat_id))
                        except (ValueError, TypeError):
                            logger.warning(
                                f"Invalid category ID '{cat_id}' in list, skipping."
                            )
            elif isinstance(category_ids_input, (str, int)):  # Single category ID
                if str(
                    category_ids_input
                ).strip():  # Ensure not empty or just whitespace
                    try:
                        processed_category_ids.append(int(category_ids_input))
                    except (ValueError, TypeError):
                        logger.warning(
                            f"Invalid single category ID '{category_ids_input}', skipping."
                        )
            # else: Unhandled type for category_ids_input, could log if necessary

            if processed_category_ids:
                docs = docs.filter(category_id__in=processed_category_ids)

        branch_ids = data.get("branches")
        if branch_ids:
            docs = docs.filter(branch_id__in=branch_ids)

        file_types = data.get("file_types")
        if file_types:
            docs = docs.filter(file_type__in=file_types)

        tag_ids = data.get("tags")
        if tag_ids:
            docs = docs.filter(tags__id__in=tag_ids).distinct()

        # Pagination
        DEFAULT_PAGE_SIZE = 10
        MAX_PAGE_SIZE = 100

        # Validate and sanitize page_size param
        try:
            page_size = int(request.query_params.get("page_size", DEFAULT_PAGE_SIZE))
        except ValueError:
            page_size = DEFAULT_PAGE_SIZE

        if page_size < 1:
            page_size = DEFAULT_PAGE_SIZE  # Fallback for negative or zero page_size
        elif page_size > MAX_PAGE_SIZE:
            page_size = MAX_PAGE_SIZE

        # Paginate the results.
        paginator = Paginator(docs, page_size)
        page_number = request.query_params.get("page", 1)
        page_obj = paginator.get_page(page_number)
        serializer = DocumentSerializer(
            page_obj.object_list,
            many=True,
            context={"request": request, "branch": branch, "suborg": suborg},
        )

        data = {
            "count": paginator.count,
            "num_pages": paginator.num_pages,
            "current_page": page_obj.number,
            "items_per_page": paginator.per_page,
            "next": page_obj.next_page_number() if page_obj.has_next() else None,
            "previous": (
                page_obj.previous_page_number() if page_obj.has_previous() else None
            ),
            "results": serializer.data,
        }
        return Response(data)


class DocumentAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, document_id):
        """Return metadata for a single document that belongs to the caller's organisation."""

        organisation = branch.suborganisation.organisation
        lookup = {
            "id": document_id,
            "branch__suborganisation__organisation": organisation,
        }

        if request.query_params.get("title_only") == "true":
            doc = get_object_or_404(Document.objects.only("id", "title"), **lookup)
            return Response({"id": doc.id, "title": doc.title}, status=200)

        if request.query_params.get("info") == "true":
            doc = get_object_or_404(
                Document.objects.select_related("branch__suborganisation"),
                **lookup,
            )
            branch_obj = doc.branch
            suborg = getattr(branch_obj, "suborganisation", None)
            org = getattr(suborg, "organisation", None)
            # file.size hits storage (a HEAD request against MinIO); only do it
            # here, on demand, never on the list endpoint. Tolerate failures.
            try:
                file_size = doc.file.size if doc.file else None
            except Exception:
                file_size = None
            slideshows, templates = find_document_usage(doc)
            return Response(
                {
                    "id": doc.id,
                    "title": doc.title,
                    "file_name": (doc.file.name or "").rsplit("/", 1)[-1],
                    "file_type": doc.file_type,
                    "file_size": file_size,
                    "uploaded_at": doc.uploaded_at,
                    "organisation": getattr(org, "name", None),
                    "suborganisation": getattr(suborg, "name", None),
                    "branch": getattr(branch_obj, "name", None),
                    # Where this file is used; same shape as the delete-blocked
                    # 409 payload so the frontend can reuse its renderer.
                    "usage": {
                        "slideshows": slideshows[:MAX_USAGE_NAMES],
                        "slideshows_total": len(slideshows),
                        "templates": templates[:MAX_USAGE_NAMES],
                        "templates_total": len(templates),
                    },
                },
                status=200,
            )

        doc = get_object_or_404(Document, **lookup)
        serializer = DocumentSerializer(
            doc, context={"request": request, "branch": branch}
        )
        return Response(serializer.data, status=200)

    @handle_branch_request
    def post(self, request, branch):
        """
        Upload a new document to a branch.
        Expects 'title' and 'file' in request, plus branch_id in data or query.
        Category and tag_names are optional
        """

        title = request.data.get("title")
        uploaded_file = request.FILES.get("file")
        category = request.data.get("category")
        tag_ids = request.data.getlist("tags[]") or []

        # Get organisation from the branch instead of user
        organisation = branch.suborganisation.organisation
        # Media tags available to this branch: organisation-level plus the
        # branch's own suborganisation-level tags.
        tags = Tag.objects.filter(
            Q(organisation=organisation, suborganisation__isnull=True)
            | Q(suborganisation=branch.suborganisation),
            id__in=tag_ids,
            domain=TaxonomyDomain.MEDIA,
        )

        if category:
            try:
                category = Category.objects.get(
                    Q(organisation=organisation, suborganisation__isnull=True)
                    | Q(suborganisation=branch.suborganisation),
                    id=category,
                    domain=TaxonomyDomain.MEDIA,
                )
            except Category.DoesNotExist:
                return Response(
                    {"error": "Category not found in your organisation."},
                    status=400,
                )

        if not title or not uploaded_file:
            return Response({"error": "Title and file are required"}, status=400)

        doc = Document(
            title=title,
            file=uploaded_file,
            branch=branch,
            category=category if category else None,
        )

        try:
            doc.full_clean()
            doc.save()
            doc.tags.set(
                tags
            )  # Many to many fields can't be instantiated directly on a new object

            return Response(
                DocumentSerializer(doc, context={"request": request}).data, status=201
            )
        except ValidationError as e:
            # Handle ValidationError properly
            if hasattr(e, "message_dict") and e.message_dict:
                message = e.message_dict.get("error", ["Validation error"])[0]
            elif hasattr(e, "messages") and e.messages:
                message = e.messages[0]
            else:
                message = str(e)
            return Response({"message": message}, status=400)
        except Exception as e:
            message = str(e)
            return Response({"message": message}, status=400)

    @handle_branch_request
    def patch(self, request, branch, document_id):
        """
        Update an existing document.
        """
        doc = get_object_or_404(Document, id=document_id, branch=branch)

        title = request.data.get("title")
        tag_ids = request.data.getlist("tags[]") or []
        category = request.data.get("category", None)

        if category:
            try:
                category = Category.objects.get(
                    Q(
                        organisation=branch.suborganisation.organisation,
                        suborganisation__isnull=True,
                    )
                    | Q(suborganisation=branch.suborganisation),
                    id=category,
                    domain=TaxonomyDomain.MEDIA,
                )
            except Category.DoesNotExist:
                return Response(
                    {"error": "Category not found in your organisation."},
                    status=400,
                )

        if not title:
            return Response({"error": "Title is required"}, status=400)

        doc.title = title
        doc.category = category

        # Get organisation from the branch instead of user
        organisation = branch.suborganisation.organisation
        # Media tags available to this branch: organisation-level plus the
        # branch's own suborganisation-level tags.
        tags = Tag.objects.filter(
            Q(organisation=organisation, suborganisation__isnull=True)
            | Q(suborganisation=branch.suborganisation),
            id__in=tag_ids,
            domain=TaxonomyDomain.MEDIA,
        )
        doc.tags.set(tags)

        try:
            doc.full_clean()
            doc.save()
            return Response(DocumentSerializer(doc, context={"request": request}).data)
        except ValidationError as e:
            # Handle ValidationError properly
            if hasattr(e, "message_dict") and e.message_dict:
                message = e.message_dict.get("error", ["Validation error"])[0]
            elif hasattr(e, "messages") and e.messages:
                message = e.messages[0]
            else:
                message = str(e)
            return Response({"message": message}, status=400)
        except Exception as e:
            message = str(e)
            return Response({"message": message}, status=400)

    @handle_branch_request
    def delete(self, request, branch, document_id):
        doc = get_object_or_404(Document, id=document_id, branch=branch)

        slideshows, templates = find_document_usage(doc)
        if slideshows or templates:
            return Response(
                {
                    # Short prose fallback for any caller that doesn't render
                    # the structured `usage` payload below.
                    "error": (f'"{doc.title}" is still in use and can\'t be deleted.'),
                    "usage": {
                        "title": doc.title,
                        # Each entry is {"name", "detail"}. Cap the listed items
                        # so the payload/UI stays small; the *_total counts let
                        # the UI show "and N more".
                        "slideshows": slideshows[:MAX_USAGE_NAMES],
                        "slideshows_total": len(slideshows),
                        "templates": templates[:MAX_USAGE_NAMES],
                        "templates_total": len(templates),
                    },
                },
                status=409,
            )

        doc.delete()
        return Response({"message": "Document deleted"}, status=204)


class DocumentFileView(APIView):
    """
    Example of a 'tokened' file download if you want to allow direct access
    with a secure link.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, document_id):
        token = request.query_params.get("token")
        branch_id = request.query_params.get("branch_id")
        if not token or not branch_id:
            raise Http404("Missing token or branch_id.")

        signer = TimestampSigner()
        try:
            value = signer.unsign(token, max_age=3600)
        except (SignatureExpired, BadSignature):
            raise Http404("Invalid or expired token.")

        expected = f"{document_id}:{branch_id}"
        if value != expected:
            raise Http404("Token mismatch.")

        branch = get_object_or_404(Branch, id=branch_id)
        doc = get_object_or_404(
            Document,
            id=document_id,
            branch__suborganisation__organisation=branch.suborganisation.organisation,
        )

        try:
            response = FileResponse(
                doc.file.open("rb"), content_type="application/octet-stream"
            )
            response["Content-Disposition"] = f'inline; filename="{doc.file.name}"'
            return response
        except Exception as e:
            logger.error(
                f"Error retrieving file for document {document_id}: {str(e)}",
                exc_info=True,
                extra={"document_id": document_id, "branch_id": branch_id},
            )
            raise Http404("File not found")


class DocumentFileTokenView(APIView):
    """
    Unified endpoint:

    1) If a Bearer token is present in the Authorization header:
       - We ignore DisplayWebsite (dw) and the API key checks.
       - We simply call get_branch_from_request(...) to ensure the user
         (or whoever is making the request) can access that branch.
       - We fetch the Document from that branch's organisation and return its URL.

    2) Otherwise (no Bearer token):
       - We look for `X-API-KEY`. If present & valid => OK.
       - If no API key => we use user-based auth (request.user).
       - We require ?id=<display_website_id> in query params to identify the branch.
       - We then fetch the Document from that branch’s organisation and return its URL.

    """

    permission_classes = [AllowAny]  # Because we do our own checks below.

    def get(self, request, document_id):
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            bearer_token = auth_header[len("Bearer ") :].strip()
            if not bearer_token:
                return Response({"detail": "Empty Bearer token."}, status=400)

            try:
                branch = get_branch_from_request(request)
            except ValueError as e:
                return Response({"detail": str(e)}, status=403)

            # Fetch the document from that branch’s organisation
            doc = get_object_or_404(
                Document,
                id=document_id,
                branch__suborganisation__organisation=branch.suborganisation.organisation,
            )

            media_url = getattr(settings, "MEDIA_URL", "")
            if media_url and media_url.startswith("http"):
                file_url = urljoin(media_url, doc.file.name)
            else:
                file_url = request.build_absolute_uri(doc.file.url)
            return Response({"file_url": file_url}, status=200)

        else:
            display_website_id = request.query_params.get("id")
            if not display_website_id:
                return Response(
                    {"detail": "Display website ID (param 'id') is required."},
                    status=400,
                )

            dw = get_object_or_404(DisplayWebsite, id=display_website_id)

            api_key_value = request.headers.get("X-API-KEY")
            if api_key_value:
                key_obj = SlideshowPlayerAPIKey.objects.filter(
                    key=api_key_value, is_active=True
                ).first()
                if not key_obj:
                    return Response(
                        {"detail": "Invalid or inactive API key."}, status=403
                    )
                # If the key is branch-limited, ensure it matches dw.branch
                if key_obj.branch:
                    if key_obj.branch != dw.branch:
                        return Response(
                            {"detail": "API key not valid for this branch."},
                            status=403,
                        )
                    key_org = key_obj.branch.suborganisation.organisation
                else:
                    # Unscoped keys must still match the display website's organisation
                    key_org = get_org_from_user(getattr(key_obj, "user", None))
                    if not key_org:
                        return Response(
                            {
                                "detail": "API key is not linked to an organisation and cannot access documents.",
                            },
                            status=403,
                        )
                    dw_org = dw.branch.suborganisation.organisation
                    if key_org != dw_org:
                        return Response(
                            {
                                "detail": "API key does not grant access to this organisation.",
                            },
                            status=403,
                        )
            else:
                if not request.user or not request.user.is_authenticated:
                    return Response({"detail": "Authentication required."}, status=401)

                if not user_can_access_branch(request.user, dw.branch):
                    return Response({"detail": "Not allowed."}, status=403)

            doc = get_object_or_404(
                Document,
                id=document_id,
                branch__suborganisation__organisation=dw.branch.suborganisation.organisation,
            )

            media_url = getattr(settings, "MEDIA_URL", "")
            if media_url and media_url.startswith("http"):
                file_url = urljoin(media_url, doc.file.name)
            else:
                file_url = request.build_absolute_uri(doc.file.url)
            return Response({"file_url": file_url}, status=200)


ALLOWED_IMAGE_TYPES = {"png", "jpeg", "svg", "gif", "WebP"}


class DocumentBase64View(APIView):
    """
    Returns the raw file bytes of a document as a base64 data-URI.

    This avoids browser CORS restrictions when loading images from S3 into
    a canvas (e.g. the TUI image editor), because the fetch is performed
    server-side by Django and the result is returned to the authenticated
    caller as plain JSON.

    Only image file types are permitted; PDFs, videos, etc. are rejected.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, document_id):
        organisation = branch.suborganisation.organisation
        doc = get_object_or_404(
            Document,
            id=document_id,
            branch__suborganisation__organisation=organisation,
        )

        if doc.file_type not in ALLOWED_IMAGE_TYPES:
            return Response(
                {"error": "Only image documents can be fetched as base64."},
                status=400,
            )

        try:
            with doc.file.open("rb") as f:
                data = f.read()
        except Exception as e:
            logger.error(
                f"Failed to read file for document {document_id}: {e}", exc_info=True
            )
            return Response({"error": "Could not read file."}, status=500)

        mime_type, _ = mimetypes.guess_type(doc.file.name)
        if not mime_type:
            mime_type = "image/png"

        b64 = base64.b64encode(data).decode("utf-8")
        data_uri = f"data:{mime_type};base64,{b64}"
        return Response({"base64": data_uri, "mime_type": mime_type}, status=200)
