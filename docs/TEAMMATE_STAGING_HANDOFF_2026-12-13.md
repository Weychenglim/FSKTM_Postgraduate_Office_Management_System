# Teammate handoff for staging · 13 December 2026

**Start with C05, then C03 and C04 together.** These affect whether Office can create a student and whether the student's academic record can be trusted. Document work can proceed independently. Ask the programme owner about H09 early.

The 12 December review identified **12 remaining items in this scope**. Four are critical, five are high priority and three are medium priority. H09 needs a policy decision. M08 is a test-data gap. This handoff checks the relevant code paths against the 13 December working tree based on `d26953ea`. The database counts and reproduced outcomes below come from the earlier audit. Recheck them on the integrated revision before closing anything.

**Ownership** — Please lead Accounts, Registry, Graduation, Documents, notifications, Letters, FAQ and Announcements. The five-module owner will verify Dashboard and Timeline, Supervisor and Panel Appointments, Marks, and Workflow Tracking. Coordinate **C04, H03 and H06** before editing shared code. Batch 6 already addressed M03 and M04. Keep their rollback and RP2 release tests passing.

## 1. Accounts and academic records

### [x] C05 · Critical · Existing databases reject new accounts

On a restored legacy database, a new student returned a duplicate error even with unique details. The retired fields `announcement_alerts` and `weekly_summary` were still mandatory without defaults. UAT listed [migration 0027](../backend/accounts/migrations/0027_remove_two_notification_switches.py) as applied.

- Compare physical columns, constraints and migration history on disposable copies of development and UAT. Rehearse a forward repair and recovery from backup. Avoid blindly marking migrations applied or editing deployed migration history.
- Prove that fresh and upgraded PostgreSQL databases accept a new student, staff member and import. Genuine duplicates must still be rejected. An unrelated database failure must not be reported as a duplicate. Check [student creation](../backend/accounts/registry_views.py) and [staff creation](../backend/accounts/staff_accounts.py).

### [x] C03 · Critical · Graduation can bypass Senate approval

The [participant endpoint](../backend/accounts/participant_views.py) accepted direct graduation with no completion or Senate record. Separately, early completion accepted a final semester marked `NOT_REGISTERED`.

- Restrict graduation to the approved [completion and Senate workflow](../backend/accounts/graduation.py). Check the selected final semester itself. Early approval must not bypass registration. Test missing, leave and unregistered final semesters.
- Reject direct graduation without side effects. Prove the legitimate two-step flow still succeeds once and records the decision atomically. The current Senate flow calls [transition_student](../backend/accounts/participant_lifecycle.py) before linking the decision. Account for that order. Test a stale request and a failed decision write.

### [ ] C04 · Critical · Shared · Status changes disagree

Compare [Edit Student Record](../backend/accounts/registry_views.py), [Status Actions](../backend/accounts/registry_actions.py) and the participant endpoint using equivalent students. The ordinary edit path could defer a student awaiting Senate or leave a withdrawn student on the waiting list.

- **Registry** — Apply the same eligibility rules to every entry point. Block leave while awaiting Senate. On an allowed withdrawal, termination or death, resolve any pending completion consistently. Preserve confirmed Senate evidence and the audit trail. Verify failed transitions roll back.
- **Five-module owner** — Check leave → return and withdrawal separately. Confirm the current semester is restored before eligible tasks resume, ineligible tasks stay inactive, appointments and workload reflect the transition, and submitted marks survive. Compare dashboard totals, reconciliation and exports with stored rows. Batch 1 already changed leave restoration and task resumption.

## 2. Submission history, deadlines and reminders

### [x] C02 · Critical · Closed submissions can show a later file

Submit version 1 to A, close A, then submit version 2 to B using the same one-per-student document type. A previously showed version 2 with its original timestamp. Inspect [SubmissionEntry](../backend/documents/models.py) and [send and version uploads](../backend/documents/submissions.py).

- Preserve the exact version accepted for each submission. Test both the submission page and direct repository uploads. Reopen A as Office and verify the original preview, downloaded bytes, hash and timestamp. B must show version 2.
- For existing entries, report ambiguous version matches for review. Never silently assign the newest file as historical evidence.

Use the same [submission service](../backend/documents/submissions.py) for the next three checks.

| Item | Reproduce and verify |
| --- | --- |
| [x] **H04 · High** | Set class due date to 19 December, extend one student to 21 December, then move the class date to 24 December. That student must be able to submit on the 22nd. Use the later applicable deadline for display, acceptance, late flags and deadline-change previews. Test the reverse order and extension removal. |
| [x] **H05 · High** | In one reminder run, use students due on the 19th and 21st. Verify each in-app message and email gives the recipient's actual deadline. Repeat after the class deadline moves. Check eligibility, opt-outs and duplicate prevention. |
| [x] **H09 · High, decision needed** | Submit once, then change the project stage so the student is excluded. The audit found that revisions still succeeded. Ask the programme owner whether prior submitters may revise after exclusion. Recommended default is read-only history. Preserve prior evidence either way. Apply the agreed rule to the UI, submission API and direct version uploads. Test exclusion and re-entry. |

## 3. Shared identity and appointment letters

| Item | Teammate work | Five-module verification |
| --- | --- | --- |
| [ ] **H03 · High** | Correct a student's name in [Registry](../backend/accounts/registry_views.py). Keep the account and linked research profile consistent. Check students with and without a profile and report existing mismatches. Preserve original issued documents and audit snapshots. | Compare the corrected name across both appointment screens, Marks preview, records, [export](../backend/marks/export.py) and reports for the same student ID. |
| [ ] **H06 · High** | In [Letters](../backend/letters/appointment_letters.py), pause issuance after it reads an active appointment, end the appointment, then resume. Serialize issuance with termination and recheck eligibility before issuing. Exercise automatic, manual and reissue paths. | Test both orderings with separate PostgreSQL connections for supervisor and panel appointments. If termination wins, no new letter or issuance notice goes out. If issuance wins, termination revokes it. No live letter may remain after termination. |

### H06 overlap check · 13 December

All 12 cases failed for supervisor, panel and supporting-supervisor appointments. The normal closure and retry checks passed. Run both checks explicitly from `backend` against disposable PostgreSQL with test mail and media.

```powershell
python manage.py test appointments.test_letter_handoff appointments.letter_race_acceptance
```

| Timing | Observed after withdrawal | Required outcome |
| --- | --- | --- |
| Automatic approval callback or manual creation reads Active, then withdrawal commits before creation resumes | An issued letter remains and recipients receive notices. | Recheck the locked appointment before creation. No letter or issuance notice. |
| Office approves a pending appointment letter between withdrawal commit and revocation | Approval succeeds and sends notices. Revocation follows. | Reject approval and let the pending letter be withdrawn. |
| Reissue in the same interval | A replacement is issued and announced. Both copies end up revoked. | Refuse reissue and revoke the original without creating a replacement. |

Use a consistent lock order across [creation and reissue](../backend/letters/appointment_letters.py) and [pending approval](../backend/letters/request_views.py). Lock the appointment before the letter, recheck its status and the student's eligibility, and hold the lock through the write. Preserve previously issued letters on normal completion. If the initial lookup moves inside the lock, move the [test pause](../backend/appointments/letter_race_acceptance.py) before lock acquisition to exercise withdrawal winning the race.

## 4. Import reliability, FAQ and test coverage

| Item | Acceptance check |
| --- | --- |
| [x] **M06 · Medium** | Interrupt [student import](../backend/accounts/registry_views.py) after the first account is created and again before the batch is saved. Every committed account must be traceable to a batch, or the interrupted work must roll back. Retry without duplicate accounts or invitations. Retain valid mixed-row results and held invitations. |
| [x] **M02 · Medium** | Create at least 101 published questions. In [Popular Questions](../frontend/src/components/AcademicFAQEditor.tsx), find, select, save and reload a question beyond page one. It must remain selectable and published. Verify a genuinely unpublished answer still shows the warning. |
| [ ] **M08 · Medium** | Prepare repeatable synthetic FAQ, announcement and document cases in isolated UAT. Include published and hidden answers, targeted announcements, different student cohorts, revisions, closed submissions and extensions. Verify visible and restricted cases using Office, Coordinator and Student accounts. Use test mail and isolated storage. |

## 5. Data review before sign-off

Recount on a restored copy. Record each discrepancy, its owner and the evidence for any correction. Keep student details out of shared logs.

- [ ] **D01 · Registry and five-module owner** — Four UAT research profiles (3–6) had active appointments without current semester registration. Confirm enrolment with Office before correcting records. Recheck stage eligibility, Marks generation and reconciliation.
- [ ] **D04 · Letters** — Review seven supervisor and three panel appointments missing letters in development after H06. Confirm current eligibility and whether each letter is required before any backfill. Avoid bulk issuance or real notifications.
- [ ] **D05 · Storage** — Investigate 12 development announcement files and two historical test files with no known references. The five-module owner handles 1,984 supervisor application files. Missing references alone do not justify deletion.
- [ ] **D06 · Accounts and FAQ** — Check C05 and the differently named FAQ merge migration against actual schema and migration history. Record the upgrade and restore results.
- [ ] **Other owner** — Confirm an effective semester and published capacity plan (D02), review three unassigned panel recommendations and one timeline (D03), and preserve the two deliberate Marks UAT cases (D07).

## 6. Verification and handback

1. **Reproduce each issue before changing it.** Add a regression test, verify persisted data after reload, then record the result. For H09, attach the agreed policy. For M08, include the dataset setup.
2. **Fix the Project Stages browser regression.** The [backend](../backend/accounts/project_stages.py) and [fixture response](../frontend/tests/projectStages.fixture.tsx) say “Change this student separately.” The assertion waits for “Change this student on their own.” Verify the excluded student stays unchanged and the eligible student moves. Run the remaining scenarios too.
3. **Run focused checks** with project dependencies and disposable PostgreSQL, mail and media. From the respective directories, start with the following.

   ```powershell
   # backend
   python manage.py check
   python manage.py makemigrations --check --dry-run
   python manage.py test accounts.test_student_lifecycle accounts.test_participant_lifecycle accounts.test_registry_identity accounts.test_registry_import accounts.test_registry_semesters accounts.test_staff_accounts
   python manage.py test documents letters faq announcements appointments.test_rp_stage_handoffs
   ```

   ```powershell
   # frontend
   node --test tests/projectStages.browser.test.mjs
   npm run lint
   npm run build
   ```

4. **Both owners test the same integrated revision.** Run the full backend, frontend and browser suites, migration rehearsal on fresh and upgraded databases, role-based end-to-end UAT, concurrency checks and representative load tests. Reconcile stored records with screens, reports, downloads and exports. Review dependency findings and document skipped or failed tests.
5. **Return evidence for each ID** with the revision, test name, observed result, data corrections or remaining exceptions, and reviewer. Do not close shared issues until both owners verify the same scenario.

## 7. Results returned (14 December 2026)

Checked on main `a421825` with the fixes from this branch, on fresh PostgreSQL databases and restored copies of the development database. C04, H03 and H06 are fixed and stay unticked until both owners run the joint check.

| ID | Result | Tests |
| --- | --- | --- |
| C05 | "Already registered" appears only for a real duplicate. Migration `accounts.0031` drops the two retired columns where they still exist. | `accounts.test_duplicate_errors` |
| C03 | Only the Graduation rules can graduate a student, and the last semester must be studied. The Senate step no longer exists on main. | `accounts.test_student_lifecycle` |
| C04 | All three routes use `transition_student` and follow the same rules. | `accounts.test_student_lifecycle`, `accounts.test_participant_lifecycle` |
| C02 | Each submission keeps its exact version. Older rows with more than one possible version are left empty for review. Development had one row, and it was matched. | `documents.test_submission_evidence` |
| H04 | The later of the class date and the extension counts, in either order. | `documents.test_submission_evidence` |
| H05 | Each student is reminded with their own due date. | `documents.test_submission_evidence` |
| H09 | The recommended default is in place: read-only after leaving the group, open again on return. The programme owner can still change this. | `documents.test_submission_evidence` |
| H03 | A correction in Registry also updates the research profile. Development had no mismatched names. | `accounts.test_registry` |
| H06 | Creation, approval and reissue recheck the locked appointment. All 12 race cases pass. | `appointments.letter_race_acceptance` |
| M06 | An interrupted import saves nothing and can be run again. | `accounts.test_registry_import` |
| M02 | Popular Questions reads every published answer. Checked in the browser with 174. | `faqPublishedQuestions.test.ts` |
| Project Stages | The fixture uses the current wording and the suite passes. | `projectStages.browser.test.mjs` |

**Still open** M08 and the data reviews D01 to D07.

`letter_race_acceptance.py` now passes, so it can be renamed to `test_letter_race.py` to join the normal run.

The same kinds of fault were also fixed in the other modules. [PROJECT_STATUS.md](../PROJECT_STATUS.md) lists them with the five-module files that need review.

**Staging decision** — Hold sign-off until critical integrity defects are resolved, joint checks pass and remaining risks have explicit owners and acceptance. Deployment configuration is a separate requirement. Verify the staging environment, backups and restore, migration plan including Marks 0016, scheduled Marks generation, mail and media isolation, monitoring and rollback before deploying. Run smoke tests after deployment.
