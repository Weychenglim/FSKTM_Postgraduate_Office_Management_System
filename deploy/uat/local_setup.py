"""Generate disposable credentials and a test-only TLS certificate for local UAT."""

import os
from pathlib import Path
import secrets
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent


def main():
    os.umask(0o077)
    host = "portal.example.test"
    directory = ROOT / ".env.tls" / "live" / host
    env = ROOT / ".env"
    if env.exists() or directory.exists():
        raise SystemExit("Existing configuration found. Refusing to replace it.")
    openssl = shutil.which("openssl")
    if not openssl and os.name == "nt":
        openssl = Path(os.environ["ProgramFiles"]) / "Git/usr/bin/openssl.exe"
    if not openssl or not Path(openssl).is_file():
        raise SystemExit("Install OpenSSL to create the local certificate.")
    directory.mkdir(parents=True)
    subprocess.run([
        openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "14",
        "-subj", f"/CN={host}", "-addext", f"subjectAltName=DNS:{host}",
        "-keyout", directory / "privkey.pem", "-out", directory / "fullchain.pem",
    ], check=True)
    values = {
        "DJANGO_SECRET_KEY": secrets.token_urlsafe(56),
        "POSTGRES_PASSWORD": secrets.token_urlsafe(36),
        "PORTAL_DB_PASSWORD": secrets.token_urlsafe(36),
        "EMAIL_HOST": "smtp.invalid",
        "EMAIL_HOST_USER": "local@example.invalid",
        "EMAIL_HOST_PASSWORD": secrets.token_urlsafe(24),
        "DEFAULT_FROM_EMAIL": "local@example.invalid",
    }
    with env.open("x", encoding="utf-8") as output:
        for line in (ROOT / ".env.example").read_text().splitlines():
            key, _, value = line.partition("=")
            if key and not key.startswith("#"):
                print(f"{key}={values.get(key, value)}", file=output)


if __name__ == "__main__":
    main()
