"""Wayfinding systems: the editor API (WAYFINDING_SPEC.md §9)."""

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import (
    WAYFINDING_LANGUAGES,
    Document,
    WayfindingHoursException,
    WayfindingSystem,
)
from app.permissions import handle_branch_request
from app.utils import convert_pdf_to_png
from app.wayfinding import hours, images, services, usage

MAX_PDF_IMPORT_PAGES = 20


def _usage_response(system, details):
    return Response(
        {
            "error": f'"{system.name}" is still in use and can\'t be deleted.',
            "usage": {"title": system.name, **details},
        },
        status=409,
    )


class WayfindingSystemListAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        return Response(services.system_summaries(branch, request))

    @handle_branch_request
    def post(self, request, branch):
        name = (request.data.get("name") or "").strip()
        if not name:
            return Response({"errors": ["Name is required."]}, status=400)
        if len(name) > 255:
            return Response(
                {"errors": ["Name must be at most 255 characters."]}, status=400
            )
        if WayfindingSystem.objects.filter(branch=branch, name__iexact=name).exists():
            return Response(
                {"errors": [f'A wayfinding system named "{name}" already exists.']},
                status=400,
            )
        language = request.data.get("default_language") or "da"
        if language not in WAYFINDING_LANGUAGES:
            return Response({"errors": ["Unsupported language."]}, status=400)
        system = services.create_system(branch, name, language)
        return Response(services.serialize_system(system, request), status=201)


class WayfindingSystemDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, pk):
        system = get_object_or_404(WayfindingSystem, pk=pk, branch=branch)
        return Response(services.serialize_system(system, request))

    @handle_branch_request
    def put(self, request, branch, pk):
        system = get_object_or_404(WayfindingSystem, pk=pk, branch=branch)
        force = str(request.query_params.get("force", "")).lower() == "true"
        try:
            result = services.save_system(system, request.data, force=force)
        except services.ConflictError:
            return Response(
                {
                    "error": "This wayfinding system was saved by someone else "
                    "since you opened it.",
                    "updated_at": system.updated_at.isoformat(),
                },
                status=409,
            )
        except services.SaveError as error:
            return Response({"errors": error.errors}, status=400)
        system.refresh_from_db()
        return Response(
            {**services.serialize_system(system, request), "id_map": result["id_map"]}
        )

    @handle_branch_request
    def delete(self, request, branch, pk):
        system = get_object_or_404(WayfindingSystem, pk=pk, branch=branch)
        details = usage.system_usage(system)
        if details["display_groups"] or details["slideshows"]:
            return _usage_response(system, details)
        services.delete_system(system)
        return Response(status=204)


class WayfindingSystemDuplicateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def post(self, request, branch, pk):
        system = get_object_or_404(WayfindingSystem, pk=pk, branch=branch)
        copy = services.duplicate_system(system)
        return Response(services.serialize_system(copy, request), status=201)


class WayfindingPDFImportAPIView(APIView):
    """Turn PDF floor plan pages into high-resolution map images.

    Without "pages", returns the page count and thumbnails to choose from.
    With "pages" (comma-separated, 0-based), renders each page and stores it
    as a PNG Document in the branch's media library.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def post(self, request, branch):
        upload = request.FILES.get("file")
        if upload is None:
            return Response({"errors": ["A PDF file is required."]}, status=400)
        data = upload.read()
        try:
            page_count = images.pdf_page_count(data)
        except Exception:
            return Response({"errors": ["The file isn't a readable PDF."]}, status=400)

        pages = request.data.get("pages")
        if not pages:
            return Response(
                {"page_count": page_count, "pages": images.pdf_thumbnails(data)}
            )

        try:
            indexes = [int(p) for p in str(pages).split(",") if p.strip() != ""]
        except ValueError:
            return Response({"errors": ["Pages must be page numbers."]}, status=400)
        if not indexes or len(indexes) > MAX_PDF_IMPORT_PAGES:
            return Response(
                {
                    "errors": [
                        f"Choose between 1 and {MAX_PDF_IMPORT_PAGES} pages to import."
                    ]
                },
                status=400,
            )
        if any(index < 0 or index >= page_count for index in indexes):
            return Response({"errors": ["The PDF doesn't have that page."]}, status=400)

        title = (request.data.get("title") or upload.name.rsplit(".", 1)[0]).strip()
        created = []
        with transaction.atomic():
            for index in indexes:
                upload.seek(0)
                png = convert_pdf_to_png(
                    upload,
                    page_index=index,
                    max_edge=images.PDF_IMPORT_MAX_EDGE,
                    name_suffix=f"-page-{index + 1}",
                )
                if png is None:
                    return Response(
                        {"errors": [f"Page {index + 1} couldn't be converted."]},
                        status=400,
                    )
                document = Document.objects.create(
                    title=f"{title} – {index + 1}"[:255], file=png, branch=branch
                )
                created.append(
                    {"index": index, "document": document.id, "title": document.title}
                )
        return Response({"documents": created}, status=201)


class WayfindingHoursExceptionListAPIView(APIView):
    """Opening hour exceptions, saved on their own (not with the editor)."""

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, system_pk):
        system = get_object_or_404(WayfindingSystem, pk=system_pk, branch=branch)
        exceptions = WayfindingHoursException.objects.filter(
            system=system
        ).prefetch_related("pois")
        return Response([services.serialize_exception(e) for e in exceptions])

    @handle_branch_request
    def post(self, request, branch, system_pk):
        system = get_object_or_404(WayfindingSystem, pk=system_pk, branch=branch)
        cleaned, errors = hours.clean_exception(system, request.data)
        if errors:
            return Response({"errors": errors}, status=400)
        pois = cleaned.pop("pois")
        with transaction.atomic():
            exception = WayfindingHoursException.objects.create(
                system=system, **cleaned
            )
            exception.pois.set(pois)
        services.notify_screens(system)
        return Response(services.serialize_exception(exception), status=201)


class WayfindingHoursExceptionDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def _get(self, branch, system_pk, pk):
        system = get_object_or_404(WayfindingSystem, pk=system_pk, branch=branch)
        return system, get_object_or_404(WayfindingHoursException, pk=pk, system=system)

    @handle_branch_request
    def put(self, request, branch, system_pk, pk):
        system, exception = self._get(branch, system_pk, pk)
        cleaned, errors = hours.clean_exception(system, request.data, exception)
        if errors:
            return Response({"errors": errors}, status=400)
        pois = cleaned.pop("pois")
        with transaction.atomic():
            for field, value in cleaned.items():
                setattr(exception, field, value)
            exception.save()
            exception.pois.set(pois)
        services.notify_screens(system)
        return Response(services.serialize_exception(exception))

    @handle_branch_request
    def delete(self, request, branch, system_pk, pk):
        system, exception = self._get(branch, system_pk, pk)
        exception.delete()
        services.notify_screens(system)
        return Response(status=204)
