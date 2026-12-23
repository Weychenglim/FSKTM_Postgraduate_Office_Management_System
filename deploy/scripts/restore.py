"""Restore a trusted snapshot into a fresh, isolated Compose project."""

import argparse
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def restore(environment, source, project):
    if not re.fullmatch(r"fsktm-restore-[a-z0-9-]+", project):
        raise SystemExit("Use a fresh project name starting with fsktm-restore-.")

    def compose(*args, **kwargs):
        return subprocess.run(["docker", "compose", "-p", project, "-f", "compose.yaml", *args],
                              cwd=ROOT / environment, check=True, **kwargs)

    if source.name.endswith(".partial"):
        raise SystemExit("Incomplete backup.")
    # Snapshots predating the production stack were exclusively UAT.
    marker = source / "environment"
    origin = marker.read_text(encoding="utf-8").strip() if marker.is_file() else "uat"
    if origin != environment:
        raise SystemExit("Backup environment does not match the selected deployment.")
    for kind in ("volume", "container"):
        existing = subprocess.check_output([
            "docker", kind, "ls", *(["-a"] if kind == "container" else []),
            "-q", "--filter", f"label=com.docker.compose.project={project}",
        ])
        if existing.strip():
            raise SystemExit("Use a new project. Existing volumes and containers are protected.")

    with (source / "portal.dump").open("rb") as db, (source / "media.tar.gz").open("rb") as media:
        compose("up", "-d", "--wait", "db")
        compose("exec", "-T", "db", "pg_restore", "--exit-on-error", "--single-transaction",
                "-U", "portal", "-d", "portal", stdin=db)
        compose("run", "--rm", "--no-deps", "-T", "django",
                "tar", "-xzf", "-", "-C", "/app/media", stdin=media)
        for command in (["migrate", "--check"], ["check_document_storage"]):
            compose("run", "--rm", "--no-deps", "-T", "django", "python", "manage.py", *command)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=["uat", "production"])
    parser.add_argument("source", type=Path)
    parser.add_argument("project", help="New project name starting with fsktm-restore-")
    args = parser.parse_args()
    restore(args.environment, args.source.resolve(), args.project)
