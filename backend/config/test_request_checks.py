import json

from django.contrib.auth import get_user_model
from django.urls import get_resolver
from rest_framework.test import APIClient, APITestCase


User = get_user_model()


class RequestChecksTests(APITestCase):
    def setUp(self):
        self.office = User.objects.create_user(
            "office-checks@siswa.um.edu.my", "Pass12345!", full_name="Office Checks",
            role=User.Role.OFFICE_ADMIN,
        )
        self.client = APIClient(raise_request_exception=False)
        self.client.force_authenticate(self.office)

    def send(self, path, value, method="post"):
        return getattr(self.client, method)(path, json.dumps(value), content_type="application/json")

    def test_a_body_that_is_not_an_object_is_refused(self):
        for value in (["a"], "text", 5, True):
            for path in ("/api/academics/operational-periods/", "/api/registry/students/",
                         "/api/accounts/participants/students/CHK404/transition/"):
                with self.subTest(path=path, value=value):
                    self.assertIn(self.send(path, value).status_code, (400, 404))

    def test_an_empty_body_still_reaches_the_screen_checks(self):
        response = self.send("/api/academics/operational-periods/", None)
        self.assertEqual(response.status_code, 400)
        self.assertIn("activity", response.data)

    def test_unreadable_characters_in_the_body_are_refused(self):
        for text in ("Bad\x00text", "Bad\ud800text"):
            with self.subTest(text=ascii(text)):
                response = self.send("/api/academics/operational-periods/", {"reason": [text]})
                self.assertEqual(response.status_code, 400)
                self.assertIn("cannot be read", response.data["detail"])

    def test_unreadable_characters_in_a_form_are_refused(self):
        for style in ("multipart", None):
            kwargs = {"format": style} if style else {"content_type": "application/x-www-form-urlencoded"}
            data = {"title": "Bad\x00text"} if style else "title=Bad%00text"
            with self.subTest(style=style):
                response = self.client.post("/api/academics/operational-periods/", data, **kwargs)
                self.assertEqual(response.status_code, 400)
                self.assertIn("cannot be read", response.data["detail"])

    def test_unreadable_characters_in_the_address_are_refused(self):
        self.assertEqual(self.client.get("/api/registry/students/%00/").status_code, 404)
        self.assertEqual(self.client.get("/api/registry/students/?search=%00").status_code, 400)
        self.assertEqual(self.client.get("/api/registry/students/?search=\U0001f600").status_code, 200)

    def test_an_emoji_is_still_accepted(self):
        response = self.send("/api/academics/operational-periods/", {"name": "Intake \U0001f600"})
        self.assertNotIn("detail", response.data)

    def test_every_view_uses_the_shared_checks(self):
        from rest_framework.settings import api_settings

        allowed = set(api_settings.DEFAULT_PARSER_CLASSES)
        for view in self._views(get_resolver()):
            if view.__module__.split(".")[0] in ("rest_framework", "rest_framework_simplejwt"):
                continue
            with self.subTest(view=view.__name__):
                self.assertLessEqual(set(view.parser_classes), allowed)

    def _views(self, resolver):
        for pattern in resolver.url_patterns:
            if hasattr(pattern, "url_patterns"):
                yield from self._views(pattern)
            elif hasattr(pattern.callback, "cls"):
                yield pattern.callback.cls
