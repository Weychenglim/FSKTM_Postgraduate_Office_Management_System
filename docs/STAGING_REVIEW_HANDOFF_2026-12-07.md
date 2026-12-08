# Staging review handoff · 7 December 2026

**Decision: hold application sign-off.** The user paused implementation and asked to review the problems before authorizing further fixes. Deployment configuration is a separate open item. Resume from the existing working tree after the user chooses priorities.

## Which checkout was tested

Branch `codex/portal-consistency-and-toast` started the review at `0d87bc72` with 122 tracked files already modified and additional untracked work. At handoff, HEAD was `091e7e0f` on the same branch. Checks below sampled the working tree at different times. No single committed revision has passed these checks. This review made no commit, push or deployment. Inspect current status and diffs before integrating changes from this or another session.

## Problems found and edits already present

| Problem and consequence | Working-tree change | Remaining verification |
| --- | --- | --- |
| After a panel or supervisor submitted marks, replacing the evaluator could create another obligation for the same student, period and role on the next dashboard refresh or task generation. It could distort outstanding-work counts and permit a second submission. | Marks generation and handover check for a submitted role. Recipient preview shows “Role already marked”. The replacement-panel regression keeps the previous submission and exercises generation again. See `backend/marks/{services,targeting,test_period_targeting}.py`, `frontend/src/types/marks.ts` and `MarkEntryRecipientPreview.tsx`. | Focused backend suite passed. Exercise both roles through the mounted handover and reporting screens. Inspect any existing duplicate or outstanding tasks individually. |
| Starting a draft semester after its first day dropped expected RP2 releases from capacity calculations. A plan already published with a reduced limit could then block activation. | `backend/appointments/rp_rollover.py` retains the forecast through the draft semester's end. `test_rp_stage_handoffs.py` exercises activation one day late. | Focused backend suite passed. |
| After extension or closure of a linked intake window, the student's progress dossier could show the old deadline or status. | `backend/dashboard/dossiers.py` uses projected dates and the same linked-period status logic as the calendar. `test_progress_dossier.py` covers extension and closure. | Focused backend suite passed. |
| Graduation actions made eligibility decisions from a previously loaded waiting list. A stale return-to-active action could delete a confirmed Senate completion. Late completion recorded only IDs for semester rows it removed, leaving their contents unavailable for later review. | `backend/accounts/graduation.py` rechecks the student under a row lock and snapshots removed semester details in the audit. Graduation correction records the previous Senate decision ID when available. `registry_actions.py` locks the student before status actions. Regressions in `test_student_lifecycle.py` cover stale input and the new semester snapshot. | Focused backend suite passed. Prior deletions still require earlier evidence or backups. |
| A document upload or revision could commit its record, then lose its stored file if post-commit notification creation raised an exception. Cleanup treated the exception like a failed database transaction. | `backend/documents/services.py` writes the in-app notice in the same transaction. The regression in `test_api.py` checks rollback of the initial upload and preservation of the previous version on a failed revision. | Focused backend suite passed. The inspected UAT database contained no uploaded files for a restore exercise. |
| My Profile fetched only the first 100 files and treated that page length as the total. A student's older uploads could disappear from the profile count and pager. | `frontend/src/components/StudentMyRecords.tsx` requests the selected page, uses the API total, ignores stale responses, and clamps the page if the list shrinks. | TypeScript and build passed in the tested copy. A mounted regression with at least 101 uploads, including a page-size change and opening the last file, is still needed. |
| The marks export browser fixture expected five mobile cards after the default page size changed. The rubric fixture mistook the page-size control for a family picker. | Updated `frontend/tests/marksExport.fixture.tsx` and `rubricDrafts.fixture.tsx` to exercise the intended controls. | Both mounted suites passed on the serial rerun. |

## Read-only checks of existing records

The scans used read-only PostgreSQL transactions. They compared managed model tables and columns with the physical schema, inspected pending migrations, checked FileField references in storage, and ran application reconciliation. Neither database received a repair.

| Local dataset | Observations | Decision needed |
| --- | --- | --- |
| Development · 13 students | All nine referenced supervisor application uploads existed and matched their saved SHA-256. No managed tables or columns were missing. `faq.0006_clarify_imported_questions` is pending. Reconciliation reported four legacy records without a semester and one draft semester without a capacity plan, all warnings. | Confirm historical semester assignments from evidence or acknowledge the legacy state. Review the draft plan separately. |
| Five-module UAT · 21 students | No pending migrations or missing managed tables or columns. **Task 4** has a blocking marks-stage review. **Task 3** is inconsistent and reconciliation proposes retiring it. No referenced uploads in the four file-bearing models. | Determine whether the two blockers are deliberate UAT scenarios. If unintended, have Office preview and review the affected records through the audited workflow. |

Both scans found zero duplicate submitted tasks in the same student profile, period and evaluator role, zero invalid current document-version pointers, and zero graduated students missing a Senate completion. These populations offer limited coverage. In particular, zero UAT files cannot demonstrate private-media restore or access to archived versions.

## Verification results

| Check | Result |
| --- | --- |
| Django consistency, dependencies and migrations | System check and pip dependency check passed. No model changes were missing migrations. A fresh, isolated PostgreSQL bootstrap applied the migration chain and passed the pending-migration check. |
| Initial whole-backend run | 2,577 discovered. One shared authentication-cache test timed out waiting for a child process. Two opt-in FAQ model tests skipped. |
| Focused backend run after edits | **99 passed**, including Registry lifecycle, document upload, marks targeting, appointment rollover, dossier and shared-cache checks. Test media and PostgreSQL were isolated. |
| Later whole-backend run | **2,579 run, 146 failures, 54 errors, two skipped.** This run reused the disposable database left by the focused run with `--keepdb`. Several errors report missing seeded programme rules, document types and letter choices. Test-data loss during a previous flush is a plausible explanation. A fresh database run is required to establish which failures persist. |
| Clean frontend install, TypeScript, production build | Passed using Node 22.23.5 and the lockfile. The build reported the existing ExcelJS chunk-size warning. |
| Frontend source tests | **253/256 passed.** Investigate `ResearchAmendments.test.tsx`, `WorkflowAgeingIntegration.test.ts`, and `myRecords.test.ts`. The last expects the literal “No records found.” Compare each assertion with intended user behavior before changing it. |
| Mounted browser suites | **63/67 passed** on the initial run. The subsequent serial rerun passed marks export and rubric drafts. The marks overview and marks visual polish suites still failed at their Chrome commands. Treat them as unresolved until their assertions complete. |
| Dependency audit | npm reported **one high and six moderate package findings**. The high finding is on pinned React Router 8.3.0. npm identified 8.5.3 as a same-major fix. The moderate findings are in the ExcelJS/archive dependency chain. Investigate and verify any upgrade in a clean install. Dependencies were not changed during this review. |

Raw logs from this machine are in the following temporary locations. They may be cleaned by Windows.

- Initial backend: `%TEMP%/pg-staging-review-eb372014550e450e850ce0c30b956eda/suite.log`.
- Focused and later backend: `%TEMP%/pg-review-final-05f97c5d0add4449afe6bb8045aac0b5/{focused,suite}.log`. The test server was stopped.
- Frontend: `%TEMP%/portal-rc-review-2e7adeabc8d548dc892b9cd827f5f2ab/`, including `types.log`, `build.log`, `source.log`, `browser.log` and `audit.json`. Initial browser run: `%TEMP%/pgms-browser-556e5f24-168c-4a55-8304-774c1498d0ea.log`.

## Resume order

1. Confirm the user's chosen scope. Identify one candidate revision and preserve other sessions' work. Three appointment migrations (0024–0026), FAQ migration 0006 and `frontend/.node-version` were untracked at handoff. A Git-based release will omit them unless included.
2. Rerun the full backend suite directly on a newly initialized disposable PostgreSQL cluster with private test media. Do not reuse a database from a different test selection. Validate any remaining failures individually. Preserve the seeded reference tables and the exact revision in the evidence.
3. Address the npm audit findings and three frontend source failures, and finish both outstanding browser suites. Exercise the 101-file profile case and the linked appointment-to-marks handover on the chosen candidate.
4. Have the UAT owner classify tasks 3 and 4. Verify an isolated restore of matching database and private-media backups with representative historical attachments. Revisit the older staging recommendation only after these application and data checks.
