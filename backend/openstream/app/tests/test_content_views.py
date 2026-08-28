from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    Category,
    Organisation,
    OrganisationMembership,
    SlideTemplate,
    Slideshow,
    SubOrganisation,
    Tag,
    TaxonomyDomain,
)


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
