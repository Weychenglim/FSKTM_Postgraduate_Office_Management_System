"""Check the initial campus fixture. Live logins update last login timestamps."""
import http.client
import json

from campus import PRIVATE, configure


def check():
    configure()
    from django.conf import settings
    from django.core.mail import send_mail
    from academics.models import AcademicSemester, OperationalEnforcement, OperationalPeriod
    from accounts.authorization import can_correct_marks
    from accounts.models import User, Lecturer, Student
    from appointments.models import SupervisorApplication, SupervisorAppointment, StudentResearchProfile
    from dashboard.models import SemesterTimeline

    assert settings.EMAIL_BACKEND == "django.core.mail.backends.filebased.EmailBackend"
    before = set((PRIVATE / "inbox").glob("*"))
    send_mail("Campus delivery check", "Local only", None, ["check@example.invalid"])
    assert set((PRIVATE / "inbox").glob("*")) - before
    assert AcademicSemester.objects.get(lifecycle_status="ACTIVE").effective_status == "ACTIVE"
    assert [p.effective_status for p in OperationalPeriod.objects.all()] == ["OPEN", "OPEN"]
    assert OperationalEnforcement.objects.filter(enabled=True).count() == 2
    assert SemesterTimeline.objects.get(is_published=True).entries.count() == 2
    assert SupervisorAppointment.objects.count() == StudentResearchProfile.objects.count() == 9
    for status in ("PENDING_COORDINATOR", "SUBMITTED_TO_SUPERVISOR"):
        assert SupervisorApplication.objects.filter(status=status).count() == 3
    assert Lecturer.objects.values("department").distinct().count() == 4
    assert Student.objects.values("programme").distinct().count() == 3
    assert Student.objects.count() == 24
    print("Local mail, semester, calendar, departments, programmes and supervisor queues passed.")
    roles = set()
    seen = set()
    for line in (PRIVATE / "ACCOUNTS.md").read_text(encoding="utf-8").splitlines():
        if not line.startswith("| ") or "@" not in line:
            continue
        name, role, scenario, number, email, password = line[2:-2].split(" | ")
        password = password.strip("`")
        user = User.objects.get(email=email)
        profile = user.to_public_dict()
        assert profile["fullName"] == name and user.role == role
        assert (profile["studentId"] or profile["staffId"]) == number
        assert user.is_active and not user.is_superuser and not user.is_staff and user.check_password(password)
        assert number not in seen
        seen.add(number)
        if role == User.Role.OFFICE_ADMIN:
            assert can_correct_marks(user) == (scenario == "Marks correction")
        if role in roles:
            continue
        roles.add(role)
        identifier = number if role in (User.Role.STUDENT, User.Role.LECTURER) else email
        conn = http.client.HTTPConnection("127.0.0.1", 3004, timeout=20)
        conn.request("POST", "/api/auth/login/", json.dumps(dict(identifier=identifier, password=password)),
                     {"Content-Type": "application/json"})
        response = conn.getresponse()
        assert response.status == 200, (role, response.status)
        assert "campus_refresh" in response.getheader("Set-Cookie", "")
        data = json.load(response)
        assert data["user"]["email"] == email
        conn.request("GET", "/api/auth/me/", headers={"Authorization": "Bearer " + data["token"]})
        assert json.load(conn.getresponse())["role"] == role
        conn.close()
        print(role, "login passed")
    assert len(roles) == 4 and len(seen) == User.objects.count() == 38
    print("38 accounts passed.")


if __name__ == "__main__":
    check()
