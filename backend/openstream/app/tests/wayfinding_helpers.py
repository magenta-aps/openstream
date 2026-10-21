"""Shared fixtures for the wayfinding tests."""

import shutil
import tempfile

import fitz
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from app.models import (
    Branch,
    Document,
    Organisation,
    OrganisationMembership,
    SubOrganisation,
    WayfindingCategory,
    WayfindingMap,
    WayfindingSystem,
)


def png_bytes(width=200, height=100):
    """A blank PNG of the given size."""
    pixmap = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, width, height), False)
    pixmap.clear_with(255)
    return pixmap.tobytes("png")


def pdf_bytes(pages=2, width=595, height=842):
    """A PDF with `pages` blank pages, each labelled with its number."""
    doc = fitz.open()
    for number in range(pages):
        page = doc.new_page(width=width, height=height)
        page.insert_text((72, 72), f"Floor {number}")
    data = doc.tobytes()
    doc.close()
    return data


class WayfindingTestMixin:
    """Org, branch, an org admin and file storage on disk for each test."""

    def setUp(self):
        super().setUp()
        self.media_root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)
        storage_settings = override_settings(
            MEDIA_ROOT=self.media_root,
            STORAGES={
                "default": {
                    "BACKEND": "django.core.files.storage.FileSystemStorage",
                },
                "staticfiles": {
                    "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
                },
            },
        )
        storage_settings.enable()
        self.addCleanup(storage_settings.disable)

        self.org = Organisation.objects.create(name="Org")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg", organisation=self.org
        )
        self.branch = Branch.objects.create(name="Branch", suborganisation=self.suborg)
        self.admin = User.objects.create_user(username="admin", password="pw")
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )

    def make_document(self, name="plan.png", width=200, height=100, branch=None):
        return Document.objects.create(
            title=name,
            file=SimpleUploadedFile(name, png_bytes(width, height)),
            branch=branch or self.branch,
        )

    def make_system(self, name="Mall", branch=None, **kwargs):
        return WayfindingSystem.objects.create(
            name=name, branch=branch or self.branch, **kwargs
        )

    def make_map(self, system, name="Ground floor", image=None, **kwargs):
        image = image or self.make_document()
        return WayfindingMap.objects.create(
            system=system, name=name, image=image, **kwargs
        )

    def make_category(self, system, name="Shops", **kwargs):
        return WayfindingCategory.objects.create(system=system, name=name, **kwargs)
