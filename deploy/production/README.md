# Production deployment

This is a single-host deployment with planned downtime for backup and upgrades. The host is a single point of failure. Confirm the faculty's hosting, privacy, recovery, monitoring and release requirements in the [runbook](../RELEASE_RUNBOOK.md) before going live.

## Prepare the release

1. Build and test the shared images in [UAT](../uat/README.md). Check the browser for CSP violations on all supported workflows. Production enforces the policy that UAT reports.
2. Promote the tested `fsktm-uat-api:local` and `fsktm-uat-web:local` images to an approved private registry with a unique release tag. Record their digests for rollback. Set `PRODUCTION_API_IMAGE` and `PRODUCTION_WEB_IMAGE` to the approved image references, preferably `registry/repository@sha256:...`. Production does not build from a working tree.
3. On a separate Linux host, from `deploy/production`, use `umask 077` and copy `.env.example` to `.env` once. Generate three independent secrets with `python3 -c "import secrets; print(secrets.token_urlsafe(56))"` in a private terminal. Provision the approved STARTTLS SMTP sender, a DNS hostname without scheme or port, and the approved interface IP. Unset conflicting shell variables before running Compose.
4. Set `TLS_DIR` to an absolute, dedicated directory containing `live/<hostname>/fullchain.pem` and `privkey.pem` including any symlink targets. Use a trusted certificate and automate renewal and Nginx reloads. Allow only the intended clients to reach ports 80 and 443. Keep management access restricted. Use separate encrypted storage for database, media and backups.

## Deploy and verify

Run on the approved host with Docker Compose v2 or newer. The project name is `fsktm-production`. Preserve that name for backup. Use `config --quiet` to avoid printing credentials.

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --no-build --wait
docker compose ps
docker compose logs --tail 30 prepare scheduler
docker compose exec -T web nginx -t
```

The preparation job runs deployment checks, migrations, database cache creation and static collection. One scheduler runs the same jobs as UAT, including real email reminders and FAQ retention. Start it only when delivery and retention are approved. Check HTTPS at the actual hostname, `/api/health/`, sign-in, roles, mail and private downloads. Verify the enforced CSP. Monitor external uptime, certificate expiry, disk and memory use, 5xx rates, scheduler failures and backup freshness. Docker rotates local logs. Configure alerts on the host before handover.

## Backups and rollback

The shared backup tool pauses writes and restarts services, which also runs scheduler startup jobs. Use a quiet window. Provision a restricted encrypted destination outside the checkout and schedule this example with the host operator after confirming the time zone and retention policy.

```cron
0 2 * * * cd /srv/fsktm/deploy/production && flock -n /private/prod-backups/backup.lock python3 ../scripts/backup.py production /private/prod-backups
```

Send complete snapshots to approved encrypted off-host storage. Protect configuration and secrets separately. Neither a schedule nor a remote destination is installed by Compose. Test a trusted snapshot in an isolated project with the matching release and no outbound mail. Replace the example timestamp and drill name for each run.

```sh
python3 ../scripts/restore.py production /private/prod-backups/20261222T020000Z fsktm-restore-prod01
docker compose -p fsktm-restore-prod01 stop db
```

Check migration status, storage reports, record counts and sample file contents. A restore drill never switches live traffic. For upgrades, pull the next release, back up using the current release, stop web, scheduler and Django, then switch image references and deploy. For rollback, follow the [recovery procedure](../RELEASE_RUNBOOK.md) with the previous image pair and schema-compatible data. Preserve both the failed state and any new writes. Never run `down -v` on production.
