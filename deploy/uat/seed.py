"""Build an offline UAT starter from the Campus scenarios, or run it on the VM."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

PACKAGE = "fsktm-uat-seed.pyz"


def build(destination):
    source = Path(__file__).resolve()
    data = source.parent / "data"
    manifest = json.loads((data / "office-files.json").read_text(encoding="utf-8"))
    with ZipFile(destination, "w", compression=ZIP_DEFLATED) as bundle:
        bundle.write(source, "__main__.py")
        for name in ("fixtures.py", "migrate_presentation.py"):
            bundle.write(source.parents[1] / "campus" / name, "campus/" + name)
        for name in ("load.py", "students.py", "records.py", "faq.json", "office-files.json"):
            bundle.write(data / name, "uat/data/" + name)
        for row in manifest:
            name = row["file"]
            if Path(name).name != name or Path(name).suffix not in {".docx", ".pdf", ".xlsx"}:
                raise ValueError("Invalid office document name")
            bundle.write(data / "office-files" / name, "uat/data/office-files/" + name)
    print(destination)


def prepare(apply):
    # The file validators and reference importer need ordinary filesystem paths.
    with TemporaryDirectory() as directory, ZipFile(sys.argv[0]) as bundle:
        bundle.extractall(directory)
        command = [sys.executable, str(Path(directory) / "uat/data/load.py")]
        if apply:
            command.append("--save")
        sys.exit(subprocess.call(command))


def run_on_vm(apply):
    archive = Path(sys.argv[0]).resolve()
    command = ["sudo", "docker", "compose", "run", "--rm", "--no-deps", "-T",
               "-v", f"{archive}:/tmp/{PACKAGE}:ro", "django", "python", f"/tmp/{PACKAGE}", "--inside"]
    directory = Path("/srv/fsktm/deploy/uat")
    if not apply:
        subprocess.run(command, cwd=directory, check=True)
        print("Dry run passed. No accounts saved.")
        return
    os.umask(0o077)
    sheet = Path.home() / "fsktm-uat-accounts.md"
    with sheet.open("x") as output:
        result = subprocess.run(command + ["--apply"], cwd=directory, stdout=output)
    if result.returncode:
        if sheet.stat().st_size == 0:
            sheet.unlink()
        raise SystemExit("Setup did not finish. Check the output before retrying.")
    print("Setup complete. Private account sheet:", sheet)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, metavar="OUTPUT.pyz")
    parser.add_argument("--apply", action="store_true", help="Save the verified accounts and settings")
    parser.add_argument("--inside", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.build:
        build(args.build)
    elif args.inside:
        prepare(args.apply)
    else:
        run_on_vm(args.apply)
