"""Check the hosted UAT package boundary without using a live database."""

import contextlib
import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
installer = runpy.run_path(str(ROOT / "uat/seed.py"))


class SeedPackageTests(unittest.TestCase):
    def test_bundle_contains_only_loader_and_declared_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "seed.pyz"
            with contextlib.redirect_stdout(io.StringIO()):
                installer["build"](path)
            with ZipFile(path) as bundle:
                modules = ["__main__.py", "campus/fixtures.py", "campus/migrate_presentation.py",
                           "uat/data/load.py", "uat/data/students.py", "uat/data/records.py"]
                manifest = json.loads(bundle.read("uat/data/office-files.json"))
                files = ["uat/data/office-files/" + item["file"] for item in manifest]
                self.assertEqual(len(set(files)), 17)
                self.assertCountEqual(bundle.namelist(), modules + files + [
                    "uat/data/office-files.json", "uat/data/faq.json",
                ])
                self.assertEqual(len(json.loads(bundle.read("uat/data/faq.json"))["entries"]), 54)
                self.assertIsNone(bundle.testzip())
                for name in modules:
                    compile(bundle.read(name), name, "exec")

    def test_vm_preview_never_requests_apply_or_opens_a_sheet(self):
        with patch.object(subprocess, "run") as run, patch.object(Path, "home") as home:
            with contextlib.redirect_stdout(io.StringIO()):
                installer["run_on_vm"](False)
            home.assert_not_called()
            self.assertNotIn("--apply", run.call_args.args[0])
            self.assertTrue(run.call_args.kwargs["check"])

    def test_existing_private_sheet_prevents_apply(self):
        with tempfile.TemporaryDirectory() as directory:
            sheet = Path(directory) / "fsktm-uat-accounts.md"
            sheet.write_text("existing")
            with patch.object(Path, "home", return_value=sheet.parent), patch.object(subprocess, "run") as run:
                with patch("os.umask"), self.assertRaises(FileExistsError):
                    installer["run_on_vm"](True)
                run.assert_not_called()
            self.assertEqual(sheet.read_text(), "existing")
