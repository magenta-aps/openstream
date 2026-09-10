import json

from django.contrib.auth.models import User
from django.db import connection
from django.test import SimpleTestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    Category,
    DisplayWebsiteGroup,
    Organisation,
    OrganisationMembership,
    SlideTemplate,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SlideshowVersion,
    SubOrganisation,
    Tag,
    TaxonomyDomain,
)
from app.tests.helpers import working_copy_deck_reads
from app.utils import query_flag


class SlideTemplateCrossTenantTests(APITestCase):
    """
    Regression tests for a tenant-isolation gap in SlideTemplateAPIView:
    .post/.patch used to hand `suborganisation_id`/`parent_template_id`/
    `category_id`/`tag_ids` straight to SlideTemplateSerializer, whose
    querysets for those fields aren't scoped to the organisation being
    written to. An org_admin of one org could smuggle in a pk belonging to
    a different org (e.g. attach their template to another org's
    suborganisation, or tag it with another org's category), even though
    the top-level `organisation_id`/`?organisation_id=` check only ever
    verified they administer their own org.
    """

    def setUp(self):
        self.org_a = Organisation.objects.create(name="Org A")
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_b = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.org_b
        )
        self.category_b = Category.objects.create(
            name="Org B category",
            organisation=self.org_b,
            domain=TaxonomyDomain.TEMPLATE,
        )
        self.tag_b = Tag.objects.create(
            name="Org B tag", organisation=self.org_b, domain=TaxonomyDomain.TEMPLATE
        )

        self.org_a_admin = User.objects.create_user(
            username="org_a_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.org_a_admin, organisation=self.org_a, role="org_admin"
        )

        self.client.force_authenticate(user=self.org_a_admin)

    def test_post_ignores_another_orgs_suborganisation(self):
        response = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org_a.id}",
            {
                "name": "Injected template",
                "suborganisation_id": self.suborg_b.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        created = SlideTemplate.objects.get(name="Injected template")
        self.assertEqual(created.organisation, self.org_a)
        self.assertIsNone(
            created.suborganisation,
            "org_a_admin was able to attach a new template to Org B's "
            "suborganisation via the org-scoped endpoint.",
        )

    def test_patch_cannot_move_own_template_into_another_orgs_suborganisation(self):
        template = SlideTemplate.objects.create(
            organisation=self.org_a, name="Org A template"
        )

        response = self.client.patch(
            f"/api/slide-templates/{template.id}/",
            {"suborganisation_id": self.suborg_b.id},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        template.refresh_from_db()
        self.assertIsNone(
            template.suborganisation,
            "org_a_admin was able to re-scope their own template onto Org "
            "B's suborganisation via PATCH.",
        )

    def test_post_rejects_another_orgs_category(self):
        response = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org_a.id}",
            {"name": "Mislabeled template", "category_id": self.category_b.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            SlideTemplate.objects.filter(name="Mislabeled template").exists()
        )

    def test_post_rejects_another_orgs_tag(self):
        response = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org_a.id}",
            {"name": "Mistagged template", "tag_ids": [self.tag_b.id]},
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            SlideTemplate.objects.filter(name="Mistagged template").exists()
        )

    def test_patch_rejects_another_orgs_category(self):
        template = SlideTemplate.objects.create(
            organisation=self.org_a, name="Org A template"
        )

        response = self.client.patch(
            f"/api/slide-templates/{template.id}/",
            {"category_id": self.category_b.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        template.refresh_from_db()
        self.assertIsNone(
            template.category,
            "org_a_admin was able to tag their template with Org B's "
            "category via PATCH.",
        )

    def test_patch_rejects_another_orgs_tag(self):
        template = SlideTemplate.objects.create(
            organisation=self.org_a, name="Org A template"
        )

        response = self.client.patch(
            f"/api/slide-templates/{template.id}/",
            {"tag_ids": [self.tag_b.id]},
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        template.refresh_from_db()
        self.assertFalse(
            template.tags.filter(pk=self.tag_b.id).exists(),
            "org_a_admin was able to tag their template with Org B's " "tag via PATCH.",
        )

    def test_post_still_creates_a_normal_org_level_template(self):
        response = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org_a.id}",
            {"name": "Legit template"},
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        created = SlideTemplate.objects.get(name="Legit template")
        self.assertEqual(created.organisation, self.org_a)
        self.assertIsNone(created.suborganisation)


class EmployeeUsesSuborgTemplateFlowTests(APITestCase):
    """End-to-end regression for the template-authoring flow across all three
    roles, guarding against the bug where an employee could no longer use a
    suborganisation's templates and slide authoring broke for them.

    The realistic flow, and where the backend actually gates it:

      1. org_admin creates an ORGANISATION-level SlideTemplate
         (POST /api/slide-templates/?organisation_id=...).
      2. suborg_admin derives a SUBORG-level SlideTemplate from it
         (POST /api/suborg-templates/  {suborg_id, parent_template_id}).
      3. employee READS that suborg template
         (GET /api/suborg-templates/?suborg_id=... and the detail route).
         This is the step that regressed: the frontend builds a slide from the
         fetched template, so if the read is 403 the whole authoring flow is
         dead for employees. The employee reaches it purely through a branch
         membership under the suborg (user_can_access_suborg admits branch
         members), never suborg-management rights.
      4. employee creates a Slideshow in their branch and stores a slide built
         from the template's slide_data
         (POST /api/manage_content/?branch_id=...). The backend just persists
         the JSON the frontend composed.

    The employee holds NO admin role -- only `employee` on a branch under the
    suborg -- so the test fails if template reads are ever narrowed back to
    admins.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        # The employee's branch lives under that suborg: that membership is the
        # only thing entitling them to the suborg's templates.
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

        self.org_admin = User.objects.create_user(
            username="org_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.org_admin, organisation=self.org, role="org_admin"
        )

        self.suborg_admin = User.objects.create_user(
            username="suborg_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.suborg_admin,
            organisation=self.org,
            suborganisation=self.suborg,
            role="suborg_admin",
        )

        self.employee = User.objects.create_user(
            username="employee", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.employee,
            organisation=self.org,
            suborganisation=self.suborg,
            branch=self.branch,
            role="employee",
        )

    def test_full_flow_employee_can_author_from_a_suborg_template(self):
        # 1. org_admin creates an organisation-level template.
        self.client.force_authenticate(user=self.org_admin)
        org_template_slide = {
            "elements": [{"type": "text", "content": "From org template"}]
        }
        resp = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org.id}",
            {"name": "Org template", "slide_data": org_template_slide},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        org_template_id = resp.data["id"]

        # 2. suborg_admin derives a suborg template from it.
        self.client.force_authenticate(user=self.suborg_admin)
        resp = self.client.post(
            "/api/suborg-templates/",
            {
                "suborg_id": self.suborg.id,
                "parent_template_id": org_template_id,
                "name": "Suborg template",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        suborg_template_id = resp.data["id"]
        self.assertEqual(resp.data["suborganisation"]["id"], self.suborg.id)

        # 3. employee reads the suborg template -- the step that regressed.
        self.client.force_authenticate(user=self.employee)

        list_resp = self.client.get(
            f"/api/suborg-templates/?suborg_id={self.suborg.id}"
        )
        self.assertEqual(
            list_resp.status_code,
            200,
            f"employee could not list the suborg's templates: {list_resp.data}",
        )
        self.assertIn(
            suborg_template_id,
            [t["id"] for t in list_resp.data],
            "the derived suborg template was not visible to the employee.",
        )

        detail_resp = self.client.get(f"/api/suborg-templates/{suborg_template_id}/")
        self.assertEqual(
            detail_resp.status_code,
            200,
            f"employee could not read the suborg template detail: {detail_resp.data}",
        )
        # The slide_data the frontend needs to build the slide is present and
        # carried through from the org template.
        template_slide = detail_resp.data["slide_data"]
        self.assertEqual(template_slide, org_template_slide)

        # 4. employee authors a slideshow whose slide is built from the template.
        resp = self.client.post(
            f"/api/manage_content/?branch_id={self.branch.id}",
            {
                "name": "Employee slideshow",
                "slideshow_data": {"slides": [template_slide]},
            },
            format="json",
        )
        self.assertEqual(
            resp.status_code,
            201,
            f"employee could not create a slideshow from the template: {resp.data}",
        )
        slideshow_id = resp.data["id"]

        saved = Slideshow.objects.get(pk=slideshow_id)
        self.assertEqual(saved.branch_id, self.branch.id)
        self.assertEqual(saved.slideshow_data, {"slides": [template_slide]})

    def test_employee_can_read_org_parent_template_detail_via_slide_templates_route(
        self,
    ):
        """The picker also previews the org-level parent through the
        SlideTemplateAPIView detail route; an employee under the suborg must be
        able to read a suborg row there too (user_can_read_template follows the
        row's scope, not the URL)."""
        self.client.force_authenticate(user=self.org_admin)
        resp = self.client.post(
            f"/api/slide-templates/?organisation_id={self.org.id}",
            {"name": "Org template 2", "slide_data": {"elements": []}},
            format="json",
        )
        org_template_id = resp.data["id"]

        self.client.force_authenticate(user=self.suborg_admin)
        resp = self.client.post(
            "/api/suborg-templates/",
            {"suborg_id": self.suborg.id, "parent_template_id": org_template_id},
            format="json",
        )
        suborg_template_id = resp.data["id"]

        self.client.force_authenticate(user=self.employee)
        resp = self.client.get(f"/api/slide-templates/{suborg_template_id}/")
        self.assertEqual(
            resp.status_code,
            200,
            f"employee could not read the suborg template via the "
            f"slide-templates detail route: {resp.data}",
        )


class ContentOverviewPayloadTests(APITestCase):
    """The list endpoints answer with overviews, and must keep doing so.

    Every endpoint here used to serialize whole slide decks into a payload that
    only ever renders a name: a playlist expanded into its items and each item
    into a complete slideshow, and a display group into its default content the
    same way. On a branch with a lot of content that tree *was* the payload.

    The playlist preview is the one caller that genuinely renders these
    slideshows, and it asks for `?published_only=true`. That fork is what these
    tests pin down: nothing but the preview gets slides, and the preview gets
    the published snapshot rather than the live working copy.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

        self.working_marker = "live-working-copy-slide"
        self.published_marker = "published-snapshot-slide"

        self.slideshow = self._slideshow("Lobby loop", self.working_marker)
        version = SlideshowVersion.objects.create(
            slideshow=self.slideshow,
            name=self.slideshow.name,
            slideshow_data={"slides": [{"id": self.published_marker}]},
        )
        self.slideshow.published_version = version
        self.slideshow.save()

        # A second slideshow that was never published: the preview has to cope
        # with an item whose snapshot does not exist yet.
        self.unpublished = self._slideshow("Draft loop", "draft-slide")

        self.playlist = SlideshowPlaylist.objects.create(
            name="Reception playlist", branch=self.branch
        )
        SlideshowPlaylistItem.objects.create(
            slideshow_playlist=self.playlist, slideshow=self.slideshow, position=1
        )
        SlideshowPlaylistItem.objects.create(
            slideshow_playlist=self.playlist, slideshow=self.unpublished, position=2
        )

        self.admin = User.objects.create_user(
            username="branch_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )
        self.client.force_authenticate(user=self.admin)

    def _slideshow(self, name, marker, branch=None):
        """A slideshow carrying a category and a tag, like real content does.

        Both matter to the query-count tests below. SlideshowSerializer nests
        the category and the tag list, and each of *those* serializers nests an
        organisation -- so a slideshow with neither exercises none of the joins
        those tests exist to guard, and they pass whether or not the joins are
        there. Every category and tag is distinct, so nothing can be shared
        between rows and hide a per-row query behind Django's instance cache.
        """
        category = Category.objects.create(
            name=f"Category for {name}",
            organisation=self.org,
            domain=TaxonomyDomain.SLIDESHOW,
        )
        tag = Tag.objects.create(
            name=f"Tag for {name}",
            organisation=self.org,
            domain=TaxonomyDomain.SLIDESHOW,
        )
        slideshow = Slideshow.objects.create(
            name=name,
            branch=branch or self.branch,
            category=category,
            slideshow_data={"slides": [{"id": marker}]},
        )
        slideshow.tags.add(tag)
        return slideshow

    @staticmethod
    def _body(response):
        return json.dumps(response.data)

    # -- playlists ---------------------------------------------------------

    def test_playlist_list_carries_no_slides(self):
        response = self.client.get(
            f"/api/slideshow-playlists/?branch_id={self.branch.id}"
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([p["name"] for p in response.data], [self.playlist.name])
        self.assertNotIn("items", response.data[0])
        self.assertNotIn(self.working_marker, self._body(response))
        self.assertNotIn(self.published_marker, self._body(response))

    def test_playlist_create_response_carries_no_slides(self):
        response = self.client.post(
            f"/api/slideshow-playlists/?branch_id={self.branch.id}",
            {"name": "New playlist", "aspect_ratio": "16:9"},
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        # The playlists page reads both of these off the create response.
        self.assertEqual(response.data["name"], "New playlist")
        self.assertEqual(response.data["aspect_ratio"], "16:9")
        self.assertNotIn("items", response.data)

    # -- playlist items ----------------------------------------------------

    def test_item_list_carries_names_but_no_slides(self):
        response = self.client.get(
            f"/api/slideshow-playlist-items/?playlist_id={self.playlist.id}"
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([i["position"] for i in response.data], [1, 2])

        first = response.data[0]["slideshow"]
        # What the playlist editor's table renders: the name, and whether to
        # append "(not published)" to it.
        self.assertEqual(first["name"], self.slideshow.name)
        self.assertTrue(first["is_published"])
        self.assertFalse(response.data[1]["slideshow"]["is_published"])
        self.assertNotIn("slideshow_data", first)
        self.assertNotIn(self.working_marker, self._body(response))

    def test_item_list_published_only_carries_the_published_snapshot(self):
        response = self.client.get(
            f"/api/slideshow-playlist-items/?playlist_id={self.playlist.id}"
            f"&published_only=true"
        )

        self.assertEqual(response.status_code, 200, response.data)
        slides = response.data[0]["slideshow"]["slideshow_data"]["slides"]
        self.assertEqual(
            [s["id"] for s in slides],
            [self.published_marker],
            "the playlist preview renders what a screen plays, so this fork "
            "must serve the published snapshot rather than the working copy.",
        )
        self.assertNotIn(self.working_marker, self._body(response))

        # Never published: no slides rather than a missing key or the draft.
        self.assertEqual(
            response.data[1]["slideshow"]["slideshow_data"], {"slides": []}
        )

    def test_item_list_published_only_reads_only_the_deck_it_emits(self):
        """The preview needs decks, but only the published ones.

        `published_only` replaces every slide the working copy holds, so
        reading that column is pure waste -- and it is the largest one in the
        schema, read once per item on the page this endpoint exists to draw.

        Deferring it is only safe because the serializer drops the field
        outright on this fork; leave the field in place and the deferral turns
        into a reload per row, which this same assertion also catches.
        """
        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/slideshow-playlist-items/?playlist_id={self.playlist.id}"
                f"&published_only=true"
            )

        self.assertEqual(response.status_code, 200, response.data)
        # The snapshot still has to arrive -- this is the preview's own fork.
        self.assertEqual(
            [
                s["id"]
                for s in response.data[0]["slideshow"]["slideshow_data"]["slides"]
            ],
            [self.published_marker],
        )
        self.assertFalse(
            working_copy_deck_reads(captured),
            "the preview read each item's working-copy deck and then threw it "
            "away -- the snapshot's slides are what it renders.",
        )

    def test_item_list_published_only_does_not_grow_a_query_per_item(self):
        """The preview fork carries decks, so it must not also carry an N+1.

        `?published_only=true` is the one caller that serializes these items in
        full: a published snapshot, a category and a tag list per item, and an
        organisation under the category and under every tag. Adding items must
        not add queries to any of that.
        """
        url = (
            f"/api/slideshow-playlist-items/?playlist_id={self.playlist.id}"
            f"&published_only=true"
        )

        with CaptureQueriesContext(connection) as two_items:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)

        for position in range(3, 6):
            SlideshowPlaylistItem.objects.create(
                slideshow_playlist=self.playlist,
                slideshow=self._slideshow(f"Extra loop {position}", "extra-slide"),
                position=position,
            )

        with CaptureQueriesContext(connection) as five_items:
            response = self.client.get(url)

        self.assertEqual(len(response.data), 5)
        self.assertEqual(
            len(five_items.captured_queries),
            len(two_items.captured_queries),
            "the preview gained a query per item -- a nested serializer is "
            "reaching for a relation the queryset does not join.",
        )

    def test_item_write_responses_carry_no_slides(self):
        created = self.client.post(
            "/api/slideshow-playlist-items/",
            {
                "slideshow": self.slideshow.id,
                "slideshow_playlist": self.playlist.id,
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        self.assertNotIn(self.working_marker, self._body(created))

        # The editor PATCHes one of these per row on every drag-reorder.
        reordered = self.client.patch(
            f"/api/slideshow-playlist-items/{created.data['id']}/",
            {"position": 3},
            format="json",
        )
        self.assertEqual(reordered.status_code, 200, reordered.data)
        self.assertEqual(reordered.data["position"], 3)
        self.assertNotIn(self.working_marker, self._body(reordered))

    # -- slideshow list ----------------------------------------------------

    def test_manage_content_list_opting_out_reads_no_decks(self):
        with self.assertNumQueries(self._manage_content_queries()):
            response = self.client.get(
                f"/api/manage_content/?branch_id={self.branch.id}"
                f"&includeSlideshowData=false"
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertNotIn(self.working_marker, self._body(response))

    def test_manage_content_list_published_only_serves_the_snapshot(self):
        """The list's own `?published_only=true` fork, which joins a second table.

        A screen-facing caller reads the published snapshot rather than the
        working copy, so the list joins SlideshowVersion. The three fields the
        snapshot overrides are set to non-default values here, or the swap
        cannot be told apart from the working copy's own values.
        """
        version = self.slideshow.published_version
        SlideshowVersion.objects.filter(pk=version.pk).update(
            mode="interactive", preview_width=800, preview_height=1280
        )

        response = self.client.get(
            f"/api/manage_content/?branch_id={self.branch.id}&published_only=true"
        )

        self.assertEqual(response.status_code, 200, response.data)
        published = next(s for s in response.data if s["id"] == self.slideshow.id)
        self.assertEqual(
            [s["id"] for s in published["slideshow_data"]["slides"]],
            [self.published_marker],
        )
        self.assertEqual(published["mode"], "interactive")
        self.assertEqual(published["preview_width"], 800)
        self.assertEqual(published["preview_height"], 1280)
        self.assertNotIn(self.working_marker, self._body(response))

        # Never published: empty slides rather than the draft or a missing key.
        draft = next(s for s in response.data if s["id"] == self.unpublished.id)
        self.assertEqual(draft["slideshow_data"], {"slides": []})

    def test_manage_content_detail_published_only_reads_only_the_deck_it_emits(self):
        """The preview's own request: `?id=…&published_only=true`.

        renderSlide.js fetches this every time a preview opens, and it is one
        row -- but that row is a whole slide deck, and on this fork the slides
        served come off the snapshot instead. The detail read goes through the
        same queryset builder as the list for exactly this reason.
        """
        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/manage_content/?id={self.slideshow.id}"
                f"&branch_id={self.branch.id}&published_only=true"
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [s["id"] for s in response.data["slideshow_data"]["slides"]],
            [self.published_marker],
        )
        self.assertFalse(
            working_copy_deck_reads(captured),
            "the single-slideshow preview read the working copy's deck to "
            "serve the published snapshot's slides.",
        )

    def test_manage_content_detail_still_serves_the_working_copy_by_default(self):
        """The editor opens a slideshow through this same route, without the
        flag, and must still get the live slides it is about to edit."""
        response = self.client.get(
            f"/api/manage_content/?id={self.slideshow.id}&branch_id={self.branch.id}"
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [s["id"] for s in response.data["slideshow_data"]["slides"]],
            [self.working_marker],
        )

    def test_manage_content_list_published_only_reads_only_the_deck_it_emits(self):
        """Same waste as the preview fork, on the list that feeds the pickers.

        Asking for slides here means asking for the *published* ones, so the
        working copy's column has no reader and should not be in the SELECT.
        """
        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/manage_content/?branch_id={self.branch.id}&published_only=true"
            )

        self.assertEqual(response.status_code, 200, response.data)
        published = next(s for s in response.data if s["id"] == self.slideshow.id)
        self.assertEqual(
            [s["id"] for s in published["slideshow_data"]["slides"]],
            [self.published_marker],
        )
        self.assertFalse(
            working_copy_deck_reads(captured),
            "the published-snapshot list read every working copy's deck as "
            "well as the snapshot it actually serves.",
        )

    def test_manage_content_list_published_only_can_omit_slides(self):
        """Both flags at once: the snapshot's metadata without either deck.

        This pairing is what lets the caller defer the snapshot's deck column
        as well as the working copy's. The mode and preview size still have to
        come off the published row -- that is the whole point of joining it --
        so this pins the half of the swap that survives opting out of slides.
        """
        version = self.slideshow.published_version
        SlideshowVersion.objects.filter(pk=version.pk).update(
            mode="interactive", preview_width=800, preview_height=1280
        )

        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/manage_content/?branch_id={self.branch.id}"
                f"&published_only=true&includeSlideshowData=false"
            )

        self.assertEqual(response.status_code, 200, response.data)
        published = next(s for s in response.data if s["id"] == self.slideshow.id)
        self.assertNotIn("slideshow_data", published)
        self.assertEqual(published["mode"], "interactive")
        self.assertEqual(published["preview_width"], 800)
        self.assertEqual(published["preview_height"], 1280)
        self.assertNotIn(self.working_marker, self._body(response))
        self.assertNotIn(self.published_marker, self._body(response))
        self.assertFalse(
            [
                q["sql"]
                for q in captured.captured_queries
                if "slideshow_data" in q["sql"]
            ],
            "a deck column was read for a payload that carries no slides -- "
            "one of the two defer() calls is missing.",
        )

    def test_manage_content_list_published_only_does_not_grow_a_query_per_row(self):
        """The published snapshot lives on another table, one per slideshow.

        Left unjoined that is a query per row before the category and tags are
        even reached, and this fork is the one a screen-facing caller uses.
        """
        url = (
            f"/api/manage_content/?branch_id={self.branch.id}"
            f"&published_only=true&includeSlideshowData=false"
        )

        with CaptureQueriesContext(connection) as two_rows:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)

        for index in range(3):
            extra = self._slideshow(f"Extra loop {index}", f"extra-slide-{index}")
            extra.published_version = SlideshowVersion.objects.create(
                slideshow=extra,
                name=extra.name,
                slideshow_data={"slides": [{"id": f"extra-published-{index}"}]},
            )
            extra.save()

        with CaptureQueriesContext(connection) as five_rows:
            response = self.client.get(url)

        self.assertEqual(len(response.data), 5)
        self.assertEqual(
            len(five_rows.captured_queries),
            len(two_rows.captured_queries),
            "the published-snapshot list gained a query per slideshow -- the "
            "version, category, tags or an organisation under them is not "
            "being joined.",
        )

    # -- dashboard ---------------------------------------------------------

    def test_latest_edited_slideshows_reads_no_decks(self):
        """The dashboard's last-edited column: three fields, no slides.

        The endpoint builds its own dicts rather than using a serializer, so
        nothing here would ever emit a deck -- but a plain queryset still reads
        `slideshow_data` off every row on the way past, and it is the largest
        column in the schema. The narrowed projection is the only thing
        stopping that, and nothing else in the suite touches this endpoint.
        """
        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/branch/latest-edited-slideshows/?branch_id={self.branch.id}"
            )

        self.assertEqual(response.status_code, 200, response.data)
        names = [row["name"] for row in response.data["results"]]
        self.assertCountEqual(names, [self.slideshow.name, self.unpublished.name])
        for row in response.data["results"]:
            self.assertIsNotNone(
                row["last_edited"],
                "last_edited fell through to the LogEntry fallback -- "
                "updated_at is not being loaded.",
            )
        self.assertFalse(
            [
                q["sql"]
                for q in captured.captured_queries
                if "slideshow_data" in q["sql"]
            ],
            "the last-edited list read the deck column for a payload of "
            "id, name and a timestamp.",
        )

    def _manage_content_queries(self):
        """Query count for the two-slideshow list, measured on a one-row branch.

        Pinning the absolute number would pin the authentication queries too;
        what matters is that the count does not grow with the number of
        slideshows, since the serializer nests a category and a tag list per
        row -- and an organisation under each of those. The probe row carries
        the same taxonomy the branch's rows do (see _slideshow), or the
        comparison is between two lists that walk different relations.
        """
        other = Branch.objects.create(name="Branch A2", suborganisation=self.suborg)
        self._slideshow("Only one", "probe-slide", branch=other)
        with CaptureQueriesContext(connection) as captured:
            self.client.get(
                f"/api/manage_content/?branch_id={other.id}"
                f"&includeSlideshowData=false"
            )
        return len(captured.captured_queries)

    # -- display groups ----------------------------------------------------

    def test_group_list_does_not_grow_a_query_per_group(self):
        DisplayWebsiteGroup.objects.create(
            name="Group 1", branch=self.branch, default_slideshow=self.slideshow
        )
        url = f"/api/display-website-groups/?branch_id={self.branch.id}"

        with CaptureQueriesContext(connection) as one_group:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)

        DisplayWebsiteGroup.objects.create(
            name="Group 2", branch=self.branch, default_playlist=self.playlist
        )
        DisplayWebsiteGroup.objects.create(
            name="Group 3", branch=self.branch, default_slideshow=self.unpublished
        )

        with CaptureQueriesContext(connection) as three_groups:
            response = self.client.get(url)

        self.assertEqual(len(response.data), 3)
        self.assertEqual(
            len(three_groups.captured_queries),
            len(one_group.captured_queries),
            "the group list gained a query per group -- a nested serializer is "
            "reaching for a relation the queryset does not join.",
        )
        self.assertNotIn(self.working_marker, self._body(response))
        self.assertNotIn(self.published_marker, self._body(response))


class QueryFlagTests(SimpleTestCase):
    """The shared parser behind the read endpoints' boolean query parameters.

    These flags used to be read three different ways -- `== "true"`,
    `!= "false"` and a membership test -- so the same `?flag=0` meant one thing
    to /api/manage_content/ and the opposite to /api/branch/get-active-content/.
    """

    def test_reads_both_spellings_of_each_answer(self):
        for raw in ("1", "true", "TRUE", " yes ", "on"):
            self.assertIs(query_flag({"flag": raw}, "flag", False), True, raw)
        for raw in ("0", "false", "FALSE", " no ", "off"):
            self.assertIs(query_flag({"flag": raw}, "flag", True), False, raw)

    def test_missing_or_unreadable_leaves_the_default_alone(self):
        # These flags choose how much of a payload to send. A value the server
        # cannot read is a poor reason to send something other than what the
        # endpoint documents, in either direction.
        self.assertIs(query_flag({}, "flag", True), True)
        self.assertIs(query_flag({}, "flag", False), False)
        self.assertIs(query_flag({"flag": "maybe"}, "flag", True), True)
        self.assertIs(query_flag({"flag": ""}, "flag", False), False)
