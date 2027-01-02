# Azure for Students · FSKTM UAT deployment

Follow phases [7](#phase-7--create-the-vm), [8](#phase-8--secure-the-host-and-install-docker), [9](#phase-9--configure-dns-https-and-mail), [10](#phase-10--deploy-and-verify) and [11](#phase-11--back-up-and-monitor). This is a first installation on a dedicated Ubuntu VM. It is a guide, not a record of a live deployment.

**Before spending credits** agree on the allowed region, test dates, spending limit, who can connect and how long to retain backups. Use fictional records and [UAT email addresses](README.md#uat-email-addresses). Use tester-controlled inboxes for live delivery checks. Prepare your admin public IPv4 and the testers’ public network ranges. A campus VPN with a known exit IP is convenient. A laptop’s Wi-Fi address such as `192.168.x.x` is not its public address.

**Where to type** — PowerShell runs on your Windows laptop. Bash runs after SSH into Ubuntu. Run one block at a time and stop on errors. Keep the Windows terminal available for file transfer. Replace example values with the ones from your deployment. Never paste credentials into chat or Git.

## Phase 7 — Create the VM

1. In the [Azure portal](https://portal.azure.com/), open **Subscriptions → Azure for Students**. Check the remaining credit, expiry and current region restrictions. In **Cost Management → Budgets → Add**, if available, set email alerts at 50%, 80% and 100% of the agreed monthly budget. Alerts do not shut down services. Check **Cost analysis** during testing.
2. In **Resource groups → Create**, create `rg-fsktm-uat` for this deployment. Keep any backup account you want to retain in a separate group.
3. On Windows, create a dedicated key. Use a passphrase. If the file already exists, reuse your own UAT key or choose a different filename. Never overwrite another key.

```powershell
$Key = "$HOME\.ssh\fsktm-uat"
New-Item -ItemType Directory -Force -Path "$HOME\.ssh" | Out-Null
ssh-keygen -t rsa -b 4096 -f $Key
Get-Content "$Key.pub"
```

4. Go to **Virtual machines → Create → Azure virtual machine**. Use these starting values.

| Portal setting | Selection |
|---|---|
| Subscription and resource group | Azure for Students · `rg-fsktm-uat` |
| Name and region | `vm-fsktm-uat` · Indonesia Central if still permitted |
| Availability and priority | No infrastructure redundancy required · regular, Spot off |
| Image and security | Ubuntu Server 24.04 LTS, x64 Gen2 · Trusted Launch if supported |
| Size | `Standard_B2als_v2`, 2 vCPUs and 4 GiB. Recheck availability and price |
| Authentication | SSH public key · username `azureuser` · use existing public key and paste only the `.pub` output |
| Public inbound ports | **None**. Add restricted rules in phase 8 |
| OS disk | 64 GiB Standard SSD LRS, persistent. Leave encryption enabled |
| Networking | New dedicated virtual network, subnet, NIC network security group (NSG) and Standard static public IPv4. No load balancer |
| Management | Enable system-assigned managed identity for phase 11. Check auto-shutdown time and time zone |

5. Review optional paid services, storage and outbound connectivity. The VM’s own public IP provides an explicit outbound path for the package downloads and mail relay. Check **Review + create** before clicking **Create**. Creation starts usage. The [earlier estimate](../../docs/AZURE_UAT_CHECK_2026-12-21.md) was US$39.69 for 730 hours including disk and public IPv4. Reprice before committing. Backups, transactions, monitoring and traffic may cost extra.
6. Open **Go to resource → Overview / Networking**. Record the public IP for SSH and DNS, the private IP for Docker and the NSG name. Set the NIC’s private IP allocation to **Static** at its existing address under **Network interface → IP configurations** before deployment. Leave Ubuntu networking on DHCP.

**Pass** — The VM says Running, has both addresses and has no unrestricted SSH rule. If the size is unavailable, check regional and family quotas again. Avoid accepting a more expensive default size automatically.

[Microsoft VM creation](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal) · [Budget alerts](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets)

## Phase 8 — Secure the host and install Docker

### 8.1 Set the Azure firewall

Open **VM → Networking → Network settings → NSG → Inbound security rules → Add**. Use TCP, source port `*`, destination the VM private IP, and action Allow. Lower priority numbers run first.

| Priority | Source | Destination port | Purpose |
|---|---|---|---|
| 100 | Your admin public IPv4 with `/32` | 22 | SSH |
| 110 | Admin and approved tester public IPs or CIDRs | 443 | HTTPS |
| 120 | Internet | 80 | Let’s Encrypt HTTP-01 validation and HTTP redirect only |

Keep the default deny for other Internet traffic. Remove broader overlapping allows. Check the effective rules on both NIC and subnet. Use a dedicated network without untrusted internal clients. Never publish ports 8000, 5432, 3000 or Docker’s management socket. Port 587 is **outbound**. If the faculty disallows public port 80, use an approved DNS-01 certificate procedure instead of the standalone steps below.

### 8.2 Connect safely

In **VM → Run command → RunShellScript**, obtain the server fingerprints over the Azure control plane.

```bash
for key in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf "$key"; done
```

In Windows PowerShell enter the VM’s public IPv4. Accept the first SSH prompt only if its fingerprint matches the corresponding result. If your admin IP changes, update the /32 rule in Azure.

```powershell
$Key = "$HOME\.ssh\fsktm-uat"
$VmIp = Read-Host 'VM public IPv4'
ssh -i $Key "azureuser@$VmIp"
```

### 8.3 Patch Ubuntu and install Docker

In Ubuntu run the following on the fresh VM. If the reboot marker appears, run `sudo reboot`, wait and reconnect before continuing.

```bash
sudo apt-get update
sudo apt-get upgrade -y
sudo apt-get install -y ca-certificates curl python3 openssl certbot dnsutils
lsb_release -ds
ip -4 -brief address
if test -f /var/run/reboot-required; then echo "Reboot required"; fi
```

Install Docker Engine and the Compose plugin from Docker’s Ubuntu repository.

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<'EOF'
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: amd64
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker run --rm hello-world
sudo docker compose version
df -h /
free -h
```

**Pass** — Docker prints its hello message and Compose reports v2 or newer. Keep using `sudo`. Docker can bypass UFW for published ports, so maintain the Azure NSG and verify exposure externally. No host Nginx, PostgreSQL, Node or Gunicorn installation is needed.

[NSG rules](https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview) · [Verify SSH host keys](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/ssh-from-windows) · [Docker on Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

## Phase 9 — Configure DNS, HTTPS and mail

### 9.1 Get a hostname

1. In the portal open the VM’s **Public IP address → Configuration → DNS name label**. Pick an available label such as `fsktm-uat-<unique-suffix>`. Save and copy the **exact** fully qualified DNS name shown by Azure. It can include an extra scope string. This avoids buying a domain. Alternatively, ask the faculty to point a dedicated DNS A record at the public IPv4.
2. In Ubuntu enter just the hostname, without `https://`, a port or a path. Confirm the A record matches the public IPv4. Fix any stale IPv6 record before requesting a certificate. Repeat the first line after reconnecting if needed.

```bash
read -rp 'Portal hostname: ' FQDN
dig +short A "$FQDN"
dig +short AAAA "$FQDN"
```

### 9.2 Obtain a certificate before starting Nginx

Run this while port 80 is free. Follow Certbot’s prompts, including the contact email and subscriber agreement. Use a dedicated certificate directory so the container receives only this site’s certificate and key.

```bash
sudo certbot certonly --standalone --cert-name "$FQDN" -d "$FQDN"
sudo certbot certificates
sudo install -d -m 700 /etc/fsktm-tls
sudo install -d -m 755 /etc/letsencrypt/renewal-hooks/{pre,deploy,post}
sudo tee /etc/letsencrypt/renewal-hooks/deploy/fsktm-copy >/dev/null <<'EOF'
#!/bin/sh
set -eu
src=${RENEWED_LINEAGE:?}
dst=/etc/fsktm-tls/live/$(basename "$src")
install -d -m 700 "$dst"
install -m 644 "$src/fullchain.pem" "$dst/fullchain.pem"
install -m 600 "$src/privkey.pem" "$dst/privkey.pem"
EOF
sudo chmod 700 /etc/letsencrypt/renewal-hooks/deploy/fsktm-copy
sudo env RENEWED_LINEAGE="/etc/letsencrypt/live/$FQDN" /etc/letsencrypt/renewal-hooks/deploy/fsktm-copy
sudo openssl x509 -in "/etc/fsktm-tls/live/$FQDN/fullchain.pem" -noout -dates -checkhost "$FQDN"
```

**Pass** — A valid certificate matches the portal hostname. If issuance fails, check public DNS, the NSG and port 80. For a shared-domain issuance limit, use a faculty-controlled name or wait for the retry time. Do not bypass certificate validation. Finish renewal setup in phase 10 once the web container exists.

### 9.3 Prepare SMTP

For live delivery, use the dedicated UAT Gmail account with its own app password. Keep the credentials in a password manager. For a capture-only rehearsal use an SMTP sandbox. Test connectivity from Ubuntu without credentials.

```bash
read -rp 'SMTP hostname: ' SMTP_HOST
openssl s_client -starttls smtp -connect "$SMTP_HOST:587" -servername "$SMTP_HOST" -verify_hostname "$SMTP_HOST" -verify_return_error -brief </dev/null
```

**Pass** — TLS verification succeeds. This checks the connection. Phase 10 checks credentials and actual message capture.

[Azure DNS labels](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses/) · [HTTP-01](https://letsencrypt.org/docs/challenge-types/) · [Azure SMTP guidance](https://learn.microsoft.com/en-us/azure/virtual-network/troubleshoot-outbound-smtp-connectivity)

## Phase 10 — Deploy and verify

### 10.1 Upload a reviewed release

Open a second **Windows PowerShell** in the project root. Check the release first. `git archive` includes only committed files. Review any pending backend or frontend changes and commit only intended, tested changes before selecting the release. Avoid uploading the entire working folder, local credentials, Campus accounts or database files.

```powershell
git status --short -- backend frontend deploy
git log -1 --oneline
.\.venv\Scripts\python.exe -m unittest discover -s deploy/scripts
```

When satisfied, package just the paths the deployment uses. Inspect the archive listing. Stop if it includes secrets, production data or unexpected private files. The blank `.env.example` template is expected.

```powershell
$Key = "$HOME\.ssh\fsktm-uat"
$VmIp = Read-Host 'VM public IPv4'
$Release = git rev-parse HEAD
$Bundle = Join-Path $env:TEMP "fsktm-uat-$Release.tar.gz"
git archive --format=tar.gz --output="$Bundle" $Release -- backend frontend deploy/compose.yaml deploy/docker deploy/nginx deploy/scripts deploy/uat deploy/campus
if ($LASTEXITCODE -ne 0) { throw 'Archive failed' }
tar -tzf $Bundle
Get-FileHash -Algorithm SHA256 $Bundle
```

Record the commit and SHA-256. Then transfer the archive.

```powershell
scp -i $Key $Bundle "azureuser@${VmIp}:fsktm-uat.tar.gz"
```

In **Ubuntu**, compare the checksum with the Windows value before extracting.

```bash
sha256sum ~/fsktm-uat.tar.gz
```

For first installation only, use a new root-owned directory. Stop if the directory already exists. Later upgrades need a backup and a separate staged release.

```bash
sudo mkdir -m 755 /srv/fsktm &&
sudo tar --no-same-owner -xzf ~/fsktm-uat.tar.gz -C /srv/fsktm
cd /srv/fsktm/deploy/uat
ls -la
```

### 10.2 Create the hosted environment file

Run in `/srv/fsktm/deploy/uat`. Generate three independent secrets without printing them. The script refuses to overwrite an existing file. Never run `local_setup.py` here. It sets a local certificate and unreachable SMTP host.

```bash
sudo python3 - <<'PY'
import os, secrets
from pathlib import Path
os.umask(0o077)
keys = {"DJANGO_SECRET_KEY", "POSTGRES_PASSWORD", "PORTAL_DB_PASSWORD"}
with Path(".env").open("x") as out:
    for line in Path(".env.example").read_text().splitlines():
        key = line.partition("=")[0]
        if key in keys:
            line = key + "=" + secrets.token_urlsafe(56)
        if not line.startswith("#"):
            print(line, file=out)
PY
sudo nano .env
```

Edit these fields, leaving the generated secrets intact. Save in nano with Ctrl+O, Enter, Ctrl+X.

| Field | Enter |
|---|---|
| `PORTAL_HOST` | Exact DNS name from 9.1 |
| `BIND_IP` | VM **private IPv4** from `ip -4 -brief address`. Azure maps the public IP to it |
| `TLS_DIR` | `/etc/fsktm-tls` |
| `EMAIL_HOST`, `EMAIL_PORT` | `smtp.gmail.com` and `587` for Gmail with STARTTLS |
| `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` | Dedicated Gmail address and that account's app password without grouping spaces. Use Compose single quotes for literal values containing `$` or `#` and escape embedded quotes |
| `DEFAULT_FROM_EMAIL` | The same dedicated Gmail address |

Save the credentials separately in approved secure storage. The database passwords initialize the empty volume once. Editing them later does not change an existing PostgreSQL password. Use `config --quiet` to avoid printing secrets.

### 10.3 Start and inspect the five services

```bash
cd /srv/fsktm/deploy/uat
sudo docker compose config --quiet
sudo docker compose build --pull prepare web
sudo docker compose up -d --no-build --wait
sudo docker compose ps -a
sudo docker compose logs --tail 40 prepare scheduler
sudo docker compose exec -T web nginx -t
sudo docker compose exec -T django python manage.py migrate --check
sudo docker stats --no-stream
```

**Pass** — `prepare` exits with code 0 after migrations and static collection. `db` and `django` are healthy. `web` and exactly one `scheduler` are running. Only `web` publishes host ports 80 and 443. If the build runs out of memory, build the images one at a time and check `free -h` and `df -h /`. Inspect failures with `sudo docker compose logs --tail 60 SERVICE`, replacing SERVICE with the failing name. Keep logs private.

### 10.4 Automate HTTPS renewal

The existing Nginx configuration redirects HTTP and does not serve ACME challenge files. On this **dedicated one-certificate VM**, Certbot needs port 80 during renewal. These hooks briefly stop just the web container, copy renewed files using the phase 9 hook, then restart the web container if it was running. Run the dry run outside a presentation or backup window.

```bash
sudo tee /etc/letsencrypt/renewal-hooks/pre/fsktm-stop >/dev/null <<'EOF'
#!/bin/sh
set -eu
cd /srv/fsktm/deploy/uat
if docker compose ps --status running --services | grep -qx web; then
    docker compose stop web
    touch /run/fsktm-renew-web
fi
EOF
sudo tee /etc/letsencrypt/renewal-hooks/post/fsktm-start >/dev/null <<'EOF'
#!/bin/sh
set -eu
cd /srv/fsktm/deploy/uat
if test -f /run/fsktm-renew-web; then
    docker compose start web
    unlink /run/fsktm-renew-web
fi
EOF
sudo chmod 700 /etc/letsencrypt/renewal-hooks/{pre/fsktm-stop,post/fsktm-start}
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
sudo systemctl list-timers certbot.timer
sudo docker compose ps web
```

Confirm renewal simulation succeeded and the portal responds again. The dry run normally skips deployment hooks. Check the live certificate after the first real renewal. If the web service stays stopped, run `sudo docker compose start web` and investigate `sudo journalctl -u certbot.service`. Keep public port 80 reachable for renewals. [Certbot renewal hooks](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates)

### 10.5 Check from the tester network and create accounts

On **Windows PowerShell** from an allowed network, use the actual hostname. The repository’s `smoke.py` only tests loopback.

```powershell
$Portal = Read-Host 'Portal hostname'
curl.exe -I "http://$Portal/"
curl.exe -fsS "https://$Portal/api/health/"
curl.exe -I "https://$Portal/"
curl.exe -I "https://$Portal/admin/login/"
curl.exe -I "https://$Portal/static/admin/css/base.css"
```

Expect HTTP 301 to HTTPS, health JSON with `"status": "ok"`, a working frontend, admin page and CSS, a trusted certificate and the UAT `Content-Security-Policy-Report-Only` header. Verify a non-allowlisted connection cannot open HTTPS. Check the effective NSG rules for SSH, API and database isolation.

On **Ubuntu** create one technical administrator interactively. Use a unique password and a mailbox you control. Keep this account private.

```bash
cd /srv/fsktm/deploy/uat
sudo docker compose exec django python manage.py createsuperuser
sudo docker compose exec -T django python manage.py shell -c 'from django.conf import settings; from django.core.mail import send_mail; print(send_mail("FSKTM UAT check", "Synthetic mail test", None, [settings.EMAIL_HOST_USER], fail_silently=False))'
```

The command sends to the configured Gmail account. Check its inbox for one message. If using a sandbox, substitute a valid sandbox recipient for `settings.EMAIL_HOST_USER`. A return value of 1 alone does not prove receipt. Use the admin and portal workflows to prepare separate fictional Office, Coordinator, Lecturer and Student users and the relevant semester, RP1 eligibility, deadlines and rubrics. To load the same sample people and records as Campus, follow [UAT sample data](data/README.md). Do not import the laptop’s Campus database. Follow the [UAT address examples](README.md#uat-email-addresses). Use a real tester inbox for any account that needs an activation link. Gmail can attempt delivery to dummy addresses and report failures.

Before inviting testers, run the [acceptance walkthrough](../RELEASE_RUNBOOK.md#acceptance-walkthrough). Check sign-in, roles, activation and reset URLs, a private upload and authorized download, denial to a different student, announcements, marks generation, FAQ search and browser CSP warnings. Watch `sudo docker stats` during simultaneous sessions with the FAQ model loaded. The 4 GiB sizing is provisional. Complete phase 11 before relying on test data.

## Phase 11 — Back up and monitor

### 11.1 Prepare off-VM storage

The [backup tool](../scripts/backup.py) pauses web, scheduler and Django, saves a matching PostgreSQL dump and private media archive, then restarts the services. **Expect a short outage.** Use a quiet window. Do not overlap with upgrades, certificate renewals or other writers. Scheduler startup runs jobs again.

1. In Azure create a separate backup resource group and **Storage account** in an approved region. Select Standard general-purpose v2, LRS for this example, secure transfer required, encryption enabled, anonymous blob access disabled. Review charges. Allow the VM network to reach the Blob endpoint. For selected networks add the VM subnet and the appropriate Storage service endpoint.
2. Under **Data storage → Containers**, create private `fsktm-uat`. Enable soft delete under **Data protection** and agree on retention. LRS protects against loss of this VM but does not provide cross-region recovery.
3. Check **VM → Identity → System assigned → On**. At the **container** open **Access control (IAM) → Add role assignment → Storage Blob Data Contributor → Managed identity → Virtual machine → vm-fsktm-uat**. Scope this role to the backup container. Wait for permissions to propagate. If IAM is restricted, have the subscription owner grant access. Avoid embedding account keys in scripts.
4. On Ubuntu install [AzCopy](https://learn.microsoft.com/en-us/azure/storage/common/storage-use-azcopy-install-linux-package) and save the container URL without credentials. Use the actual **container URL** from its Properties, starting with `https://` and ending with `/fsktm-uat`, without a trailing slash or query string.

```bash
cd ~
curl -fsSLo packages-microsoft-prod.deb https://packages.microsoft.com/config/ubuntu/24.04/packages-microsoft-prod.deb
sudo dpkg -i packages-microsoft-prod.deb
sudo apt-get update
sudo apt-get install -y azcopy
azcopy --version
sudo install -d -m 700 /var/backups/fsktm-uat
read -rp 'Private Blob container URL: ' BLOB
printf '%s\n' "$BLOB" | sudo tee /etc/fsktm-blob-url >/dev/null
```

### 11.2 Test one complete backup and upload

The following root-owned wrapper uses a lock and [managed identity](https://learn.microsoft.com/en-us/azure/storage/common/storage-use-azcopy-authorize-managed-identity). It uploads the environment marker last and records success only after all uploads. Keep a separate secure copy of the release identifier and credentials. They are outside the database and media snapshot.

```bash
sudo tee /usr/local/sbin/fsktm-uat-backup >/dev/null <<'EOF'
#!/bin/bash
set -euo pipefail
umask 077
exec 9>/run/lock/fsktm-uat-backup.lock
flock -n 9
cd /srv/fsktm/deploy/uat
base=/var/backups/fsktm-uat
url=$(cat /etc/fsktm-blob-url)
[[ "$url" =~ ^https://[a-z0-9]+\.blob\.core\.windows\.net/fsktm-uat$ ]]
export AZCOPY_AUTO_LOGIN_TYPE=MSI
python3 ../scripts/backup.py uat "$base"
snapshot=$(find "$base" -mindepth 1 -maxdepth 1 -type d -name '????????T??????Z' | sort | tail -1)
test -s "$snapshot/environment"
cd "$snapshot"
sha256sum portal.dump media.tar.gz environment > SHA256SUMS
for file in portal.dump media.tar.gz SHA256SUMS environment; do
    azcopy copy "$file" "$url/${snapshot##*/}/$file" --overwrite=false
done
touch "$base/last-upload-ok"
echo "Uploaded ${snapshot##*/}"
EOF
sudo chmod 700 /usr/local/sbin/fsktm-uat-backup
sudo tee /etc/systemd/system/fsktm-uat-backup.service >/dev/null <<'EOF'
[Unit]
Description=FSKTM UAT database, private files and Blob upload
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
Environment=HOME=/root
ExecStart=/usr/local/sbin/fsktm-uat-backup
EOF
sudo systemctl daemon-reload
sudo systemctl start fsktm-uat-backup.service
sudo journalctl -u fsktm-uat-backup.service -n 25 --no-pager
cd /srv/fsktm/deploy/uat
sudo docker compose ps
```

**Pass** — The service exits successfully, the four files appear under one UTC timestamp in Azure, and HTTPS works again. If an upload fails, retain the local pair, correct the network or permissions and rerun the service during a quiet window. Ignore incomplete folders. Avoid accepting or sharing snapshots from untrusted sources.

### 11.3 Prove recovery from the off-VM copy

Check free space first. Use the exact timestamp from the successful upload. This downloads a fresh copy and uses a unique isolated project. On a small VM run the drill during quiet hours. For a separate recovery machine use the matching release, image, environment and authorized storage access.

```bash
cd /srv/fsktm/deploy/uat
df -h /
read -rp 'Snapshot UTC folder (YYYYMMDDTHHMMSSZ): ' STAMP
DRILL="fsktm-restore-$(date +%s)"
sudo env STAMP="$STAMP" DRILL="$DRILL" AZCOPY_AUTO_LOGIN_TYPE=MSI bash -euo pipefail <<'EOF'
[[ "$STAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]
url=$(cat /etc/fsktm-blob-url)
dest=$(mktemp -d /var/backups/fsktm-uat/drill.XXXXXXXX)
for file in portal.dump media.tar.gz SHA256SUMS environment; do
    azcopy copy "$url/$STAMP/$file" "$dest/$file"
done
(cd "$dest" && sha256sum -c SHA256SUMS)
python3 ../scripts/restore.py uat "$dest" "$DRILL"
EOF
sudo docker compose -p "$DRILL" ps
```

**Pass** — All hashes match, migrations are current and the document check reports no missing files. Verify expected record counts and a known synthetic file. Then stop the drill database with `sudo docker compose -p "$DRILL" stop db` in the same shell. The drill leaves isolated volumes for inspection and never switches live traffic. Review and remove only verified disposable drill data when finished. Never use `docker compose down -v` on UAT or production.

### 11.4 Schedule the backup

Example for 02:00 Malaysia time daily. Pick a time when the VM is running. This timer deliberately skips missed runs to avoid an unexpected outage during the next startup. For short sessions run the service manually before deallocation and check the upload.

```bash
sudo tee /etc/systemd/system/fsktm-uat-backup.timer >/dev/null <<'EOF'
[Unit]
Description=Nightly FSKTM UAT backup
[Timer]
OnCalendar=*-*-* 02:00:00 Asia/Kuala_Lumpur
Persistent=false
[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now fsktm-uat-backup.timer
sudo systemctl list-timers fsktm-uat-backup.timer certbot.timer
```

Check that the two timers avoid the same maintenance window. Agree on a retention period, configure a **Storage account → Lifecycle management** rule limited to this container and review local copies weekly. This example does not automatically delete local data. Remove older copies only after verifying recovery and retention requirements. Check space for snapshots, copied drills, Docker layers and logs.

### 11.5 Turn on monitoring

1. In **Azure Monitor → Alerts → Action groups**, create an email action group for the UAT operator. Send a **Test** notification and confirm it arrives.
2. In **VM → Alerts → Create → Alert rule**, select **Percentage CPU**, average above 85% over 15 minutes, and attach the group. Add a VM availability alert if offered, or a Resource Health alert for unexpected unavailability. Review costs before enabling. These are starting thresholds. Suppress planned maintenance alerts during deallocation.
3. For application monitoring run the following on the VM. It checks the real hostname against the private interface, certificate lifetime, scheduler, free space, available RAM and backup freshness every five minutes. Failures go to the local journal. The public path still needs an external check from an allowed tester network.

```bash
cd /srv/fsktm/deploy/uat
sudo tee /usr/local/sbin/fsktm-uat-check >/dev/null <<'EOF'
#!/bin/bash
set -euo pipefail
cd /srv/fsktm/deploy/uat
host=$(sed -n 's/^PORTAL_HOST=//p' .env)
ip=$(sed -n 's/^BIND_IP=//p' .env)
fail() { echo "FSKTM UAT: $1" >&2; exit 1; }
curl -fsS --max-time 10 --resolve "$host:443:$ip" "https://$host/api/health/" |
    python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("status") != "ok")' || fail HTTPS
openssl x509 -in "/etc/fsktm-tls/live/$host/fullchain.pem" -noout -checkend 1209600 || fail certificate
docker compose ps --status running --services | grep -qx scheduler || fail scheduler
if docker compose logs --since 5m scheduler 2>&1 | grep -F 'Failed ' >/dev/null; then fail scheduler-job; fi
df -P / | awk 'NR==2 {exit ($5+0 >= 85)}' || fail disk
awk '/^MemAvailable:/ {exit ($2 < 262144)}' /proc/meminfo || fail memory
test -n "$(find /var/backups/fsktm-uat/last-upload-ok -mmin -1560 -print)" || fail backup
EOF
sudo chmod 700 /usr/local/sbin/fsktm-uat-check
sudo /usr/local/sbin/fsktm-uat-check
sudo tee /etc/systemd/system/fsktm-uat-check.service >/dev/null <<'EOF'
[Unit]
Description=FSKTM UAT application checks
After=docker.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/fsktm-uat-check
EOF
sudo tee /etc/systemd/system/fsktm-uat-check.timer >/dev/null <<'EOF'
[Unit]
Description=Check FSKTM UAT every five minutes
[Timer]
OnBootSec=5min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now fsktm-uat-check.timer
sudo systemctl start fsktm-uat-check.service
sudo journalctl -u fsktm-uat-check.service -n 15 --no-pager
sudo systemctl list-timers 'fsktm-*'
```

4. Check the journal and `sudo systemctl --failed` before each UAT session. Investigate disk ≥85%, available RAM under 256 MiB, certificates expiring within 14 days or an upload older than 26 hours. The checks assume plain unquoted `PORTAL_HOST` and `BIND_IP` in `.env`. After a long shutdown, take a fresh backup. Check the last successful upload independently in Blob storage.
5. Azure platform alerts do **not** forward these local failures automatically. For unattended email alerts, connect both systemd units to an approved monitoring service or collect filtered guest logs with Azure Monitor Agent and configure a log alert for failed units. Test delivery and check ingestion costs before relying on it. Avoid forwarding secrets or reset URLs.

[Azure metric alerts](https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-create-metric-alert-rule) · [VM monitoring](https://learn.microsoft.com/en-us/azure/azure-monitor/vm/monitor-virtual-machine-alerts)

## Before and after each UAT session

- **Start** the VM in Azure. Check the current admin IP allowlist, `sudo docker compose ps -a` in the UAT directory, external HTTPS, email delivery, disk and scheduler logs. After a reboot, if Nginx cannot reach Django, check Django health and restart only `web` to refresh upstream DNS.
- **Pause** after the last tester signs out. Verify the latest off-VM backup, then use Azure **Stop** and wait for **Stopped (deallocated)**. Ubuntu shutdown alone can leave compute allocated. Disk, IP and backup storage may still cost money. Scheduling, mail, monitoring inside the VM and renewals stop while it is off. [Azure billing states](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing)
- **Finish** after the agreed examiner access period. Confirm who retains data, remove unused DNS records and review all chargeable resources before deleting anything. Keep the separate backup group until the agreed retention date. For updates and rollback use the [release runbook](../RELEASE_RUNBOOK.md#rollback).
