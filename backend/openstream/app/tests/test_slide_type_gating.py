from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    Organisation,
    OrganisationMembership,
    RegisteredSlideTypes,
)

SLIDE_TYPES_URL = "/api/organisations/slide-types/"


class AllowedSlideTypesTests(APITestCase):
    """
    Slide types are open to every organisation unless they are backed by a
    closed integration (WinKAS, KMD, Frontdesk). Only those need a
    RegisteredSlideTypes row; everything else must show up unregistered.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org")
        self.other_org = Organisation.objects.create(name="Other org")

        self.user = User.objects.create_user(username="member", password="testpass123")
        OrganisationMembership.objects.create(
            user=self.user, organisation=self.org, role="org_admin"
        )
        self.client.force_authenticate(user=self.user)

    def get_ids(self, organisation):
        response = self.client.get(f"{SLIDE_TYPES_URL}?org_id={organisation.id}")
        self.assertEqual(response.status_code, 200)
        return [entry["slide_type_id"] for entry in response.data]

    def test_open_slide_types_need_no_registration(self):
        self.assertFalse(RegisteredSlideTypes.objects.exists())

        ids = self.get_ids(self.org)

        expected = [int(c) for c in RegisteredSlideTypes.open_slide_types()]
        self.assertEqual(ids, expected)
        self.assertIn(int(RegisteredSlideTypes.SlideType.NEWSTICKER), ids)
        self.assertIn(int(RegisteredSlideTypes.SlideType.DDF_EVENTS_API), ids)
        self.assertIn(int(RegisteredSlideTypes.SlideType.DR_STREAMS), ids)

    def test_restricted_slide_types_are_hidden_without_a_registration(self):
        ids = self.get_ids(self.org)

        for slide_type in RegisteredSlideTypes.restricted_slide_types():
            self.assertNotIn(int(slide_type), ids)

    def test_registration_grants_a_restricted_slide_type(self):
        RegisteredSlideTypes.objects.create(
            organisation=self.org,
            slide_type_id=int(RegisteredSlideTypes.SlideType.WINKAS),
        )

        ids = self.get_ids(self.org)

        self.assertIn(int(RegisteredSlideTypes.SlideType.WINKAS), ids)
        self.assertNotIn(int(RegisteredSlideTypes.SlideType.KMD_FORENING), ids)
        # ...and it stays scoped to the organisation that was granted it
        self.assertNotIn(
            int(RegisteredSlideTypes.SlideType.WINKAS),
            [int(c) for c in RegisteredSlideTypes.allowed_slide_types(self.other_org)],
        )

    def test_response_flags_which_slide_types_are_restricted(self):
        RegisteredSlideTypes.objects.create(
            organisation=self.org,
            slide_type_id=int(RegisteredSlideTypes.SlideType.WINKAS),
        )

        response = self.client.get(f"{SLIDE_TYPES_URL}?org_id={self.org.id}")
        by_id = {entry["slide_type_id"]: entry for entry in response.data}

        winkas = by_id[int(RegisteredSlideTypes.SlideType.WINKAS)]
        self.assertTrue(winkas["restricted"])
        self.assertEqual(winkas["name"], "WinKAS")

        newsticker = by_id[int(RegisteredSlideTypes.SlideType.NEWSTICKER)]
        self.assertFalse(newsticker["restricted"])

    def test_stale_registration_for_an_open_type_is_not_duplicated(self):
        RegisteredSlideTypes.objects.create(
            organisation=self.org,
            slide_type_id=int(RegisteredSlideTypes.SlideType.NEWSTICKER),
        )

        ids = self.get_ids(self.org)

        self.assertEqual(ids.count(int(RegisteredSlideTypes.SlideType.NEWSTICKER)), 1)
