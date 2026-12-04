from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.ddf_libraries import DDF_EVENT_API_URLS
from app.models import Organisation, OrganisationMembership


class DDFSettingsTests(APITestCase):
    """An organisation's default DDF municipality: members read it, admins set it."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org")
        self.users = {}
        for role in ("org_admin", "org_user"):
            self.users[role] = User.objects.create_user(username=role)
            OrganisationMembership.objects.create(
                user=self.users[role], organisation=self.org, role=role
            )

    def request(self, method, role="org_user", org=None, **data):
        self.client.force_authenticate(user=self.users.get(role))
        url = f"/api/ddf/settings/?organisation_id={(org or self.org).id}"
        return getattr(self.client, method)(url, data, format="json")

    def test_member_reads_default_and_kommune_list(self):
        response = self.request("get")
        self.assertEqual(response.data["default_kommune"], "")
        self.assertEqual(
            response.data["kommuner"], list(DDF_EVENT_API_URLS["kommuner"])
        )

    def test_admin_sets_and_clears_default(self):
        for value in ("Ishøj", ""):
            response = self.request("patch", "org_admin", default_kommune=value)
            self.assertEqual(response.status_code, 200)
            self.org.refresh_from_db()
            self.assertEqual(self.org.ddf_default_kommune, value)

    def test_access_is_refused(self):
        other_org = Organisation.objects.create(name="Other org")
        for response in (
            self.request("get", org=other_org),
            self.request("get", role=None),
            self.request("patch", default_kommune="Ishøj"),
        ):
            self.assertIn(response.status_code, (401, 403))
        self.org.refresh_from_db()
        self.assertEqual(self.org.ddf_default_kommune, "")

    def test_invalid_kommune_is_rejected(self):
        for value in ("Atlantis", 42, None, ["Ishøj"]):
            with self.subTest(value=value):
                response = self.request("patch", "org_admin", default_kommune=value)
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.request("patch", "org_admin").status_code, 400)
