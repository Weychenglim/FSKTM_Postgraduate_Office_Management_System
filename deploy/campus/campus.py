"""Local campus rehearsal. Run with the project venv and Docker Desktop."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import time
import traceback
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PRIVATE = HERE / ".env.local-data"
PORTAL = "http://127.0.0.1:3004"
sys.path.insert(0, str(ROOT / "backend"))


def provision():
    subprocess.run(["git", "check-ignore", "-q", ".env.local-data/password"], cwd=HERE, check=True)
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    for name in ("password", "key"):
        path = PRIVATE / name
        if not path.exists():
            with path.open("x", encoding="ascii") as file:
                file.write(secrets.token_urlsafe(60))
    subprocess.run(["docker", "compose", "-p", "fsktm-campus", "-f", "compose.yaml",
                    "up", "-d", "--wait"], cwd=HERE, check=True)


def configure():
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings", DJANGO_DEBUG="True",
        DJANGO_SECRET_KEY=(PRIVATE / "key").read_text(),
        PGHOST="127.0.0.1", PGPORT="55434", PGUSER="campus", PGDATABASE="fsktm_campus",
        PGPASSWORD=(PRIVATE / "password").read_text(), DJANGO_CACHE_BACKEND="locmem",
        DJANGO_ALLOWED_HOSTS="127.0.0.1,localhost", FRONTEND_URL=PORTAL,
        CORS_ALLOWED_ORIGINS=PORTAL, ENABLE_DEMO_ACCOUNTS="False",
        EMAIL_HOST_USER="", EMAIL_HOST_PASSWORD="", OPENROUTER_API_KEY="",
        PYTHON_DOTENV_DISABLED="1",
    )
    import config.settings as settings
    settings.MEDIA_ROOT = PRIVATE / "media"
    settings.EMAIL_FILE_PATH = PRIVATE / "inbox"
    settings.EMAIL_BACKEND = settings.REAL_EMAIL_BACKEND = "django.core.mail.backends.filebased.EmailBackend"
    settings.JWT_REFRESH_COOKIE_NAME = "campus_refresh"
    settings.SESSION_COOKIE_NAME = "campus_session"
    settings.CSRF_COOKIE_NAME = "campus_csrf"
    import django
    django.setup()
    from accounts import session_tokens, views
    session_tokens.SESSION_KEY_COOKIE = views.SESSION_KEY_COOKIE = "campus_session_key"
    from django.db import connection
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_database(), current_user")
        if cursor.fetchone() != ("fsktm_campus", "campus"):
            raise RuntimeError("Unexpected PostgreSQL target")

def prepare():
    from django.core.management import call_command
    from django.db import transaction
    from accounts.models import User
    from fixtures import seed
    call_command("migrate", interactive=False, verbosity=0)
    sheet = PRIVATE / "ACCOUNTS.md"
    with transaction.atomic():
        if User.objects.exists():
            print("Existing campus data preserved.")
            return
        lines = ["# Campus test accounts", "", PORTAL, "",
                 "Fictional accounts. Keep this sheet private. Use email or ID to log in.", "",
                 "| Name | Role | Programme or scenario | ID | Email | Password |",
                 "| --- | --- | --- | --- | --- | --- |"]
        lines.extend(seed())
        with sheet.open("x", encoding="utf-8") as file:
            file.write("\n".join(lines) + "\n")
    print("Private accounts saved in", sheet)


def marks_worker():
    from django.core.management import call_command
    from django.db import close_old_connections

    while True:
        try:
            close_old_connections()
            call_command("generate_missing_marks_tasks")
        except Exception:
            traceback.print_exc()
        time.sleep(60)


def start():
    vite = ROOT / "frontend/node_modules/vite/bin/vite.js"
    node = shutil.which("node")
    if not node or not vite.is_file():
        raise RuntimeError("Install Node and the frontend dependencies first.")
    for port in (3004, 8004):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", port))
    env = dict(os.environ, API_PORT="8004", VITE_USE_MOCKS="false", VITE_USE_REGISTRY_BACKEND="true",
               VITE_API_BASE_URL="/api", VITE_ENABLE_DEMO_LOGIN="false", VITE_QUICK_LOGINS="",
               NODE_OPTIONS="--dns-result-order=ipv4first")
    jobs = {}
    for name, command, cwd in [
        ("backend", [sys.executable, str(HERE / "campus.py"), "--serve"], ROOT / "backend"),
        ("marks", [sys.executable, "-u", str(HERE / "campus.py"), "--marks-worker"], ROOT / "backend"),
        ("frontend", [node, str(vite), "--host", "127.0.0.1", "--port", "3004", "--strictPort"], ROOT / "frontend"),
    ]:
        with (PRIVATE / f"{name}.log").open("a") as log:
            process = subprocess.Popen(command, cwd=cwd, env=env if name == "frontend" else None,
                                       stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        jobs[name] = process.pid
    (PRIVATE / "processes.json").write_text(json.dumps(jobs))
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        try:
            with urlopen(PORTAL + "/api/health/", timeout=3) as response:
                if json.load(response).get("status") == "ok":
                    print("Campus ready:", PORTAL + "/login")
                    print("Local credentials:", PRIVATE / "ACCOUNTS.md")
                    return
        except (OSError, ValueError):
            pass
        time.sleep(2)
    raise RuntimeError(f"Campus did not become ready. Check backend.log and frontend.log in {PRIVATE}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serve", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--marks-worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.marks_worker:
        configure()
        marks_worker()
    elif args.serve:
        configure()
        from django.core.management import call_command
        call_command("runserver", "127.0.0.1:8004", use_reloader=False)
    else:
        provision()
        configure()
        prepare()
        start()
