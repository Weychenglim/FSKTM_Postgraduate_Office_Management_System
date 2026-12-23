# Production readiness review and engineering handoff

**30 November 2026 · FSKTM Postgraduate Management System**

**Decision: advance the local candidate to staging and hold production deployment.** Local testing covered the application, production build, database migrations, dependency audits and a synthetic HTTPS configuration. Production approval still needs evidence from the intended host and acceptance of the faculty workflows.

## What to pick up

The review used fetched `origin/main` at `bdeb1b5d` (PR #39). Its committed files matched `codex/portal-consistency-and-toast` at `0d87bc72`. The tested candidate is the working tree on that branch. A fresh checkout of either commit will omit the local fixes.

1. In the original workspace, inspect `git status --short --branch` and `git diff`. Include the two untracked release files when preparing the candidate: `frontend/.node-version` and `backend/faq/migrations/0006_clarify_imported_questions.py`. The untracked Word reports and Office lock file under `outputs/fyp-testing-01a18227/` are separate workspace work.
2. Preserve the 29 November toolchain and regression fixes alongside the 30 November production fixes. Record the exact candidate commit used for staging so the test evidence can be traced to a deployable version.
3. Run the linked five-module staging journey below, then close the host and faculty acceptance checks. The [release runbook](../deploy/RELEASE_RUNBOOK.md) contains the build, deployment, restore and rollback procedures.

## Findings and fixes in the candidate

| Finding | Change and evidence |
| --- | --- |
| An API outage could make a production Registry screen show invented student records. Announcements, notifications and letter templates used the same development fallback. | The shared API client disables fallback data in production builds. The regression deliberately enables the mock flag during a production build and checks the compiled bundle for a known Registry fixture. |
| Without SMTP credentials, Django could print activation and reset emails, including their links, to the console. A missing or malformed frontend URL could direct users to localhost or another unusable destination. | Production startup requires the configured SMTP credentials and a valid HTTPS portal URL. Configuration tests cover missing credentials, insecure and malformed URLs, and embedded credentials. Actual mailbox delivery remains a staging check. |
| Nginx access logs could retain an account token in a request query or a subsequent request’s referrer. | The supplied access-log format omits both. A disposable Nginx container passed its configuration check, served the reset page over HTTPS and logged neither copy of a synthetic token. Verify upstream and monitoring logs on the target host too. |
| Production could enable demo-account seeding. The database connection also supplied a hardcoded password when none was configured. | Django rejects production demo seeding. The connection now uses the configured PostgreSQL credential or libpq authentication. |
| Published main’s Vite 6.4.3 lockfile triggered a high-severity npm finding. | The existing local update resolves Vite 6.4.6. The candidate passed a clean install and npm audit. Node.js 22.23.5 is pinned for release verification. |
| The original Python environment had 74 advisory entries across four packages. | Raised the requirement floors and verified Django REST Framework 3.18.3, Pillow 13.0.0, PyJWT 2.15.1 and pypdf 6.21.4 together. The isolated resolved environment passed both dependency consistency and vulnerability checks. Install the revised requirements in the staging environment. |
| The FAQ sometimes returned the timetable for a registration question. The heading “How much are the fees?” also obscured that its answer was about tuition. | Clarified the subjects of two imported questions using the Office source. First-result accuracy rose from 87.3% to 90.2% against the existing 88% floor. Top-three accuracy reached 95.1%. The same benchmark covered 102 in-scope and 20 off-topic questions. The final fix changes wording and leaves the ranking algorithm and acceptance thresholds intact. |
| Existing installations needed the FAQ correction without losing Office edits. | Migration `faq.0006` matches the source reference and previous wording, preserves answers and custom Office wording, and records each change once. A PostgreSQL upgrade from `faq.0005` verified preservation, audit history and replay. |
| Two mounted browser fixtures described older UI behavior. | The notification fixture now checks that **Mark all as read** confirms one bulk request. The project-stage fixture verifies the actual saved registration answer and course after reopening. Both passed on rerun. |
| The release walkthrough described a retired transfer-creation path and the wrong final reviewer for student research amendments. | The runbook now verifies the primary Supervisor’s final decision and the Office Registry programme-correction workflow. Its verification scope also includes the other portal modules. |

## Priorities for the five academic modules

The review did not establish a new unresolved business-logic defect specific to these five modules. The immediate engineering work is to carry the verified local fixes into the candidate. The next acceptance work is to check persisted outcomes across roles and module boundaries.

| Module | Local work to preserve | Next staging check |
| --- | --- | --- |
| Dashboard & Academic Timeline | Dashboard action destinations and Student Progress dossier return-navigation checks. | Open an action, inspect its record and return to the same student and tab. Repeat the calendar-draft browser suite under CI load. Its first concurrent run timed out and the serial retry passed. |
| Supervisor Appointments | Regression checks for the request summary, supervision detail layout and research-intent wizard edit links. | Edit each review section, confirm prior answers survive, then complete lecturer review and coordinator approval of the appointment. Separately verify that a student research amendment ends with the primary Supervisor’s decision. |
| Panel Appointments and shared capacity | Capacity fixture covers Draft and Active semesters and checks that private availability reasons stay out of the roster response. | Check that a Draft restriction is Scheduled. Follow a nomination through acceptance and approval and inspect the assignment and capacity. Repeat with rejection or cancellation and verify release of the reservation. |
| Marks & Project Evaluation | The review identified no new Marks-specific code repair. | Generate an eligible task, save a lecturer draft, submit it, then use the authorised Office correction or reopening flow. Verify the lecturer’s lock, recorded reason and audit history. |
| Workflow & Approval Tracking | Report-filter coverage for both date pickers and role-specific selects, plus dossier return navigation. | Verify filters and return context, report visibility and reconciliation against the same records used above. The broader Workflow Reports UX redesign remains deferred. |

**Highest-value acceptance run.** Use one synthetic student throughout. Establish the semester and capacity, approve the Supervisor and Panel appointments, generate and submit the Marks task, then compare the resulting records with Dashboard tasks, workflow history, reports and reconciliation. Record actor, expected outcome, observed persisted state and evidence for each step. The [five-module checklist](FIVE_MODULE_ACCEPTANCE_CHECKLIST.md) has 358 requirement rows marked **Awaiting acceptance**. Each is an evidence gap to reconcile before classifying it as a defect.

## Verification record

| Check | Outcome and scope |
| --- | --- |
| Django on disposable PostgreSQL | 2,574 discovered in the full run with patched packages. 2,572 passed, two opt-in FAQ tests skipped, zero failures. After the FAQ wording and migration changes, all 186 FAQ tests passed on PostgreSQL 16 with the real model enabled. These runs overlap. |
| Frontend | All 255 test scripts passed. Of 67 mounted browser suites, 64 passed initially. Two updated fixtures and one calendar-draft timeout passed on serial rerun. |
| Build and configuration | TypeScript, production build and both production artifact checks passed on Node.js 22.23.5. Django system, deployment and migration-drift checks passed using synthetic configuration. Four UAT preparation tests passed. |
| Role access | Synthetic Office, Coordinator, Lecturer and Student users each signed in, received a Secure HttpOnly refresh cookie and read their profile, dashboard summary and tasks through the API under production settings. This was an API smoke check. |
| Documents and artifacts | The source PDFs cover 65 functional requirements and 33 use cases. The integrity check found zero failures across 604 images, documents and spreadsheets in the reviewed repository and output directories. Readability and historical screenshots provide supporting evidence; current acceptance depends on exercising the workflows. |

## Production release gates still open

| Gate | Evidence needed to close it |
| --- | --- |
| Hosting and security configuration | On the intended host, verify the approved WSGI service, domain, TLS and redirects, proxy routing, secure cookies, shared cache across workers, and token redaction throughout the logging chain. |
| Email | Receive an activation email and a reset email in a staging mailbox and complete both flows on the intended HTTPS portal. |
| Recovery | Restore a matching PostgreSQL and private-media backup to a separate staging target. Compare records and open representative attached files through the application. |
| Performance | Measure latency, errors and resource use under representative concurrent activity. The functional suites do not establish capacity. |
| Faculty and module-owner acceptance | Complete the linked academic journey and reconcile checklist evidence. For a whole-portal release, also cover Registry imports and activation, Letters and numbering, private documents, announcement audiences and notifications, FAQ search and maintenance mode. |

Two non-blocking warnings remain. The ExcelJS chunk is approximately 940 kB minified and 271 kB gzipped. Measure the export experience before changing the build. The tested Nginx version warns about the HTTP/2 listen syntax. Select the syntax supported by the deployment version and repeat `nginx -t`.

For subsequent verification, keep PostgreSQL and media storage isolated from development data. The previous day’s status records a development database recovery from an older backup. The release tests described here used disposable infrastructure. The maintained sources are [Project Requirements](../PROJECT_REQUIREMENTS.md), [Architecture and Coding Design](../ARCHITECTURE_AND_CODING_DESIGN.md) and [Project Status](../PROJECT_STATUS.md).
