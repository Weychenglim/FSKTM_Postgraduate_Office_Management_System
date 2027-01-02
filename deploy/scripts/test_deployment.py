"""Validate both Compose models with ephemeral credentials. No containers required."""

import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest

from backup import main as backup
from restore import restore

ROOT = Path(__file__).resolve().parents[1]


def render(target, *, release=True):
    values = {
        "PORTAL_HOST": f"{target}.example.test", "BIND_IP": "127.0.0.1",
        "EMAIL_HOST": "smtp.invalid", "EMAIL_HOST_USER": "probe@example.invalid",
        "DEFAULT_FROM_EMAIL": "probe@example.invalid",
        **{key: secrets.token_urlsafe(50) for key in
           ("DJANGO_SECRET_KEY", "POSTGRES_PASSWORD", "PORTAL_DB_PASSWORD", "EMAIL_HOST_PASSWORD")},
    }
    if release:
        values.update(PRODUCTION_API_IMAGE="example.invalid/api:probe",
                      PRODUCTION_WEB_IMAGE="example.invalid/web:probe")
    with TemporaryDirectory() as directory:
        values["TLS_DIR"] = Path(directory).as_posix()
        env_file = Path(directory) / "test.env"
        env_file.write_text("".join(f"{k}={v}\n" for k, v in values.items()), encoding="utf-8")
        env = {key: value for key, value in os.environ.items()
               if key not in values and not key.startswith(("COMPOSE_", "PRODUCTION_"))}
        result = subprocess.run(
            ["docker", "compose", "--env-file", str(env_file), "config", "--format", "json"],
            cwd=ROOT / target, env=env, text=True, capture_output=True, check=True,
        )
    return json.loads(result.stdout)


class DeploymentTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("docker"), "Docker Compose required")
    def test_environments_are_isolated(self):
        uat, prod = render("uat"), render("production")
        for target, model in (("uat", uat), ("production", prod)):
            self.assertEqual(model["name"], "fsktm-" + target)
            services = model["services"]
            self.assertEqual({k for k, v in services.items() if v.get("ports")}, {"web"})
            for name in ("django", "scheduler", "prepare"):
                self.assertEqual(services[name]["image"], services["prepare"]["image"])
                self.assertEqual(services[name]["environment"]["DJANGO_DEBUG"], "False")
                self.assertEqual(services[name]["environment"]["ENABLE_DEMO_ACCOUNTS"], "False")
                if target == "uat":
                    self.assertEqual(services[name]["environment"]["REGISTRY_STUDENT_EMAIL_DOMAIN"], "siswa.um.uat")
                else:
                    self.assertNotIn("REGISTRY_STUDENT_EMAIL_DOMAIN", services[name]["environment"])
            self.assertTrue(Path(services["db"]["volumes"][1]["source"]).is_file())
            self.assertTrue(all(mount["read_only"] for mount in services["web"]["volumes"]))
            self.assertFalse(any(mount["source"] == "media" for mount in services["web"]["volumes"]))
            self.assertEqual(services["web"]["environment"]["CSP_MODE"],
                             "enforced" if target == "production" else "report-only")
        for volume in uat["volumes"]:
            self.assertNotEqual(uat["volumes"][volume]["name"], prod["volumes"][volume]["name"])
        self.assertFalse(any("build" in service for service in prod["services"].values()))
        with self.assertRaises(subprocess.CalledProcessError):
            render("production", release=False)

    def test_protect_backup_and_live_projects(self):
        with self.assertRaises(SystemExit):
            backup("production", ROOT)
        with TemporaryDirectory() as directory:
            source = Path(directory)
            with self.assertRaises(SystemExit):
                restore("production", source, "fsktm-restore-test")
            (source / "environment").write_text("production", encoding="utf-8")
            with self.assertRaises(SystemExit):
                restore("uat", source, "fsktm-restore-test")
            with self.assertRaises(SystemExit):
                restore("production", source, "fsktm-production")
