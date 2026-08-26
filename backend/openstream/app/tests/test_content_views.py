from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    Category,
    Organisation,
    OrganisationMembership,
    SlideTemplate,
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
            "org_a_admin was able to tag their template with Org B's "
            "tag via PATCH.",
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
