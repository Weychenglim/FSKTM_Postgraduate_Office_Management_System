# Remove the Senate step: graduation is one step

Date: 2026-12-07. Owner: Xiang.

**Status: built 7 December 2026.**

The portal handles appointments and files. It is not Maya, so it does not need to follow the Senate. Graduation becomes one step: the office marks a student as graduated, and that is the end.

## Before and after

| | Now | After |
|---|---|---|
| Graduation page | Two tabs: Finished studies, then Senate decision | One list |
| What the office does | Mark as finished, wait, then record the Senate date and reference | Mark as graduated |
| Status in between | Waiting for Senate | None. Active, then Graduated |
| Senate's list upload (Excel, CSV, PDF) | Yes | Removed |
| Back to Active from waiting | Yes | Removed, nobody waits |
| Correct a mistake on a graduate | Back to Waiting for Senate | Back to Active |
| Student Record note | Senate decision: 14 Oct 2026 | Removed. Status history already shows the date |
| "Ready" badge and filter | Ready | No issues |
| Exit reason for a termination | Includes "Senate decision" | "Senate decision" becomes "Other" |
| Data retention clock for a graduate | Senate date | The day they were marked graduated |
| Completion Letter | Finished or Graduated students. Text says Senate approval is pending | Graduated students. That sentence is removed |

## What stays the same

- Checks before graduating: no semester record, too few semesters, unfinished marks, waiting supervisor, supporting supervisor or panel requests. These still stop a student.
- Warnings: one semester below the minimum, past the maximum, semesters before intake, waiting letters, waiting research or transfer requests.
- Finishing one semester early still needs the tick "Approved to finish one semester early".
- Last semester is still chosen: the active one, or one before it when the office is late. Later semesters on record are removed, as now.
- Graduating still closes supervisor and panel appointments, cancels waiting research changes and tells the student "You have graduated".

## Graduation page

- No tabs. One list of Active students near or past the minimum.
- Filter pills: All, No issues, Needs review.
- Tick students, MARK N AS GRADUATED.
- The pop-up lists the names, asks for the Last semester, and says their appointments will close and each student gets a notice.
- MARK AS GRADUATED. Then a result screen: who graduated, who was skipped and why.

## Student Record

- Active: CHANGE STATUS offers Record semester leave, Mark as graduated, Record withdrawal, Record termination, Student passed away.
- Graduated: Correct a mistake puts the student back to Active. Closed appointments stay closed.

## Backend

| File | Change |
|---|---|
| `accounts/models.py` | Remove `SenateDecision` and `StudentCompletion.senate_decision`. `ExitReason.SENATE` becomes `OTHER` ("Other"). `StudentCompletion` stays: it keeps the last semester and the early approval of a graduate. |
| `accounts/migrations/0030_remove_senate_step.py` | Data first: students waiting for the Senate go back to Active (their finished mark is removed, nothing else changes); old history rows that say `WAITING_FOR_SENATE` say `ACTIVE`, the status they really had; any `SENATE` exit reason becomes `OTHER`. Then drop the field and the table. |
| `accounts/graduation.py` | `mark_finished` becomes `graduate`: same checks, then graduates in the same step. Remove `waiting_list`, `record_senate_decision`, `senate_reason`, `return_to_active`, `match_senate_list`, `_table`. `correct_graduation` goes back to Active and removes the finished mark. |
| `accounts/registry_graduation.py`, `registry_urls.py` | `graduation/finish/` becomes `graduation/graduate/`. Remove `graduation/senate/`, `graduation/return/`, `graduation/match-list/`. `graduation/` no longer returns `waiting`. |
| `accounts/semester_rules.py` | Remove `is_waiting`, `waiting_ids`, `completion_of`, "Waiting for Senate". The semester move, the Not on this semester list, leave, the maximum warning and status follow normal rules again. |
| `accounts/registry_actions.py`, `registry_semesters.py`, `registry_views.py` | Remove the waiting checks and `senateDate`. |
| `accounts/retention.py` | A graduate counts from the day they were marked graduated, like everyone else. Existing graduates in the dev database were marked on or a day after their Senate date, so nobody moves across the 8 years. |
| `accounts/project_stages.py` | A graduate's last semester still answers for Marks. Later semesters say Finished. Nobody is "waiting". |
| `accounts/lifecycle_notices.py` | Remove the "waiting for the Senate" notice. A correction says "Your graduation record was corrected" and the status is Active. |
| `documents/submissions.py` | Remove the waiting exclusion. Graduates are not Active, so they are still not expected. |
| `letters/eligibility.py` | "Finished" letters are for Graduated students. |
| `letters/management/commands/seed_letters.py`, `letters/migrations/0018_completion_letter_without_senate.py` | Remove "The final Senate approval is pending formal conferral at the upcoming university graduation ceremony." from the Completion Letter, only where the text is still exactly that. Letters already issued keep their wording. |

## Frontend

| File | Change |
|---|---|
| `RecordGraduations.tsx` | One list, Mark as graduated. Remove the tabs, Senate date, meeting reference, the Senate's list upload and Back to Active. |
| `StudentStatusActions.tsx` | Mark as graduated replaces Finished studies. Remove Record Senate decision and Back to Active. Correct a mistake goes back to Active. |
| `StudentRecordPage.tsx` | Remove the Senate decision line. |
| `StudentChips.tsx`, `types/student.ts`, `types/participantLifecycle.ts`, `utils/participantLifecycle.ts`, `utils/registryStatus.ts` | Remove "Waiting for Senate" and `senateDate`. The Registry loses the Waiting for Senate filter. |
| `utils/registrySemesters.ts` | Exit reason "Senate decision" becomes "Other". |
| `services/registrySemestersApi.ts` | `graduateStudents` replaces `finishStudents`. Remove the Senate, return and list calls. |
| `mocks/letters.ts` | Same Completion Letter sentence removed. |

## Tests

- Rewrite the graduation tests in `accounts/test_student_lifecycle.py` and `accounts/test_registry_semesters.py` for one step.
- `accounts/test_project_stage_rules.py`, `documents/test_submissions.py`, `letters/test_letter_audience.py`: use a graduated student instead of a waiting one.
- Wey Cheng's `marks/test_stage_eligibility.py`: only the test name changes (it says "waiting senate"). What it checks is unchanged and still passes.
- `utils/registryStatus.test.ts`: no waiting count.
- New: graduating in one step closes appointments and notifies; a graduate can ask for a Completion Letter, an Active student cannot; the migration returns waiting students to Active.

## Data

- Dev database: back up first, then migrate. The 4 students waiting now (30000066, 30000155, 30000156, 30000157) become Active and show on the Graduation page again. The 8 graduates stay Graduated.
- The 6 old notices "Your studies are marked as finished… waiting for the Senate" are deleted from the dev database only, so SIT testers do not see a step that no longer exists. The same goes for the 6 history rows that became "Active to Active" and the Senate decision permissions.
- Left alone on purpose: free text typed in the past that mentions the real Senate (reasons on 8 graduates, an announcement draft, FAQ answers from the faculty FAQ, two issued letters). These describe the real university, not a portal step.

## SIT (outside the repo)

- `seed_registry_sit.py`: 155 to 157 stay Active; 158 and 171 are graduated in one step.
- `make_sit_files.py`: no Senate list. Delete the three `Senate_list_December_2026` files.
- `sit_report.py`: no waiting list.
- Test cases: GR-01 to GR-07 for one step (78 cases now); update CS-03, ST-06, ST-10, ACT-03, ACT-05, RET-01 and the data table. Each was checked by running the steps on a copy of the new baseline.
- New baselines after the migration: `fsktm_pg_office_before_sit_data_2026-12-07.dump`, and `fsktm_pg_office_sit_baseline_2026-12-07.dump` made from it with the new seed. Apart from the SIT rows, every row matches the old baseline.

## Order

1. Branch `Xiang-remove-senate-step` from `Xiang-consistency-fixes`.
2. Backend and migrations, then backend tests.
3. Frontend, then type check and frontend tests.
4. Docs: backend README, PROJECT_REQUIREMENTS, PROJECT_STATUS.
5. Back up the dev database, migrate, clean the 6 notices.
6. Real-browser check on a database copy: graduate from the Graduation page and from the Student Record, correct a mistake, the Registry filters, a graduate's Completion Letter.
7. SIT scripts, cases and a new baseline.
