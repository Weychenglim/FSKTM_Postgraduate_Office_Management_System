# Campus rehearsal

## First run on a presentation laptop

Use a Git checkout, Python 3.12, Node.js 22.23.5 with npm, and Docker Desktop running Linux containers. Allow time for downloads before presenting. Leave loopback ports 3004, 8004 and 55434 free. Run these commands in PowerShell from the repository root on a fresh checkout.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm.cmd ci --prefix frontend
.\.venv\Scripts\python.exe deploy\campus\campus.py
```

Wait for `Campus ready`. Each laptop generates its own 38 passwords and starts with the same fictional people and scenarios. Dates are relative to first launch. Changes on another laptop do not transfer. No production configuration, database dump or shared password file is required.

Run the initial check once before changing records.

```powershell
.\.venv\Scripts\python.exe deploy\campus\smoke.py
notepad.exe deploy\campus\.env.local-data\ACCOUNTS.md
```

Open [the portal](http://127.0.0.1:3004/login) and use [the private account sheet](.env.local-data/ACCOUNTS.md). Sign in by ID or email. Use separate browser profiles for simultaneous roles. Keep passwords, captured mail and generated letters private. All people and records are fictional. Never send messages to these addresses outside the sandbox.

## Try a workflow

Fresh setups include RP1 for the application and supervisor scenarios. The students marked Ready for registry review have no preset RP1. Existing databases retain their registrations. If an application is blocked, verify the student's current RP1 status before proceeding.

- Start a new AI application as Nur Alia binti Roslan.
- As Arvin Raj Menon, review Lim Kai Wen's pending application. Review Darshini Mohan's case as Suraya binti Kamarul, the AI coordinator.
- Farhan bin Iskandar has no application. Nadia Sofea binti Zaki already has an appointed supervisor, Chong Wei Ning, who can recommend a panel. The three programmes have the same mix of scenarios.
- Compare Nor Adilah binti Hamdan and Wong Pei Yee in the office. Only Nor Adilah has the marks correction grant. Configure marks, rubrics and panel decisions as needed.
- Check password resets and announcements in the [local inbox](.env.local-data/inbox). Open the newest log as text. Files can contain live reset links for this instance.

## Prepare the RP1 presentation

Run the [presentation data migration](migrate_presentation.py) from the repository root after Campus has started and seeded its accounts. This works on an existing Campus database where Nur Alia has yet to be registered for RP1.

```powershell
.\.venv\Scripts\python.exe deploy\campus\migrate_presentation.py --dry-run
.\.venv\Scripts\python.exe deploy\campus\migrate_presentation.py
```

The dry run is optional. The migration confirms Nur Alia binti Roslan for RP1 in the current semester, makes Research Proposal a required upload for supervisor applications, and prepares separate 100-mark Supervisor and Panel rubric families. Refresh the portal to see the changes. Find the rubrics under **Marks Entry → Rubric families** when configuring evaluation periods. Use the student's credentials from this laptop's private account sheet.

## Restart or stop on Windows

Use Docker Desktop with Linux containers, the repository virtual environment and installed frontend dependencies. Run from the repository root.

```powershell
.\.venv\Scripts\python.exe deploy\campus\campus.py
```

The first launch migrates a dedicated PostgreSQL 16 database and seeds an empty user table. Later launches preserve changes and run migrations. Allow Django and Vite time to start, then check [API health](http://127.0.0.1:3004/api/health/). See the private frontend and backend logs if either fails. Stop before launching again.

```powershell
.\deploy\campus\stop.ps1
```

Keep the fsktm-campus_data volume together with deploy/campus/.env.local-data. The latter contains the database password, Django key, initial login sheet, mail, uploads, logs and process IDs. Never commit or share that folder.

Run `.\.venv\Scripts\python.exe deploy\campus\smoke.py` against the initial state. This checks the records and passwords, signs in once per role and writes a local test message. Changes to passwords, queues or deadlines can invalidate these initial checks.

## Scope

This local development server shares the working tree with other instances. It uses its own database on 127.0.0.1 port 55434, Django on 8004 and Vite on 3004. A dedicated worker checks for missing tasks in open marks periods at startup and every minute. See `.env.local-data/marks.log`. Other scheduled jobs stay off. Semester dates are illustrative. The two submission windows close 21 and 35 days after provisioning. Use office controls to extend deadlines or roll forward.

The [faculty directory](https://fsktm.um.edu.my/departments-and-unit) lists four departments and a Multimedia Unit. The portal uses three [coursework programmes](https://fsktm.um.edu.my/pgprogramme). Teaching assignments and numeric ID patterns are illustrative. Students use the [SiswaMail domain](https://siswa.um.edu.my/faq.html).
