"""Take a matched PostgreSQL and private media snapshot during a short outage."""

import argparse
import os
from datetime import datetime, timezone
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SERVICES = ["web", "scheduler", "django"]


def main(environment, destination):
    def compose(*args, **kwargs):
        return subprocess.run(["docker", "compose", "-p", f"fsktm-{environment}",
                               "-f", "compose.yaml", *args],
                              cwd=ROOT / environment, check=True, **kwargs)

    def save(path, *args):
        with path.open("xb") as output:
            compose(*args, stdout=output)
        if not path.stat().st_size:
            raise RuntimeError(f"Empty backup: {path.name}")

    if destination.resolve().is_relative_to(ROOT.parent):
        raise SystemExit("Choose a private backup directory outside the checkout.")
    os.umask(0o077)
    destination.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    pending = destination / (stamp + ".partial")
    running = compose("ps", "--services", "--status", "running", stdout=subprocess.PIPE,
                      text=True).stdout.splitlines()
    if not set(SERVICES + ["db"]).issubset(running):
        raise SystemExit(f"Expected the full {environment} stack to be running.")
    pending.mkdir()
    try:
        compose("stop", "--timeout", "90", *SERVICES)
        save(pending / "portal.dump", "exec", "-T", "db",
             "pg_dump", "-U", "portal", "-Fc", "portal")
        save(pending / "media.tar.gz", "run", "--rm", "-T", "--no-deps", "django",
             "tar", "-czf", "-", "-C", "/app/media", ".")
        (pending / "environment").write_text(environment, encoding="utf-8")
        pending.rename(destination / stamp)
        print(destination / stamp)
    finally:
        compose("start", "django", "scheduler", "web")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=["uat", "production"])
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    main(args.environment, args.destination.resolve())
