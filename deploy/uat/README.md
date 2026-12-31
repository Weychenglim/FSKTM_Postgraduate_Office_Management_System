# Single-host UAT

For Azure for Students, follow the [hosted UAT guide for phases 7–11](AZURE.md). The local setup and smoke scripts below target loopback only.

Use synthetic data only. Run the commands from `deploy/uat` with Docker Compose v2 or newer, Python 3.11+ and OpenSSL. Reserve loopback ports 80 and 443. Docker must run Linux containers.

## UAT email addresses

| Account | Example |
|---|---|
| Fictional student | `wga260001@siswa.um.uat` |
| Fictional lecturer | `ali@um.uat` |
| Linked coordinator | `ali+coordinator@um.uat` |
| Fictional office user | `office@um.uat` |

When the Student Registry fills a missing email, UAT Compose supplies `siswa.um.uat`. Enter fictional staff addresses manually and review any email columns before importing. Supplied addresses and existing accounts stay unchanged.

Use a mailbox the tester controls for activation, password resets and delivery tests. The `.uat` suffix labels dummy data only. Live SMTP still attempts delivery and may return bounces. For a dummy-only batch, the Office can hold invitations during import.

## Phase 12 — Start hosted UAT from the original Campus scenarios

Use this once on a migrated UAT deployment with its Technical Administrator already created and no portal accounts or configured semester. The package runs the [hosted sample loader](data/README.md) with the [Campus scenarios](../campus/fixtures.py), [presentation settings](../campus/migrate_presentation.py), FAQ data and 17 listed office files. Use this package or the in-checkout loader once per database. The package reads no Campus database, personal uploads, passwords or sessions.

These scenarios target Semester I 2026/2027. Load them before 28 February 2027. They include 54 FAQ answers, two reference documents, four submissions and five students with both supervisor and panel appointments. The separate [student import workbook](data/Student%20Import%20Sample.xlsx) is for manual testing later.

From the checkout root in Windows PowerShell, build and upload the package. Set `$Key` and `$VmIp` to the same values as for the application upload.

```powershell
$Package = Join-Path $env:TEMP 'fsktm-uat-seed.pyz'
.\.venv\Scripts\python.exe deploy/uat/seed.py --build $Package
Get-FileHash $Package -Algorithm SHA256
scp -i $Key $Package "azureuser@${VmIp}:fsktm-uat-seed.pyz"
```

On Ubuntu, compare the checksum first. Give the unprivileged container read access to the package. Run the installer as the SSH user. It uses sudo for Docker.

```bash
sha256sum ~/fsktm-uat-seed.pyz
chmod 644 ~/fsktm-uat-seed.pyz
python3 ~/fsktm-uat-seed.pyz
```

The default run stores files in temporary storage and rolls back the records. Database sequences may advance. Check for 38 accounts, 24 students, 17 applications, 5 panel appointments, 54 FAQ entries, 2 FAQ references, 52 files and 4 submissions. After a successful dry run, apply once while testers are signed out.

```bash
python3 ~/fsktm-uat-seed.pyz --apply
cd /srv/fsktm/deploy/uat
sudo docker compose exec -T django python manage.py check_document_storage
sudo docker compose exec -T django python manage.py rebuild_faq_index
less ~/fsktm-uat-accounts.md
```

The private account sheet is created exclusively in the SSH user's home directory. Share only each tester's assigned login privately. The installer generates 38 new passwords and suppresses outbound mail within the setup process. The sample accounts start with email alerts off. Use a controlled inbox and enable alerts for a tester who needs email. The installer refuses a second import. Preserve the sheet and investigate any failed or interrupted attempt before retrying.

Use `nur.roslan12@siswa.um.uat` to begin a fresh RP1 application. Research Proposal is mandatory. Supervisor applications close 21 days after setup and panel recommendations close after 35 days. The Office can select the 100-mark RP1 Supervisor Progress Assessment and RP1 Panel Proposal Assessment under Marks Entry. Evaluation periods and submitted marks from the presentation are omitted.

## Local rehearsal

```sh
python local_setup.py
docker compose config --quiet
docker compose build
docker compose up -d --wait
docker compose logs prepare scheduler
python smoke.py
```

Run setup only once. It generates ignored credentials, a 14-day self-signed certificate and a deliberately unreachable mail host. The smoke test connects to loopback with the test certificate and hostname. It needs no hosts file changes. It checks the portal shell, API and admin through Nginx. Test actual mail separately with an approved sandbox.

Use `docker compose down` to stop and preserve the volumes. Keep the matching credentials. Never add `-v` to that command for data you need. Restart the existing local images with `docker compose up -d --no-build --wait`.

The API and scheduler use the image built by `prepare`. The one-off preparation job runs Django deployment checks, migrations, database cache creation and static collection. One scheduler runs all jobs at startup, then checks for missing marks tasks every minute, releases announcements every five minutes and checks three-day reminders every fifteen minutes after successful marks generation. FAQ retention runs daily and storage reporting weekly in Kuala Lumpur time. Check scheduler logs for errors. Keep a single scheduler. Restarting repeats the startup checks.

## Backup and recovery drill

Schedule a short outage when the system is idle. Prevent other writers, deployments and overlapping backups. Use a restricted, encrypted destination outside the checkout. From the running stack, the following stops web, scheduler and Django, snapshots PostgreSQL and media, then starts the services again.

```sh
python ../scripts/backup.py uat /private/uat-backups
python ../scripts/restore.py uat /private/uat-backups/20261222T020000Z fsktm-restore-drill1
docker compose -p fsktm-restore-drill1 stop db
```

Use a new project name for each drill. Restore only trusted, complete pairs with the matching application version. The drill leaves the restored database and media isolated, checks migrations and reports missing documents. Inspect the report and open a sample private file before accepting recovery. Back up secrets separately. Copy completed pairs off-host, monitor failures and agree retention with the faculty. An example Linux cron entry for a running host follows. Adjust paths and maintenance window. No host schedule is installed automatically.

```cron
0 2 * * * cd /srv/fsktm/deploy/uat && flock -n /srv/fsktm-backups/backup.lock python3 ../scripts/backup.py uat /srv/fsktm-backups
```

## Before hosted testing

Follow the [release gates](../RELEASE_RUNBOOK.md). Use a fresh checkout, copy `.env.example` to `.env` and supply independent secrets, the dedicated UAT SMTP account and a real DNS hostname without a scheme or port. Use a random Django key of at least 50 characters. Only bind a reachable IP after access restrictions are in place. Point `TLS_DIR` at a dedicated certificate directory containing `live/<hostname>/fullchain.pem` and `privkey.pem`, including any symlink targets. Reload Nginx after renewal. Test the actual host, delivery, roles and storage before inviting testers. Keep the database and Gunicorn ports private.

For upgrades, take and verify a backup first. Build both images, stop the old application services, then run `docker compose up -d --wait`. Check logs and repeat the release gates. Retain the previous release and snapshot for rollback.

Use the actual snapshot timestamp in the restore command above. [Production](../production/README.md) consumes the reviewed images in its own project. Keep this directory's credentials, local certificates and synthetic records in UAT.
