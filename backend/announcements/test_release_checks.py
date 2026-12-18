"""A scheduled announcement is checked again at the moment it is sent."""
import logging
from unittest import mock

from accounts.models import Student, User
from appointments.models import SupervisorAppointment

from .models import Announcement, Notification
from .test_sender_scope import CS, SenderScopeFixtures
from .views import _fan_out, release_due_announcements

NOT_SENT = "Announcement not sent: Notice"


class ReleaseCheckTests(SenderScopeFixtures):
    def sent_to(self, notice):
        return Notification.objects.filter(announcement=notice).count()

    def disable(self, user):
        User.objects.filter(pk=user.pk).update(is_active=False)

    def role(self, user, role):
        User.objects.filter(pk=user.pk).update(role=role)

    def test_a_notice_whose_sender_or_audience_changed_goes_back_to_draft(self):
        leave = lambda: Student.objects.filter(programme=CS).update(status=Student.Status.WITHDRAWN)
        cases = (
            ("lecturer disabled", self.supervisor, lambda: self.disable(self.supervisor), self.office, {}),
            ("coordinator disabled", self.coordinator, lambda: self.disable(self.coordinator), self.office, {}),
            ("lecturer now in the office", self.supervisor, lambda: self.role(self.supervisor, User.Role.OFFICE_ADMIN), self.supervisor, {}),
            ("coordinator now a lecturer", self.coordinator, lambda: self.role(self.coordinator, User.Role.LECTURER), self.coordinator, {}),
            ("every student left", self.coordinator, leave, self.coordinator, {}),
            ("students' accounts disabled", self.supervisor, lambda: User.objects.filter(student__isnull=False).update(is_active=False), self.supervisor, {}),
            ("office programme is empty", self.office, leave, self.office, {"targetProgrammes": [CS]}),
        )
        for name, sender, change, told, fields in cases:
            with self.subTest(name):
                Announcement.objects.all().delete()
                Notification.objects.all().delete()
                User.objects.update(is_active=True)
                self.role(self.supervisor, User.Role.LECTURER)
                self.role(self.coordinator, User.Role.COORDINATOR)
                Student.objects.filter(pk__in=[self.mine_cs.pk, self.other_cs.pk]).update(status=Student.Status.ACTIVE)
                notice, due = self.schedule(sender, **fields)
                change()
                self.assertEqual(release_due_announcements(due), (0, 0))
                notice.refresh_from_db()
                self.assertEqual((notice.status, self.sent_to(notice)), (Announcement.Status.DRAFT, 0))
                self.assertEqual(Notification.objects.get(title=NOT_SENT).recipient, told)
                self.assertEqual(release_due_announcements(due), (0, 0))
                self.assertEqual(Notification.objects.filter(title=NOT_SENT).count(), 1)

    def test_the_office_can_publish_the_draft_but_not_schedule_it_again(self):
        notice, due = self.schedule(self.office)
        self.disable(self.office)
        release_due_announcements(due)
        other = self.user("second.office@example.test", User.Role.OFFICE_ADMIN)
        self.client.force_authenticate(other)
        url = f"/api/announcements/{notice.pk}/"
        later = self.client.patch(url, {"status": "Active", "publishAt": due.isoformat()}, format="json")
        self.assertEqual((later.status_code, list(later.data)), (400, ["publishAt"]))
        now = self.client.patch(url, {"status": "Active", "publishAt": None}, format="json")
        self.assertEqual((now.status_code, now.data["status"]), (200, "Active"), now.data)
        self.assertGreater(now.data["deliveredTo"], 0)

    def test_publishing_a_scheduled_notice_now_reaches_only_current_students(self):
        notice, _due = self.schedule(self.supervisor)
        SupervisorAppointment.objects.filter(student=self.mine).update(status=SupervisorAppointment.Status.ENDED)
        self.client.force_authenticate(self.supervisor)
        response = self.client.patch(f"/api/announcements/{notice.pk}/", {"status": "Active", "publishAt": None}, format="json")
        self.assertEqual(response.data["deliveredTo"], 1, response.data)
        self.assertEqual(Notification.objects.get(announcement=notice).recipient_id, self.mine_cs.user_id)

    def test_the_office_sees_and_sends_to_the_students_of_the_notice_author(self):
        draft = Announcement.objects.get(pk=self.post(self.supervisor, audiences=["All Students"], status="Draft").data["id"])
        query = {"audiences": ["All Students"], "announcement": draft.pk}
        everyone = self.count(self.office, audiences=["All Students"]).data["recipients"]
        self.assertGreater(everyone, 2)
        self.assertEqual(self.count(self.office, **query).data["recipients"], 2)
        self.assertEqual(self.count(self.coordinator, **query).status_code, 404)
        self.assertEqual(self.count(self.office, **{**query, "announcement": "x"}).status_code, 404)

        Announcement.objects.filter(pk=draft.pk).update(created_by=None)
        self.assertEqual(self.count(self.office, **query).data["recipients"], 2)
        sent = self.client.patch(f"/api/announcements/{draft.pk}/", {"audiences": ["All Students"], "status": "Active"}, format="json")
        self.assertEqual(sent.data["deliveredTo"], 2, sent.data)

    def test_one_notice_that_fails_is_tried_again_and_does_not_stop_the_others(self):
        stuck, _ = self.schedule(self.supervisor, title="Stuck")
        fine, due = self.schedule(self.coordinator, title="Fine")

        def fan_out(announcement):
            if announcement.pk == stuck.pk:
                raise RuntimeError("stopped")
            return _fan_out(announcement)

        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        with mock.patch("announcements.views._fan_out", side_effect=fan_out):
            self.assertEqual(release_due_announcements(due), (1, 0))
        stuck.refresh_from_db()
        self.assertEqual((stuck.status, self.sent_to(stuck), self.sent_to(fine)), (Announcement.Status.SCHEDULED, 0, 2))
        self.assertEqual(release_due_announcements(due), (1, 0))
        self.assertEqual((self.sent_to(stuck), self.sent_to(fine)), (2, 2))
