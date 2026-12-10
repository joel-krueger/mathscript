# Deploying MathScript (self-hosted)

How staging and production run on our own Proxmox hardware (T12.6), and how they are watched (T12.8). This guide is
the "where and how". docs/operations.md covers what runs inside one app machine: the compose services, backups and
restores.

## The shape

```
                 internet
                    │  https
          ┌─────────▼──────────┐
          │ existing reverse   │  TLS for mathscript.example and staging.mathscript.example
          │ proxy              │  (examples: deploy/proxy/)
          └──┬──────────────┬──┘
     :3000   │              │   :3000
  ┌──────────▼───┐   ┌──────▼───────┐        ┌────────────────────────────────────┐
  │ ms-prod      │   │ ms-staging   │ logs → │ ms-monitor                         │
  │ docker-      │   │ (same stack) │ ─────► │ Prometheus · Alertmanager · Loki   │
  │ compose.prod │   │ follows      │ ◄───── │ Grafana · blackbox · GlitchTip     │
  │ + agents     │   │ :main        │ scrape │                                    │
  └──────────────┘   └──────────────┘        └────────────────────────────────────┘
          ▲  pull images                                    │ alert email / chat
          └──── ghcr.io/joel-krueger/mathscript-{api,migrate}
                built by .github/workflows/images.yml
```

- **Three Debian 12 VMs.** Staging and production are identical apart from settings. Each runs
  `docker-compose.prod.yml` (db, migrate, api, jobs, backup) plus three agents (`deploy/host/agents.compose.yml`):
  node-exporter (machine metrics), postgres-exporter, and Grafana Alloy, which ships container logs to Loki.
- **One monitoring VM** runs `deploy/monitoring/compose.yml`.
- **Images.** The servers never build anything. CI builds the images and pushes them to GHCR:
  - every commit on `main` that passes CI → `:main` and `:sha-<short>`;
  - a tag `vX.Y.Z` → `:vX.Y.Z`, `:X.Y` and `:sha-<short>`.
- **Staging** checks every 5 minutes for a new `:main` and deploys it (a systemd timer, `mathscript-auto-update`).
  **Production** runs whichever version you deploy, by tag.
- **Ansible** (`deploy/ansible`) sets up all three VMs from scratch and re-runs safely.

Why these choices: Compose is the same stack we test locally; Kubernetes would add a cluster to run and patch with no
benefit at this size. Why VMs rather than LXC: Docker inside an unprivileged container needs nesting and keyctl, and
its storage and firewall behave less predictably there (`deploy/proxmox/create-vm.sh`).

## 1. Create the VMs

On the Proxmox host, as root, with your SSH public key:

```bash
SSH_KEY=~/.ssh/id_ed25519.pub ./create-vm.sh 210 ms-monitor 10.0.20.10/24 10.0.20.1 2 4096 60
```

```bash
SSH_KEY=~/.ssh/id_ed25519.pub ./create-vm.sh 211 ms-staging 10.0.20.11/24 10.0.20.1 2 4096 40
```

```bash
SSH_KEY=~/.ssh/id_ed25519.pub ./create-vm.sh 212 ms-prod 10.0.20.12/24 10.0.20.1 4 8192 80
```

The script creates each VM from Debian's cloud image with a `deploy` user, your key and a static address. Use your own
VM ids, addresses and storage. The addresses above are placeholders. Give each VM a free address on the bridge's
network, **with the bridge's prefix length** (`ip -br addr show vmbr0`). If the host is `10.100.0.3/16`, use
`10.100.20.10/16` with gateway `10.100.0.1`, not `/24`: with `/24` the gateway is outside the VM's network, and the VM
is unreachable ("no route to host"). The script refuses that case. Put the VMs where your reverse proxy can reach them
on port 3000.

If a VM boots with hostname `localhost`, no address and `ssh.service` failing, cloud-init never found its settings.
VMs made by an earlier version of the script had the cloud-init drive on `ide2`, which Debian's cloud kernel can't see
on a q35 machine. To fix one, move the drive, set the address with the bridge's prefix, and start the VM again:

```bash
qm set 210 --delete ide2 && qm set 210 --scsi1 local-lvm:cloudinit --ipconfig0 ip=10.100.20.10/16,gw=10.100.0.1 && qm stop 210 && qm start 210
```

Cloud-init prints the address it set on the serial console during boot (`qm terminal 210`, leave with Ctrl+O).

## 2. Set up Ansible (on your workstation)

```bash
python3 -m venv ~/.venvs/ansible && ~/.venvs/ansible/bin/pip install ansible-core
```

```bash
cd deploy/ansible && ansible-galaxy collection install -r requirements.yml
```

```bash
cp -r inventory/example inventory/production-site
```

`inventory/production-site` is gitignored. Edit it:

| File                              | What to set                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hosts.yml`                       | The VMs' addresses.                                                                                                  |
| `group_vars/all/vars.yml`         | Your admin network (SSH is allowed only from there), the reverse proxy's address, email addresses.                   |
| `group_vars/all/vault.yml`        | A GHCR token, the alert SMTP account, and optionally an SSH key for offsite backups.                                 |
| `group_vars/{staging,production}` | `app_origin`, and in the vault: database password, session secret, SMTP URL, GlitchTip DSN.                          |
| `group_vars/monitoring`           | The monitoring UIs' URLs, retention, an optional Discord/Slack webhook; in the vault: Grafana and GlitchTip secrets. |
| `group_vars/app/vars.yml`         | Backup hour and days kept, the offsite rsync target, the restore-drill schedule.                                     |

Generate secrets with `openssl rand -hex 32`. Single quotes are not allowed in any value (the role checks).

Then encrypt every `vault.yml`:

```bash
ansible-vault encrypt inventory/production-site/group_vars/*/vault.yml
```

**GHCR token.** The images are private, like the repository. Create a classic personal access token with only the
`read:packages` scope (GitHub → Settings → Developer settings → Personal access tokens). Put it in `vault_ghcr_token`,
and set `ghcr_username` to the account that owns it.

## 3. First run

```bash
ansible-playbook site.yml --ask-vault-pass
```

`site.yml` does the following, in order:

1. Every VM:
   - updates packages and turns on automatic security updates;
   - hardens SSH (keys only, no root login);
   - firewall (ufw): denies everything incoming except what follows;
   - installs Docker, with log rotation. The firewall rules for Docker's published ports go in the DOCKER-USER chain,
     because Docker bypasses ufw.
2. The monitoring VM: the stack in `/opt/monitoring`, with targets and alert routes generated from the inventory.
3. The app VMs: `/opt/mathscript` with `.env.prod` (mode 0600), a GHCR login, the first deploy, the agents and the
   timers. The app port is open only to the reverse proxy and the monitoring VM.

Staging deploys `:main`, which exists once the **Images** workflow has run after a merge to `main`. Production deploys
a release tag, and there is none until you make the first one, so leave production's `deploy_tag` empty for the first
run: `site.yml` sets production up and says that nothing was deployed. Then make the first release (section 6) and
deploy it with `deploy.yml`. If a deploy can't pull its tag, `deploy.sh` says so and changes nothing.

Create the first admin on each environment (prints a one-time password):

```bash
ansible-playbook create-admin.yml -l production -e email=ops@example.com -e "name='Ops Person'" --ask-vault-pass
```

## 4. The reverse proxy

Point the public names at the app VMs' port 3000. Examples for nginx, Caddy and Traefik are in `deploy/proxy/`. What
matters:

- TLS terminates at the proxy. Session cookies are `Secure`, so the site works only over HTTPS.
- The proxy sends `X-Forwarded-For`. `TRUST_PROXY` is set to `reverse_proxy_addresses`, so rate limits see the real
  client IP.
- Optionally publish Grafana (:3000) and GlitchTip (:8000) on the monitoring VM, behind the proxy's own auth or the VPN.
  The firewall allows those ports only from the admin network and the proxy.

## 5. GlitchTip (error tracking)

Once, after the first run:

1. Create the first user: `ssh ms-monitor`, then:

   ```bash
   cd /opt/monitoring && sudo docker compose exec glitchtip ./manage.py createsuperuser
   ```

2. Sign in at `glitchtip_url`. Create an organization, then two projects: `mathscript-staging` and
   `mathscript-production`.
3. Copy each project's DSN (Settings → Client Keys) into `vault_sentry_dsn` in that environment's vault, and run
   `ansible-playbook site.yml -l app`. The API restarts with the DSN.
4. In each project, add an alert (Alerts → new): email the team when a new issue appears. GlitchTip sends its email
   through the alert SMTP account.

Self-registration is off; add colleagues from the organization's Members page.

What is sent: the error's type, message (emails replaced) and stack, the route pattern (`/api/classes/:classId`, never
a concrete URL), the method and the request id. For browser errors: the page path with ids removed, the web build and
the browser name. No bodies, query strings, cookies or user details (docs/privacy.md). Browser errors go to
`POST /api/client-errors` on the app's own origin, and the API forwards them, so the CSP stays `'self'` and GlitchTip
needn't be public.

## 6. Releases

Staging deploys itself. To release to production:

1. Check staging: the change is there, `/health` shows the right `sha-…`, and there are no new GlitchTip issues.
2. Tag the commit staging runs, then push the tag:

   ```bash
   git tag -a v1.2.0 -m "v1.2.0" && git push origin v1.2.0
   ```

3. Wait for the **Images** workflow to finish for that tag, then deploy:

   ```bash
   ansible-playbook deploy.yml -l production -e tag=v1.2.0 --ask-vault-pass
   ```

4. Set `deploy_tag: v1.2.0` in `group_vars/production/vars.yml`, so the inventory says what runs.

`deploy.sh` pulls the images, starts `migrate` (migrations and the catalog sync), then the new API. It waits until the
health check passes, and fails loudly with recent logs if it doesn't. Every deploy is appended to
`/opt/mathscript/deploy.log`, and `/health` reports the running version.

**Rollback:** deploy the previous tag the same way. Migrations only add or change and run while the old version still
serves (docs/operations.md), so the previous image runs against the newer schema. For a bad migration, restore the
pre-deploy backup instead (docs/operations.md, "Restoring"), after taking one:

```bash
sudo docker compose -f docker-compose.prod.yml --env-file .env.prod exec backup /scripts/backup.sh
```

## 7. Monitoring

| Where                          | What                                                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grafana, "MathScript overview" | Requests, 5xx rate, p95 latency, CPU, memory, disk, Postgres, newest backup; switch staging/production at the top. Grafana → Explore → Loki for the logs. |
| GlitchTip                      | Errors with stacks, grouped, one project per environment.                                                                                                 |
| Alertmanager                   | Current alerts and silences.                                                                                                                              |

**Alerts** go to email (`alert_email_to`) and optionally a chat webhook. Critical alerts repeat every hour while they last;
others every 4 hours. While AppDown fires, the alerts that follow from it (error rate, slowness, public URL) are held
back. Each environment's alerts carry `env=staging` or `env=production`.

| Alert                                                                       | When                                                                                                     |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| AppDown (critical)                                                          | `/health` fails for 2 minutes                                                                            |
| PublicUrlDown, TlsCertificateExpiring                                       | the public URL fails through the proxy; the certificate has under 14 days left                           |
| ApiErrorRate (critical)                                                     | over 1% of requests are 5xx in 10 minutes (from the logs)                                                |
| ApiSlow                                                                     | p95 response time over 500 ms for 10 minutes                                                             |
| DiskFilling, DiskAlmostFull, HighMemory, HighCpu                            | the machine is running out                                                                               |
| PostgresDown, PostgresConnectionsHigh, ExporterDown                         | the database or an agent is gone                                                                         |
| BackupMissing, BackupSuspiciouslySmall, OffsiteCopyStale, RestoreDrillStale | no backup for 30 hours; a dump under 10 KB; no offsite copy for 30 hours; no successful drill for 8 days |

**The T12.8 check**, after setup and whenever monitoring changes: as an admin, call the deliberate-error route five or
more times on staging, from the browser's console while signed in:

```js
for (let i = 0; i < 5; i++) await fetch('/api/admin/debug/error', { method: 'POST' });
```

Within a few minutes, expect a GlitchTip issue "Deliberate test error (T12.8 monitoring check)", and an ApiErrorRate
email for staging (if staging had little other traffic in those 10 minutes). The alert resolves itself 10 minutes
later.

## 8. Backups on the VMs

- Nightly dumps go to `/srv/mathscript/backups` (owner-only files), kept `backup_keep_days` days (docs/operations.md).
- **Offsite copy:** set `offsite_target` (an rsync-over-SSH path, e.g. `backup@nas.lan:/volume1/mathscript/prod`) and
  `vault_offsite_ssh_key`. A timer mirrors the directory after each night's backup. It mirrors deletions too, so the
  copy keeps the same 14 days. Make the NAS snapshot that share for anything longer.
- **Restore drill:** every week (`restore_drill_schedule`), `bin/restore-drill.sh` restores the newest dump into a
  scratch database, checks that skills and migrations are there, compares counts with the live database, and drops the
  scratch database. Results go to `/opt/mathscript/restore-drill.log` and to Prometheus (RestoreDrillStale alerts if
  it stops passing). Run one by hand: `sudo systemctl start mathscript-restore-drill`.

## Day to day

| Task                         | How                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| What's running?              | `curl https://mathscript.example/health`, or `/opt/mathscript/.deployed-tag`                                                      |
| Change a setting or secret   | Edit the inventory or vault, then `ansible-playbook site.yml -l production`. It redeploys the running tag if `.env.prod` changed. |
| Pause staging's auto-deploys | `sudo systemctl stop mathscript-auto-update.timer` (`site.yml` starts it again)                                                   |
| Logs on the VM               | `cd /opt/mathscript && sudo docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f api`                           |
| OS updates                   | Security updates install themselves. Reboot when `/var/run/reboot-required` exists: production in a quiet hour, staging any time. |

## Rehearsal record

| Date       | Where                                                     | Result                                                                                                                                                                                                                                                                                                 |
| ---------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-03 | One dev container: app stack, agents and monitoring stack | Deploy OK. All Prometheus targets were up. Logs reached Loki with env labels. The deliberate error and a browser error reached GlitchTip, scrubbed. ApiErrorRate fired, and its email arrived. The restore drill passed. Not covered: Ansible against real VMs, GHCR pulls, the reverse proxy and TLS. |
