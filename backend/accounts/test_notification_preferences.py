"""The two notification switches in Settings: email alerts and deadline reminders (UC33)."""

from rest_framework.test import APITestCase

from .models import User


class NotificationPreferenceSettingsTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="prefs@example.test", password="Prefs-pass-5518!", full_name="Prefs")
        self.client.force_authenticate(self.user)

    def test_both_switches_are_on_by_default(self):
        data = self.client.get("/api/auth/settings/").data
        self.assertEqual(data["preferences"], {"emailNotifications": True, "deadlineReminders": True})
        self.assertTrue(all(data["capabilities"].values()))

    def test_each_switch_saves_on_its_own(self):
        self.assertEqual(
            self.client.patch("/api/auth/settings/", {"preferences": {"emailNotifications": False}}, format="json").status_code,
            200,
        )
        self.client.patch("/api/auth/settings/", {"preferences": {"deadlineReminders": False}}, format="json")
        self.user.refresh_from_db()
        self.assertEqual((self.user.email_notifications, self.user.deadline_reminders), (False, False))

    def test_bad_values_change_nothing(self):
        for payload in (
            {"preferences": {"emailNotifications": "true"}},
            {"preferences": {"deadlineReminders": None}},
            {"preferences": {"announcementAlerts": False}},
            {"preferences": {"weeklySummary": True}},
            {"preferences": {}},
            {"preferences": {"emailNotifications": True, "smsAlerts": True}},
        ):
            with self.subTest(payload=payload):
                self.assertEqual(self.client.patch("/api/auth/settings/", payload, format="json").status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_notifications)
