from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    Document,
    Organisation,
    OrganisationMembership,
    Slideshow,
    SubOrganisation,
    WayfindingHoursException,
    WayfindingMap,
    WayfindingPOI,
    WayfindingScreen,
    WayfindingSystem,
)
from app.tests.wayfinding_helpers import WayfindingTestMixin, pdf_bytes
from app.wayfinding import services
from app.wayfinding.images import render_display_image


def corridor():
    return {
        "nodes": [
            {"id": "a", "x": 0.1, "y": 0.5},
            {"id": "b", "x": 0.9, "y": 0.5},
        ],
        "edges": [{"id": "ab", "a": "a", "b": "b"}],
    }


class WayfindingAPITestCase(WayfindingTestMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin)
        self.image = self.make_document("ground.png", width=1000, height=500)

    def url(self, path=""):
        return f"/api/wayfinding-systems/{path}?branch_id={self.branch.id}"

    def create(self, name="Mall"):
        response = self.client.post(self.url(), {"name": name}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def basic_payload(self, system):
        categories = system["categories"]
        return {
            **system,
            "maps": [
                {
                    "id": "tmp-map",
                    "name": "Ground floor",
                    "image": self.image.id,
                    "level": 0,
                    "kind": "indoor",
                    "metres_per_width": 50,
                    "rotation": 0,
                    "walkways": corridor(),
                }
            ],
            "screens": [
                {
                    "id": "tmp-screen",
                    "map": "tmp-map",
                    "name": "Entrance",
                    "x": 0.1,
                    "y": 0.55,
                    "rotation": 90,
                    "display": None,
                }
            ],
            "pois": [
                {
                    "id": "tmp-poi",
                    "map": "tmp-map",
                    "name": "Toilet",
                    "x": 0.9,
                    "y": 0.55,
                    "category": categories[3]["id"],
                }
            ],
            "connectors": [],
        }

    def save(self, system_id, payload, expect=200, force=False):
        url = self.url(f"{system_id}/")
        if force:
            url += "&force=true"
        response = self.client.put(url, payload, format="json")
        self.assertEqual(response.status_code, expect, response.data)
        return response.data


class SystemCrudTests(WayfindingAPITestCase):
    def test_create_adds_default_categories(self):
        system = self.create()
        names = [c["name"] for c in system["categories"]]
        self.assertIn("Toiletter", names)
        toilets = next(c for c in system["categories"] if c["name"] == "Toiletter")
        self.assertTrue(toilets["is_amenity"])
        self.assertEqual(toilets["translations"], {"en": {"name": "Toilets"}})

    def test_create_requires_unique_name(self):
        self.create("Mall")
        response = self.client.post(self.url(), {"name": "mall"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_save_maps_temporary_ids_and_computes_routes(self):
        system = self.create()
        saved = self.save(system["id"], self.basic_payload(system))
        map_id = saved["id_map"]["tmp-map"]
        screen_id = saved["id_map"]["tmp-screen"]
        poi_id = saved["id_map"]["tmp-poi"]
        self.assertEqual(saved["maps"][0]["id"], map_id)
        self.assertEqual(saved["maps"][0]["image_width"], 1000)
        self.assertEqual(saved["maps"][0]["image_height"], 500)
        self.assertTrue(saved["maps"][0]["display_image_url"])
        stored = WayfindingSystem.objects.get(pk=system["id"])
        route = stored.routes[str(screen_id)][str(poi_id)][0]
        self.assertEqual(route["kind"], "default")
        self.assertTrue(route["calibrated"])
        self.assertEqual(stored.issue_count, 0)

    def test_saving_again_keeps_ids(self):
        system = self.create()
        saved = self.save(system["id"], self.basic_payload(system))
        screen = WayfindingScreen.objects.get()
        poi = WayfindingPOI.objects.get()
        exception = WayfindingHoursException.objects.create(
            system_id=system["id"], date_from="2026-12-25", date_to="2026-12-25"
        )
        exception.pois.add(poi)
        saved["pois"][0]["name"] = "WC"
        again = self.save(system["id"], saved)
        self.assertEqual(again["id_map"], {})
        self.assertEqual(WayfindingScreen.objects.get().pk, screen.pk)
        self.assertEqual(WayfindingPOI.objects.get().name, "WC")
        self.assertEqual(list(exception.pois.all()), [WayfindingPOI.objects.get()])

    def test_removed_objects_are_deleted(self):
        system = self.create()
        saved = self.save(system["id"], self.basic_payload(system))
        saved["pois"] = []
        saved["categories"] = saved["categories"][:2]
        again = self.save(system["id"], saved)
        self.assertEqual(again["pois"], [])
        self.assertEqual(len(again["categories"]), 2)

    def test_new_row_can_reuse_a_removed_name(self):
        system = self.create()
        saved = self.save(system["id"], self.basic_payload(system))
        old_map = saved["maps"][0]["id"]
        saved["maps"][0]["id"] = "tmp-new"
        saved["screens"][0]["map"] = "tmp-new"
        saved["pois"][0]["map"] = "tmp-new"
        again = self.save(system["id"], saved)
        self.assertNotEqual(again["maps"][0]["id"], old_map)
        self.assertEqual(again["maps"][0]["name"], "Ground floor")
        self.assertFalse(WayfindingMap.objects.filter(pk=old_map).exists())

    def test_validation_errors(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["screens"][0]["x"] = 1.5
        payload["pois"][0]["category"] = "nope"
        payload["maps"][0]["walkways"]["edges"].append(
            {"id": "bad", "a": "a", "b": "missing"}
        )
        errors = self.save(system["id"], payload, expect=400)["errors"]
        self.assertTrue(any("x must be" in e for e in errors), errors)
        self.assertTrue(any("category is required" in e for e in errors), errors)
        self.assertTrue(any("missing node" in e for e in errors), errors)
        self.assertFalse(WayfindingMap.objects.exists())

    def test_entrance_direction_is_saved_and_validated(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["pois"][0]["entrance_direction"] = 270
        saved = self.save(system["id"], payload)
        self.assertEqual(saved["pois"][0]["entrance_direction"], 270)
        self.assertEqual(
            services.snapshot(WayfindingSystem.objects.get())["pois"][0]["entrance"],
            270,
        )
        saved["pois"][0]["entrance_direction"] = None
        again = self.save(system["id"], saved)
        self.assertIsNone(again["pois"][0]["entrance_direction"])
        again["pois"][0]["entrance_direction"] = 360
        errors = self.save(system["id"], again, expect=400)["errors"]
        self.assertTrue(any("entrance" in e for e in errors), errors)

    def test_outline_doors_and_marker_are_saved(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["maps"][0]["poi_marker"] = "none"
        outline = [{"x": 0.85, "y": 0.6}, {"x": 0.95, "y": 0.6}, {"x": 0.9, "y": 0.7}]
        payload["pois"][0].update(
            outline=outline,
            doors=[{"x": 0.9, "y": 0.6, "direction": 180}],
            marker="text",
        )
        saved = self.save(system["id"], payload)
        self.assertEqual(saved["maps"][0]["poi_marker"], "none")
        self.assertEqual(saved["pois"][0]["outline"], outline)
        door = {"x": 0.9, "y": 0.6, "direction": 180}
        self.assertEqual(saved["pois"][0]["doors"], [door])
        self.assertEqual(saved["pois"][0]["marker"], "text")
        snap = services.snapshot(WayfindingSystem.objects.get())
        self.assertEqual(snap["pois"][0]["doors"], [door])
        # The route ends at the door, not the pin.
        route = WayfindingSystem.objects.get().routes
        points = next(iter(next(iter(route.values())).values()))[0]["legs"][0]
        self.assertEqual(points["points"][-1], [0.9, 0.6])

    def test_entrances_replace_the_entrance_direction(self):
        system = self.create()
        payload = self.basic_payload(system)
        # Even a direction that would be invalid on its own doesn't block saving.
        payload["pois"][0].update(entrance_direction=360, doors=[{"x": 0.9, "y": 0.6}])
        saved = self.save(system["id"], payload)
        self.assertIsNone(saved["pois"][0]["entrance_direction"])

    def test_outline_doors_and_marker_are_validated(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["maps"][0]["poi_marker"] = "flag"
        payload["pois"][0].update(
            outline=[{"x": 0.1, "y": 0.1}, {"x": 0.2, "y": 0.2}],
            doors=[{"x": 2, "y": 0.5}],
            marker="banner",
        )
        errors = self.save(system["id"], payload, expect=400)["errors"]
        self.assertTrue(any("place marker" in e for e in errors), errors)
        self.assertTrue(any("at least 3 points" in e for e in errors), errors)
        self.assertTrue(any("entrances: x must be" in e for e in errors), errors)
        self.assertTrue(any("unknown marker" in e for e in errors), errors)

        payload["pois"][0]["doors"] = [{"x": 0.9, "y": 0.6, "direction": 360}]
        errors = self.save(system["id"], payload, expect=400)["errors"]
        self.assertTrue(any("entrances: rotation must be" in e for e in errors), errors)

    def test_map_image_from_another_organisation_is_rejected(self):
        other_org = Organisation.objects.create(name="Other")
        other_branch = Branch.objects.create(
            name="B",
            suborganisation=SubOrganisation.objects.create(
                name="S", organisation=other_org
            ),
        )
        foreign = self.make_document("x.png", branch=other_branch)
        system = self.create()
        payload = self.basic_payload(system)
        payload["maps"][0]["image"] = foreign.id
        self.save(system["id"], payload, expect=400)

    def test_conflict_when_saved_by_someone_else(self):
        system = self.create()
        first = self.save(system["id"], self.basic_payload(system))
        stale = {**first}
        self.save(system["id"], first)
        response = self.client.put(self.url(f"{system['id']}/"), stale, format="json")
        self.assertEqual(response.status_code, 409)
        self.save(system["id"], stale, force=True)

    def test_display_link_must_be_in_branch_and_unique(self):
        display = DisplayWebsite.objects.create(name="Kiosk", branch=self.branch)
        system = self.create()
        payload = self.basic_payload(system)
        payload["screens"][0]["display"] = display.id
        payload["screens"].append(
            {**payload["screens"][0], "id": "tmp-2", "name": "Second"}
        )
        errors = self.save(system["id"], payload, expect=400)["errors"]
        self.assertTrue(any("one screen marker" in e for e in errors), errors)

    def test_moving_a_display_between_markers(self):
        display = DisplayWebsite.objects.create(name="Kiosk", branch=self.branch)
        system = self.create()
        payload = self.basic_payload(system)
        payload["screens"].append(
            {**payload["screens"][0], "id": "tmp-2", "name": "Second"}
        )
        payload["screens"][0]["display"] = display.id
        saved = self.save(system["id"], payload)
        saved["screens"][0]["display"], saved["screens"][1]["display"] = (
            None,
            display.id,
        )
        again = self.save(system["id"], saved)
        displays = {s["name"]: s["display"] for s in again["screens"]}
        self.assertEqual(displays, {"Entrance": None, "Second": display.id})

    def test_reference_map_rotation_is_zero(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["maps"][0]["rotation"] = 90
        saved = self.save(system["id"], payload)
        self.assertEqual(saved["maps"][0]["rotation"], 0)
        self.assertEqual(saved["reference_map"], saved["maps"][0]["id"])

    def test_display_settings_are_validated(self):
        system = self.create()
        payload = self.basic_payload(system)
        payload["display_settings"] = {"idle_timeout": 5}
        self.save(system["id"], payload, expect=400)
        payload["display_settings"] = {"idle_timeout": 60, "panel_side": "right"}
        saved = self.save(system["id"], payload)
        self.assertEqual(saved["display_settings"]["idle_timeout"], 60)
        self.assertEqual(saved["display_settings"]["map_dim"], 0.15)

    def test_list_summaries(self):
        system = self.create()
        self.save(system["id"], self.basic_payload(system))
        rows = self.client.get(self.url()).data
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["map_count"], 1)
        self.assertEqual(rows[0]["screen_count"], 1)
        self.assertEqual(rows[0]["poi_count"], 1)
        self.assertTrue(rows[0]["thumbnail_url"])

    def test_other_branch_cannot_read(self):
        system = self.create()
        stranger = User.objects.create_user(username="stranger")
        other_branch = Branch.objects.create(name="Other", suborganisation=self.suborg)
        OrganisationMembership.objects.create(
            user=stranger,
            organisation=self.org,
            suborganisation=self.suborg,
            branch=other_branch,
            role="employee",
        )
        self.client.force_authenticate(user=stranger)
        response = self.client.get(self.url(f"{system['id']}/"))
        self.assertEqual(response.status_code, 403)

    def test_employee_can_edit(self):
        employee = User.objects.create_user(username="employee")
        OrganisationMembership.objects.create(
            user=employee,
            organisation=self.org,
            suborganisation=self.suborg,
            branch=self.branch,
            role="employee",
        )
        self.client.force_authenticate(user=employee)
        system = self.create()
        self.save(system["id"], self.basic_payload(system))


class DeleteAndDuplicateTests(WayfindingAPITestCase):
    def test_delete_unused_system(self):
        system = self.create()
        self.save(system["id"], self.basic_payload(system))
        response = self.client.delete(self.url(f"{system['id']}/"))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(WayfindingSystem.objects.exists())

    def test_delete_is_blocked_while_in_use(self):
        system = self.create()
        DisplayWebsiteGroup.objects.create(
            name="Kiosks",
            branch=self.branch,
            default_wayfinding_system_id=system["id"],
        )
        Slideshow.objects.create(
            name="Draft",
            branch=self.branch,
            slideshow_data={
                "slides": [
                    {
                        "elements": [
                            {"type": "wayfinding", "wayfindingSystemId": system["id"]}
                        ]
                    }
                ]
            },
        )
        response = self.client.delete(self.url(f"{system['id']}/"))
        self.assertEqual(response.status_code, 409)
        usage = response.data["usage"]
        self.assertEqual(usage["display_groups"], [{"name": "Kiosks", "detail": ""}])
        self.assertEqual(usage["slideshows"], [{"name": "Draft", "detail": ""}])

    def test_duplicate_copies_everything_but_display_links(self):
        display = DisplayWebsite.objects.create(name="Kiosk", branch=self.branch)
        system = self.create()
        payload = self.basic_payload(system)
        payload["screens"][0]["display"] = display.id
        self.save(system["id"], payload)
        response = self.client.post(self.url(f"{system['id']}/duplicate/"))
        self.assertEqual(response.status_code, 201)
        copy = response.data
        self.assertEqual(copy["name"], "Mall (Copy)")
        self.assertEqual(len(copy["maps"]), 1)
        self.assertEqual(copy["screens"][0]["display"], None)
        self.assertEqual(len(copy["pois"]), 1)
        copy_system = WayfindingSystem.objects.get(pk=copy["id"])
        self.assertTrue(copy_system.routes)

    def test_duplicate_keeps_the_original_display_image(self):
        system = self.create()
        self.save(system["id"], self.basic_payload(system))
        original = WayfindingMap.objects.get().display_image
        response = self.client.post(self.url(f"{system['id']}/duplicate/"))
        self.assertEqual(response.status_code, 201)
        copy = WayfindingMap.objects.get(system_id=response.data["id"])
        self.assertNotEqual(copy.display_image.name, original.name)
        self.assertTrue(original.storage.exists(original.name))
        self.assertTrue(copy.display_image.storage.exists(copy.display_image.name))


class DisplayImageTests(WayfindingAPITestCase):
    def test_maps_with_the_same_image_get_their_own_file(self):
        # S3 storage overwrites files with the same name, so the names must
        # differ even when the storage wouldn't rename them.
        names = {render_display_image(self.image)[0].name for _ in range(2)}
        self.assertEqual(len(names), 2)


class PDFImportTests(WayfindingAPITestCase):
    def test_thumbnails_without_pages(self):
        response = self.client.post(
            self.url("pdf-pages/"),
            {"file": SimpleUploadedFile("plan.pdf", pdf_bytes(pages=3))},
            format="multipart",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["page_count"], 3)
        self.assertTrue(
            response.data["pages"][0]["thumbnail"].startswith("data:image/png")
        )

    def test_import_renders_pages_at_high_resolution(self):
        response = self.client.post(
            self.url("pdf-pages/"),
            {
                "file": SimpleUploadedFile("plan.pdf", pdf_bytes(pages=3)),
                "pages": "0,2",
                "title": "Mall",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 201, response.data)
        documents = response.data["documents"]
        self.assertEqual([d["index"] for d in documents], [0, 2])
        document = Document.objects.get(pk=documents[1]["document"])
        self.assertEqual(document.file_type, "png")
        self.assertEqual(document.title, "Mall – 3")
        from app.wayfinding.images import intrinsic_size

        width, height = intrinsic_size(document)
        self.assertEqual(height, 6000)

    def test_rejects_missing_page(self):
        response = self.client.post(
            self.url("pdf-pages/"),
            {"file": SimpleUploadedFile("plan.pdf", pdf_bytes(pages=1)), "pages": "4"},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)


class DocumentUsageTests(WayfindingAPITestCase):
    def test_map_image_delete_is_blocked_with_usage(self):
        system = self.create()
        self.save(system["id"], self.basic_payload(system))
        response = self.client.delete(
            f"/api/documents/{self.image.id}/?branch_id={self.branch.id}"
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.data["usage"]["wayfinding"],
            [{"name": "Mall", "detail": "Map: Ground floor"}],
        )


class ServiceTests(WayfindingTestMixin, APITestCase):
    def test_snapshot_matches_routing_format(self):
        system = services.create_system(self.branch, "Mall")
        floor = self.make_map(system, walkways=corridor(), image_width=100)
        snap = services.snapshot(system)
        self.assertEqual(snap["maps"][0]["id"], floor.id)
        self.assertEqual(snap["maps"][0]["walkways"], corridor())
