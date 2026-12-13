# Data retention: remove student data after 8 years

Date: 2026-12-05. Owner: Xiang (Registry).

**Status: built 5 December 2026 on branch `Xiang-data-retention`.** Xiang chose all three recommended options (see the end).

## Where things are today

- Registry → More → **Data retention** lists students whose studies ended more than `STUDENT_RETENTION_YEARS` (default 8) years ago (`accounts/retention.py`, `DataRetention.tsx`).
- The clock starts on the Senate date for a graduate, otherwise on the day the status became Withdrawn, Terminated or Passed away.
- **Nothing is removed.** The page says "Removal is locked until UM confirms its record disposal schedule."
- Local database: 9 students have ended studies, none are past 8 years yet.

## Why a plain delete does not work

A student's rows are linked from about 20 other tables, most of them set to **block deletion** (PROTECT) on purpose:

- Supervisor, supporting supervisor and panel appointments; nominations and applications; research profile and amendments.
- Marks tasks (through the research profile).
- Project stage records, status history, File Management links, operational exceptions.

Deleting the student would either fail, or (if the links were loosened) take lecturers' supervision history, workload counts and marks statistics with it. Those belong to the lecturers and the faculty, not only the student.

## Recommended approach: remove the person, keep the academic record

Every personal detail is wiped or replaced. The rows that other people's records depend on stay, with no way to tell who the student was.

| Data | What happens |
|---|---|
| Name | "Removed student" |
| Matric number | `REMOVED-<number>` (still unique) |
| Email | `removed-<number>@removed.invalid` (still unique, cannot receive mail) |
| Phone, IC, passport, address | Cleared |
| Sign-in | Account deactivated, password unusable, all sign-in sessions ended |
| Notifications sent to the student | Deleted |
| Student request letters (confirmation, visa, completion) | Deleted |
| Appointment letters (also the lecturers' copies) | Kept; the student's name and matric replaced |
| Files only for this student (File Management, supervisor application uploads) | Files deleted from storage; the rows go |
| Files shared with other students | Kept; only this student's link removed |
| Supervisor application Section A (IC, address, phone) and saved drafts | Section A personal fields cleared; drafts deleted |
| Saved snapshots and history text (audit logs, notifications to staff, import batches, announcement target lists, Django admin log) | The student's name, matric, email, IC and passport replaced wherever they appear |
| Semesters, status history, appointments, marks, research title | Kept, attached to "Removed student" |
| Chatbot questions | Already hold no name and are deleted after 12 months (unchanged) |

After removal the student no longer appears in Registry lists, searches or exports. Lecturer histories and Marks show "Removed student".

## Rules

1. **Eight years from when studies ended.** Keep the existing start dates. `STUDENT_RETENTION_YEARS` stays at 8.
2. **The office presses the button (recommended).** Nothing runs by itself. National Archives Act 2003 s.25 needs written consent before public records are destroyed, so each removal records that consent.
3. **One action for everyone listed.** "REMOVE DATA" removes every student currently past 8 years. The confirm pop-up asks for the **Disposal approval reference** (the letter or file number of the consent), says it cannot be undone, and names the count.
4. **A removal log keeps no names.** Date, who pressed it, the approval reference, how many students, and the removed record numbers. It is shown under the list as "Removed".
5. **Students with no end date** (an ended status with no date recorded) are not removed. The page shows how many, so the office can fix them.
6. **All or nothing per student.** Each student is removed inside one database transaction. If anything fails for a student, nothing of theirs is changed and the page says who could not be removed.
7. **Within the next year** stays as a count, so the office can ask for consent ahead of time.

## Screen (Data retention page)

- The locked notice goes.
- **Past 8 years** list as now, with one main button: **REMOVE DATA**. It is hidden when the list is empty.
- Confirm pop-up: "Remove the data of N students?", the Disposal approval reference box (required), a line that this cannot be undone, and the buttons CANCEL and REMOVE DATA.
- Below the list: **Removed**, one row per removal (date, approval reference, count, removed by).
- A warning line only when some ended students have no end date: "N students have no end date recorded and are not counted."

## Phases

1. **Core (accounts).** `RetentionRemoval` model (log) and `Student.data_removed_on`, migration `accounts.0029`. `remove_student_data(students, actor, reference)` replaces the identity, ends sessions and calls each app's step. Registry lists, searches, exports and imports skip removed students.
2. **Letters, documents, announcements and FAQ.** The rows and files in the table above, and the name and matric replaced in saved text.
3. **Appointments, marks, academics and dashboard data.** Built inside `accounts/retention.py`, with no change to those apps' code: Section A personal fields, drafts and application uploads are cleared, and one search over every text and JSON column replaces the student's details in event and audit snapshots.
4. **Data retention page.** Button, confirm pop-up, Removed history, no-end-date warning; API `POST /api/registry/retention/remove/` (Office only, reference required, returns removed and failed counts).
5. **Checks and docs.** A test that removes a student who has data in every table, then searches every text and JSON column in the database for their name, matric, email, IC and passport and expects none. Backend README, PROJECT_STATUS, and a browser check on a database copy.

## Edge cases

| Case | What happens |
|---|---|
| Removed student's matric appears in a new import | Treated as a new student (the old matric is gone) |
| Two people press REMOVE DATA at once | The second finds nobody left to remove |
| A student is due but still has an active appointment | Removed like anyone else; the appointment stays with "Removed student". Ending studies normally closes appointments first |
| Status changed back from Withdrawn (readmission) | The clock follows the latest end; a readmitted Active student is never listed |
| Database backups | Still hold the data until they are replaced; the office's backup rotation must be no longer than its disposal rules (noted in the README) |
| Someone else has the same name, or the name is one word or under 6 letters | The name is replaced only in rows that belong to this student or also carry their matric, email, phone, IC or passport |
| An old link to the student's record | The Registry says "This student's data has been removed." |

## Decisions (Xiang, 5 December 2026)

1. Remove the person, keep the academic record.
2. The office presses REMOVE DATA with an approval reference. Nothing runs by itself.
3. Xiang's side does all of it, including the appointments and marks data, without changing that code.
