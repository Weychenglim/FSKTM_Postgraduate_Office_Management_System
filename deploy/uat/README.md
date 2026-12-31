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
