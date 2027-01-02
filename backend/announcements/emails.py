"""Notification email that follows each person's Settings switches.

- announcement: needs "Email alerts"
- deadline: needs "Email alerts" and "Deadline reminders"
- notice: needs "Email alerts" (the email copy of any other notification, such
  as a letter decision, a shared file or a status change)

Sending never raises: a mail outage must not undo the in-app notification.
Whatever could not be sent is written to the server log.
Pages pass ``wait=False`` so a real mail server sends in the background and
the person who clicked doesn't wait for every email. Only a few connections are
open at a time, and a command finishes its waiting emails before it exits.
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from email.utils import parseaddr

from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction

from accounts.coordinator_alias import real_address
from accounts.models import User

logger = logging.getLogger(__name__)
background = ThreadPoolExecutor(max_workers=3, thread_name_prefix="email")

SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
REAL_INBOX_BACKEND = "accounts.mail_backend.RealInboxBackend"

ANNOUNCEMENT = "announcement"
DEADLINE = "deadline"
NOTICE = "notice"

SIGN_OFF = "Regards,\nFSKTM Postgraduate Office"


def allows(user, kind):
    if kind == DEADLINE:
        return user.email_notifications and user.deadline_reminders
    if kind in (ANNOUNCEMENT, NOTICE):
        return user.email_notifications
    raise ValueError(f"Unknown email kind: {kind}")


def portal_link(path):
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def _send(users, subject, message):
    """One email per person over one connection. Returns how many were sent."""
    connection, sent = None, 0
    for done, user in enumerate(users):
        try:
            connection = connection or get_connection()
            connection.open()
        except Exception:
            logger.exception("No mail server, so %s email(s) were not sent: %s", len(users) - done, subject)
            return sent
        try:
            sent += EmailMessage(
                subject, message, settings.DEFAULT_FROM_EMAIL, [user.email], connection=connection
            ).send() or 0
        except Exception:
            logger.exception("User %s was not emailed: %s", user.pk, subject)
            with suppress(Exception):
                connection.close()
    with suppress(Exception):
        connection.close()
    return sent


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
    if wait or not _sends_by_smtp():
        return _send(allowed, subject, message)
    background.submit(_send, allowed, subject, message)
    return len(allowed)


def email_notice(users, title, message, path="/notifications"):
    """The email copy of a notification, sent once the notification is saved.
    Accounts are read again then, so one closed in the same step gets no email."""
    recipients = [user.pk for user in users]
    body = (
        f"{message}\n\nOpen it in the portal: {portal_link(path)}\n\n"
        "You get this email because email alerts are on in your Settings.\n\n"
        f"{SIGN_OFF}"
    )

    def send():
        email_users(User.objects.filter(pk__in=recipients), NOTICE, title, body, wait=False)

    transaction.on_commit(send, robust=True)
