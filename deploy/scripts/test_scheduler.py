import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import scheduler


class ScheduleTests(unittest.TestCase):
    start = datetime(2026, 12, 20, 23, 45, tzinfo=ZoneInfo("Asia/Kuala_Lumpur"))

    @patch("scheduler.run", return_value=True)
    def test_job_order_and_frequencies(self, run):
        expected = [
            ("generate_missing_marks_tasks",),
            ("release_announcements",),
            ("send_deadline_reminders", "--days", "3"),
            ("purge_faq_questions",),
            ("check_document_storage",),
        ]
        last = {}
        for minutes, jobs in [(0, expected), (0, []), (1, expected[:1]), (5, expected[:2]), (15, expected),
                              (30, expected[:3]), (1455, expected[:4])]:
            run.reset_mock()
            last = scheduler.tick(self.start + timedelta(minutes=minutes), last)
            self.assertEqual([call.args for call in run.call_args_list], jobs)

    @patch("scheduler.run", return_value=False)
    def test_skip_reminders_if_marks_generation_fails(self, run):
        scheduler.tick(self.start, {})
        self.assertNotIn(("send_deadline_reminders", "--days", "3"),
                         [call.args for call in run.call_args_list])
        run.assert_called_with("check_document_storage")
