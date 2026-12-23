"""Run Django maintenance commands on one scheduler per deployment."""

import subprocess
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo


def run(command, *args):
    print(f"{datetime.now().isoformat()} starting {command}", flush=True)
    try:
        subprocess.run([sys.executable, "manage.py", command, *args], check=True, timeout=900)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        print(f"Failed {command}: {exc}", file=sys.stderr, flush=True)
        return False
    return True


def tick(now, last):
    # Run once at startup, then on local calendar boundaries. Never overlap jobs.
    minute = int(now.timestamp() // 60)
    slots = {
        "release": minute // 5,
        "deadlines": minute // 15,
        "retention": now.date(),
        "storage": now.isocalendar()[:2],
    }
    if last.get("release") != slots["release"]:
        run("release_announcements")
    if last.get("deadlines") != slots["deadlines"]:
        if run("generate_missing_marks_tasks"):
            run("send_deadline_reminders", "--days", "3")
    if last.get("retention") != slots["retention"]:
        run("purge_faq_questions")
    if last.get("storage") != slots["storage"]:
        run("check_document_storage")
    return slots


if __name__ == "__main__":
    zone = ZoneInfo("Asia/Kuala_Lumpur")
    last = {}
    while True:
        last = tick(datetime.now(zone), last)
        time.sleep(15)
