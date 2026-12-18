"""Notification email that follows each person's Settings switches.

- announcement: needs "Email alerts"
- deadline: needs "Email alerts" and "Deadline reminders"
- letter: needs "Email alerts" (a decision on the person's own letter request)

Sending never raises: a mail outage must not undo the in-app notification.
Pages pass ``wait=False`` so a real mail server sends in the background and
the person who clicked doesn't wait for every email.
"""
import threading
from email.utils import parseaddr

from django.conf import settings
from django.core.mail import send_mass_mail

from accounts.coordinator_alias import real_address

SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
REAL_INBOX_BACKEND = "accounts.mail_backend.RealInboxBackend"

ANNOUNCEMENT = "announcement"
DEADLINE = "deadline"
LETTER = "letter"

SIGN_OFF = "Regards,\nFSKTM Postgraduate Office"


def allows(user, kind):
    if kind == DEADLINE:
        return user.email_notifications and user.deadline_reminders
    if kind in (ANNOUNCEMENT, LETTER):
        return user.email_notifications
    raise ValueError(f"Unknown email kind: {kind}")


def portal_link(path):
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def _send(messages):
    return send_mass_mail(messages, fail_silently=True)


def _sends_by_smtp():
    backend = settings.EMAIL_BACKEND
    if backend == REAL_INBOX_BACKEND:
        backend = getattr(settings, "REAL_EMAIL_BACKEND", backend)
    return backend == SMTP_BACKEND


def email_users(users, kind, subject, message, *, wait=True):
    """Email every active user whose switches allow ``kind``, once per inbox.
    Returns how many were sent, or how many were handed to the background send."""
    allowed, inboxes = [], set()
    for user in users:
        if not (user.is_active and user.email and allows(user, kind)):
            continue
        inbox = parseaddr(real_address(user.email))[1].lower()
        if inbox in inboxes:
            continue
        inboxes.add(inbox)
        allowed.append(user)
    if not allowed:
        return 0
    subject = " ".join(subject.split())
    messages = [(subject, message, settings.DEFAULT_FROM_EMAIL, [user.email]) for user in allowed]
    if wait or not _sends_by_smtp():
        return _send(messages)
    threading.Thread(target=_send, args=(messages,), daemon=True).start()
    return len(messages)
