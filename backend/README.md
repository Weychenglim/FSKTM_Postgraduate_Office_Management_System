# FSKTM PG Office - Django backend

Python/Django backend providing authentication, password reset, letter templates,
and the first persisted lecturer-side panel appointment workflow.

The frontend can still run most modules on mock data, but the panel
recommendation workflow now has real database persistence when
`VITE_USE_PANEL_BACKEND=true`.

## Stack

- Django 5.2 (LTS) + Django REST Framework
- JWT auth via `djangorestframework-simplejwt` (15-minute bearer access token,
  7-day rotating HttpOnly refresh cookie, and server-side blacklist)
- PostgreSQL (reuses the project's `fsktm_pg_office` database)
- Custom user model `accounts.User` (login by email / student ID / staff ID)
- `appointments` app for student research profiles, panel recommendations, and final panel appointments

## Setup

From this `backend/` folder:

```powershell
# 1. Virtualenv + dependencies
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade "pip>=26.2,<27"
python -m pip install -r requirements.txt

# 2. Environment (set PostgreSQL plus local demo flags/passwords in .env)
Copy-Item .env.example .env

# 3. Database
python manage.py migrate

# 4. Seed demo accounts / panel workflow data + create your Django super admin
python manage.py seed_users
python manage.py createsuperuser
#    The superuser is a Technical Administrator: Django admin only, no portal sign-in.

# 5. Run
python manage.py runserver 8000
```

The frontend (`npm run dev`, port 3000) proxies `/api` to `http://localhost:8000`.
For production, follow [`deploy/nginx/README.md`](../deploy/nginx/README.md) to
build the frontend, collect Django Admin static files, and roll the same-origin
Content Security Policy from report-only mode to enforcement.

## Auth endpoints (`/api/auth/`)

| Method | Path | Body | Returns |
| ------ | ---- | ---- | ------- |
| POST | `login/` | `{identifier, password}` | `{token, user}` plus refresh cookie |
| POST | `refresh/` | `{}` or `{resume: true}` plus refresh cookie | `{token}` plus rotated refresh cookie |
| POST | `logout/` | `{openTabs?: [tab names]}` plus refresh cookie | `{message}` and cookie deletion |
| GET | `me/` | - (`Authorization: Bearer <token>`) | `user` |
| POST | `password-reset/` | `{email}` | `{message}` |
| POST | `password-reset/confirm/` | `{uid, token, new_password}` | `{message}` / 400 |

`user` shape: `{ id, email, role, fullName, department, studentId, staffId }`.

Normal APIs remain bearer-authenticated. Frontend JavaScript keeps the access
token in memory and cannot read the HttpOnly refresh cookie. Login, refresh, and
logout use JSON requests; run `python manage.py migrate` after installation so
SimpleJWT's outstanding-token and blacklist tables are available.

Each browser tab keeps its own sign-in, so two tabs can hold two accounts. The
portal names the tab in an `X-Portal-Tab` header (a random name kept in
sessionStorage); the tab's refresh and session key cookies carry that name
(`fsktm_refresh_token__<tab>`) and go when the browser closes. A sign-in also
sets the unnamed cookies, which hold the latest sign-in in the browser (and
"Remember me"): a tab with no sign-in of its own starts from them on its first
refresh, but a tab that was already signed in (`resume: true`) never does, and
the portal ends a session whose renewal comes back as another account. Signing
out ends the account for new tabs and in closed tabs; other open tabs, listed in
`openTabs`, keep theirs. At most six tab sessions are kept, the least recently
used going first. Requests without the header behave as before.

Technical Administrator accounts (created by `createsuperuser`) are for Django
admin only. Portal login returns 403 with code `technical_account`, existing
tokens and refresh sessions are refused, and password reset emails are not sent
to them. Recover their access on the server with
`python manage.py changepassword <email>`.

## Panel appointment endpoints (`/api/appointments/panel/`)

| Method | Path | Actor |
| ------ | ---- | ----- |
| GET | `eligible-supervisees/` | Lecturer supervisor |
| GET/POST | `recommendations/` | Lecturer supervisor |
| GET | `review-queue/` | Selected panel lecturer |
| POST | `recommendations/<id>/panel-accept/` | Selected panel lecturer |
| POST | `recommendations/<id>/cancel/` | Submitting supervisor, only while awaiting selected-panel review |
| GET | `recommendations/<id>/` | Involved lecturers, programme coordinator, or Office Staff/Admin |
| POST | `recommendations/<id>/panel-reject/` | Selected panel lecturer |
| GET | `coordinator-queue/` | Programme Coordinator |
| POST | `recommendations/<id>/coordinator-approve/` | Programme Coordinator |
| POST | `recommendations/<id>/coordinator-reject/` | Programme Coordinator |
| GET | `assignments/` | Lecturer panel member |

## Supervisor appointment endpoints (`/api/appointments/supervisor/`)

| Method | Path | Actor |
| ------ | ---- | ----- |
| GET | `candidates/` | Student |
| GET/POST | `applications/` | Student |
| GET | `requests/` | Requested supervisor |
| POST | `applications/<id>/supervisor-accept/` | Requested supervisor |
| POST | `applications/<id>/supervisor-reject/` | Requested supervisor |
| GET | `coordinator-queue/` | Programme Coordinator |
| POST | `applications/<id>/coordinator-approve/` | Programme Coordinator |
| POST | `applications/<id>/coordinator-reject/` | Programme Coordinator |
| POST | `applications/<id>/cancel/` | Submitting student, only before supervisor action |
| GET | `applications/<id>/` | Student, requested supervisor, programme coordinator, or Office Staff/Admin |

## Marks endpoints (`/api/marks/`)

| Method | Path | Actor |
| ------ | ---- | ----- |
| GET | `/api/marks/` | Office Staff/Admin |
| GET | `periods/` | Office Staff/Admin |
| GET | `assignment-options/` | Office Staff/Admin |
| GET | `rubric-components/` | Office Staff/Admin |
| GET | `records/<recordId>/` | Office Staff/Admin |
| POST | `records/<recordId>/correct/` | Office role + staff + `marks.change_markentry` |
| POST | `records/<recordId>/reopen/` | Office role + staff + `marks.change_markentry` |
| POST | `periods/<id>/generate-tasks/` | Office Staff/Admin |
| POST | `periods/<id>/manual-overrides/` | Office Staff/Admin |
| GET | `my-evaluation-tasks/` | Lecturer |
| PUT | `tasks/<id>/draft/` | Assigned lecturer |
| POST | `tasks/<id>/submit/` | Assigned lecturer |

Submitted marks are locked. Authorized Office Staff/Admin users correct or reopen
them through the existing Office portal record detail with a mandatory reason,
reviewed record version and audit record. Reopening requires an open period;
reasoned corrections remain permitted after closure. Django admin is inspection-only.
Evaluation tasks are generated for active supervisor and panel appointments;
backup/manual-override evaluator tasks require an Office Staff/Admin reason and
audit record.

## Letter request endpoints (`/api/letters/`)

| Method | Path | Actor |
| ------ | ---- | ----- |
| POST | `requests/` (`{templateId, note?, details?}`) | A student the letter type is for (see Who can request a letter) |
| GET | `requests/recipient-options/` | Signed in: the visible purposes, organisations (with saved addresses) and optional details |
| GET | `requests/form/<template id>/` | A student the letter type is for (Active request letters) or Office Staff/Admin (any request letter): the letter's questions with what to choose from |
| GET, POST | `lists/` (`{name, itemNoun?, description?}`) | Office Staff/Admin: every list with its counts; make a simple list |
| GET, PATCH, DELETE | `lists/<id>/` | Office Staff/Admin: one list with its purposes and entries, hidden ones included |
| POST | `lists/<id>/groups/` (`{name, nameMs?, itemNoun?, allowOther?}`) | Office Staff/Admin: a purpose in the recipients list |
| PATCH, DELETE | `list-groups/<id>/` | Office Staff/Admin: rename, hide or delete a purpose |
| POST | `lists/<id>/items/` (`{groupId?, name, nameMs?, address…}` or `{groupId?, names}`) | Office Staff/Admin: add one entry, or many pasted one per line |
| PATCH, DELETE | `list-items/<id>/` | Office Staff/Admin: edit, hide or delete an entry |
| POST | `lists/<id>/order/` (`{groupIds}` or `{groupId, itemIds}`) | Office Staff/Admin: put purposes or one purpose's entries in order |
| GET | `requests/` | Student (own requests) or Office Staff/Admin (`search`, `status` (one or several, comma separated), `from`, `to` on the issue date) |
| GET | `requests/counts/` | Office Staff/Admin |
| GET | `requests/<id>/` | The request's student or Office Staff/Admin |
| POST | `requests/<id>/withdraw/` | The request's student, while Pending |
| POST | `requests/<id>/approve/` (`{values: {NAME: text}}`) | Office Staff/Admin, while Pending |
| POST | `requests/<id>/reject/` (`{reason}`) | Office Staff/Admin, while Pending |
| GET | `requests/<id>/pdf/` | The letter's student or Office Staff/Admin, once Issued |
| GET | `requests/<id>/word/` | Office Staff/Admin, once Issued: the same letter as a Word file (`python-docx`). Students and lecturers only get the locked PDF |
| POST | `requests/<id>/resend-notification/` | Office Staff/Admin, once Issued |
| POST | `requests/<id>/revoke/` (`{reason}`) | Office Staff/Admin, once Issued |
| POST | `requests/<id>/reissue/` (`{values?}`) | Office Staff/Admin, an Issued appointment letter |
| GET | `appointment-letters/missing/` | Office Staff/Admin |
| POST | `appointment-letters/create/` (`{all: true}` or `{appointments: [{kind, id}]}`) | Office Staff/Admin |
| GET | `appointment-letters/received/?student=` | A lecturer: the appointment letters sent to them. A programme coordinator also gets every one about a student of their programmes. Each row adds `lecturer`, the lecturer the letter appoints |

The office's `GET requests/` also takes `madeBy=request|automatic`.

**Who can request a letter.** Each request letter type says who it is for (`LetterTemplate.audience`, set in the letter type editor under "Who can request it"; `letters/eligibility.py`):
- `CURRENT` (the default): the student's status is Active and they are enrolled this semester.
- `FINISHED`: the office marked the student Finished studies, or the student is Graduated. Used by the Completion Letter.
- Students are only sent the letter types they can ask for. Asking for another one returns 403 with `code: letter_not_for_this_student`.
- A student who can ask for none (for example Withdrawn, or Graduated when no Active letter type is for finished students) is refused the whole module with `code: letters_need_active_status`, as before.
- If the student stops fitting while a request waits, the review page tells the office and approval returns 409.

**Requesting.**
- A student asks for a letter from an Active template, with an optional note.
- The request is `Pending`: it has no wording, reference number or date yet. Students never get a template's wording, so a letter cannot be copied before it is approved.
- One request per letter per student can be pending at a time (409 `letter_request_pending`).
- Office staff are notified in the app, and by email when "Email alerts" is on.

**Reviewing.**
- The office's `GET requests/<id>/` adds the template's current wording and `fields`: each placeholder value the letter needs, from the student's record or `needed` from the office.
- Office-filled fields (a template's `customFields`, such as attendance worked out in another system) are always typed in, as are record fields the student's record leaves blank.
- Built-in placeholders only take what the Student Registry holds: name, matric number, programme, status, supervisor, intake, current semester, maximum semester (from the programme's rules) and expected completion. The registry does not hold a country, field of research or mode of study, and its NRIC and passport number are only for the supervisor application, so letters that print them (the Student Confirmation Letter and the Student Pass Renewal Letter) have them as office-filled fields (`letters.0017`). Every programme is by coursework, so the Student Pass Renewal Letter prints Coursework as the programme mode (`letters.0019`). On the Malay page a typed Full Time or Part Time prints as Sepenuh Masa or Separuh Masa.
- Values are at most 300 characters on one line.

**Deciding.**
- Approving fills the wording, issues the next reference number for the template's prefix and year (`UMF/PG/2026/0001`) and saves the letter.
- Rejecting needs a reason, which the student sees.
- Either way the student is notified in the app, and by email when "Email alerts" is on.
- A student can withdraw a pending request.
- A template with pending requests cannot be deleted.
- Approval is refused once the student is no longer Active.

**The PDF.** The download is a PDF built with `reportlab`, locked against editing (printing and copying text stay allowed), so a letter cannot simply be changed. Its reference number lets anyone verify it with the office. Revoked letters keep their number but can no longer be downloaded.

**Lists and each letter's student form (2026-10-25).**
- The recipients list (purposes such as Banking, each with its organisations and their saved addresses) and simple lists (such as embassies) are kept by the office in `ChoiceList`, `ChoiceGroup` and `ChoiceItem`, seeded by migration `letters.0009`. An entry a letter used (`GeneratedLetter.choice_items`) can only be hidden; an unused one can be deleted. A purpose can stop students typing an organisation that is not listed (`allowOther`).
- A letter type's `formQuestions` lists what its form asks, in order: `recipient` ("Who is the letter for?", with the purposes it offers and whether it asks for the address), `extras` ("Additional information", the optional lines its wording shows), and the office's own `text`, `date`, `choice` (from a simple list) and `yesno` questions. Each own question's `name` is also its tag on the letter. `asksRecipient` follows from the questions.
- A request's `answers` are checked against the questions and saved with the label and the printed value in English and Malay, so editing a question or a list never changes a letter already asked for. Unanswered optional questions print as blank.
- `readyInDays` ("Usually ready in N working days") is shown to students.

**Student confirmation letters (as in Maya).**
- A template with `asksRecipient` makes the student say who the letter is for (`details`): a purpose the letter offers (seeded as Banking, Government agencies, Mobility, Non-government agencies, Sponsorship, Transportation), an organisation from the office's recipients list or typed in where the purpose allows it, the address to print (when the letter asks for it; everything but `addressLine2` is then required), and which optional lines to show (`MIN_PERIOD`, `MAX_PERIOD`, `CURRENT_SEMESTER`). Lines for options not chosen are left out of the letter.
- Request templates may use `{{RECIPIENT}}`, `{{VALID_UNTIL}}`, `{{BALANCE_SEMESTERS_MIN}}` and `{{BALANCE_SEMESTERS_MAX}}`. The first needs `asksRecipient`; the valid-until date (issue date plus the template's `validMonths`) needs `validMonths`.
- `GET /api/letter-templates/sample-values/?student=<matric>` (Office Staff/Admin) returns that student's values for every built-in tag, so the editor's preview can show a letter filled in with a real record.
- A template with `asksRecipient` must show `{{RECIPIENT}}` on each page it has. Its `optionalDetails` (in every template listing, students included) names the optional lines its wording shows; students are offered only those, and any other ticked option is dropped.
- Semesters left come from the registry's current semester, expected completion and maximum semester when they can be read (a semester label, or a count from the intake); otherwise the office types them in at approval.
- A template's `contentMs` is the same letter in Malay. It is filled with Malay dates, programme names and mode of study, and printed as a second page.
- A newly approved confirmation letter replaces only the student's issued copy for the same organisation.
- Lines written `| Label | value |` print as a two-column details table.
- Migration `letters.0007` adds the Student Confirmation Letter and archives Confirmation of Enrolment where that template exists; a new database gets it from `seed_letters`.

**Appointment letters (UC22).**
- **Template purpose.** A template's `purpose` is `REQUEST` (students ask for it), `SUPERVISOR_APPOINTMENT`, `PANEL_APPOINTMENT` or `CO_SUPERVISOR_APPOINTMENT` (a supporting supervisor).
  - Only one Active template per appointment purpose is allowed (409 `appointment_template_already_active`).
  - Students never see appointment templates.
  - Appointment templates may also use the appointment placeholders, each in the letter kinds listed in `letters/placeholders.py`. Examples: `{{RESEARCH_TITLE}}`, `{{COURSE_CODES}}`, `{{PANEL_NAME}}`, `{{CO_SUPERVISOR_NAME}}`, `{{COORDINATOR_NAME}}`, `{{SEMESTER}}`.
  - **Sample templates.** Migrations `letters.0010` and `letters.0012` add an active sample template (English and Malay pages) for each appointment purpose that has none, marked "Sample wording set up by the system". They use only details the system always has, so each approval issues its letter at once. The office replaces the wording once the faculty's own letter is ready; the migrations never overwrite a template the office made.
  - `letters.0014` gives the samples a placeholder wording in the faculty's letter style, modelled on the Maya Student Confirmation Letter: addressed to the lecturer appointed, "Dear ..." / "Tuan/Puan,", a details table, "Thank you." / "Sekian, terima kasih.", signed by the Dean of the faculty (Dekan on the Malay page). It changes a sample only while it still has the first wording; rolling it back restores that wording.
- **When a letter is made.**
  - `letters/signals.py` hears a new active `SupervisorAppointment`, `PanelAppointment` or `CoSupervisorAppointment`, which the coordinator's final approval creates. Once that approval commits, it makes the letter (`letters/appointment_letters.py`).
  - The appointment code is not changed, and a failed letter never undoes an approval.
- **Recipients.**
  - The student and the supervisor.
  - For a panel letter, also the panel member, with the current primary supervisor in copy.
  - For a supporting supervisor letter, the student and the supporting supervisor, with the main supervisor in copy.
  - Each gets an in-app notice (`APPOINTMENT_LETTER`, opening `/files/letters/<id>`) and an email when "Email alerts" is on.
- **Coordinators.** The coordinator of the student's current programme, acting coordinators included, can list, open and download the student's Issued and Revoked appointment letters (`GET requests/<id>/` and `pdf/`). They are not recipients: they get no notice, and the letter's Sent to is unchanged. Word, revoke and reissue stay with the office.
- **Waiting letters.** If a value is blank, or the template has office-filled fields, the letter waits as `Pending` in the office's requests. The office issues it there, and students do not see it until then.
- **No usable template.** The office gets one notice per appointment (`APPOINTMENT_LETTERS_MISSING`). `appointment-letters/missing/` lists active appointments with no letter, and `create/` makes them.
- **Limits.** One live letter per appointment is guarded by the database. A letter is made, approved or reissued only while the appointment is active: the appointment is locked and checked first (`hold_appointment`).
- **Reissue.** It issues a new letter with the current details and revokes the old one as "Replaced by <ref>.".
- **Ended or replaced appointments.** When an appointment stops being active, its Issued letter is revoked with the reason ("Replaced on <date>: <name> is now the supervisor." or "The panel member appointment ended on <date>.") and everyone on it gets a notice; a Pending one is withdrawn. Revoked letters stay in history. The office's own revoke of an appointment letter tells the same people.
- **Malay page.** Appointment, approval and acceptance dates print in Malay, the letterhead is in Malay, and the footer reads as issued by the postgraduate office.
- **No signature.** Letters are computer-generated, so no signature line or signer is printed. `signatoryName`, `signatoryTitle` and their Malay fields are still stored and returned.

## Staff account endpoints (`/api/registry/staff/`)

Office Staff/Admin only (UC03). Everyone else gets 403. Students and Technical Administrator accounts are not staff accounts and answer 404.

| Method | Path | Body or query | Returns |
| ------ | ---- | ------------- | ------- |
| GET | `/` | `search`, `role` (OFFICE, LECTURER, COORDINATOR), `status` (ACTIVE, NOT_ACTIVATED, SIGN_IN_OFF), `page`, `pageSize` (25, at most 100) | `{count, page, pageSize, results}` |
| POST | `/` | `{role, name, email, staffId, phone, department, title, researchArea, position, duties, programme, sendActivation}` | `{account, activation: sent, failed or held}` |
| GET | `options/` | | `{departments, programmes: [{programme, coordinator}]}` |
| GET, PATCH | `<id>/` | `{name, email, phone, staffId, department, title, researchArea, position}` | the account page (the account plus `capacity`, `activeWork`, `deletion`); PATCH returns `{account, oldAddressTold}` |
| DELETE | `<id>/` | | 204, only for an unused account |
| POST | `<id>/duties/` | `{duties: [Supervisor, Panel]}` | the account page |
| POST | `<id>/programme/` | `{programme, check}` (blank means none) | the account page; with `check`, `{from, to}` and the approvals waiting in each. A coordinator's programme is the one they manage; a lecturer's is the one they teach in, and they read all of its students in the Student Registry |
| POST | `<id>/sign-in/` | `{on, reason}` (a reason is needed to turn it off) | the account page |
| POST | `<id>/send-link/` | | `{kind: activation or reset, sent}` |
| POST | `<id>/activation-link/` | | `{link}`, only before activation |
| GET | `<id>/history/` | | newest first |

**Creating.**
- No password is made. The account gets the activation link with no time limit, as imported students do.
- Office accounts also get `is_staff` and the marks permissions, as `seed_users` gives the demo office, because the office screens built on them need both.
- Lecturers get a Supervisor and a Panel row for each duty ticked. Coordinators get their programme; a programme already managed by a coordinator who can sign in is refused.

**Unique details.**
- Email ignores letter case.
- A Staff ID is unique across office staff and lecturers, and must not be a student's matric number, because sign-in accepts all three.
- A refused duplicate names the account that holds it under `existing`, so the screen can link to it.

**Editing.**
- The role cannot be changed. Duties and programme have their own actions.
- An email change tells the old address, but only for an activated account. Older activation and reset links stop working.

**Links.**
- `send-link` sends whichever fits: activation until a password is set, then the 30-minute reset link. It is refused while sign-in is off, and limited per account by `REGISTRY_ACCESS_LINK_THROTTLE_RATE`.
- Only an activation link can be copied, so the office can never sign in as someone who already has a password.

**Duties and programme.**
- Only lecturer accounts have duties. A coordinator who also supervises needs a separate lecturer account.
- A duty is added only while the lecturer is active and can sign in. Until Lecturer capacity has a limit for it, the account page shows `NOT_CONFIGURED`, and students cannot pick the lecturer.
- A duty is removed only when nothing open needs it. For Supervisor that means active supervision or co-supervision, and supervisor requests or co-supervisor nominations still waiting. For Panel it means active panel appointments and nominations still waiting. A limit left behind in Lecturer capacity shows as `LIMIT_WITHOUT_DUTY`.
- A coordinator can move to a programme no other coordinator who can sign in manages, or to none.

**Sign-in.**
- Turning it off ends every session and needs a reason.
- It is refused for your own account and for the last office account that can sign in. It is also refused while the participant lifecycle's `lecturer_blockers` shows open work, and that work is listed under `blockers`. A coordinator moves to no programme first.
- Turning it back on is refused for a retired lecturer, and for a coordinator whose programme another coordinator now manages.

**Deleting.**
- Only for an account that has never signed in and that no record points to: every table that links to the account or its lecturer profile is checked, apart from its own profile, duties, notices and history.
- Otherwise the reasons come back under `blockers`, and the office turns sign-in off instead.
- The history keeps a "deleted" row with the name, email, role and Staff ID.

**History.** Every change is an `AccountChange` row with who, when and what. Rows cannot be edited or deleted, and keep the name and email as text after an account is deleted.

## Programme changes in Student Registry

UM (Master's Degree) Regulations 2024, regulation 16 does not allow a change of programme: the candidate withdraws and applies again. So Student Registry has no transfer.

- A student record carries `hasResearchProfile`.
- The office fixes a programme entered by mistake in Edit Details. With a research profile, the edit needs `programmeReason`: the record and the profile change together, logged as a `CORRECTION` revision with who, when, why and the old value. It answers 409 while a research change, transfer or nomination is waiting. Without a research profile, the record simply changes.
- `accounts.programme_correction` calls `_lock_student`, `_no_pending`, `_no_nominations`, `snapshot` and `_apply` in `appointments.research_amendments`, so keep those when removing the `TRANSFER` workflow.
- The `TRANSFER` workflow in `appointments.research_amendments` and its form under Supervisor Appointments are separate and stay until their owner removes them.

## People leaving and acting coordinators in Student Registry

Participant Lifecycle has no page of its own. The office does this inside Registry, using `/api/accounts/participants/` and `/api/accounts/coordinator-delegations/`; `/dashboard/participant-lifecycle` now goes to Registry.

- **Students:** the Student Record changes status, and shows waiting requests (with cancel and a reason) and status history.
- **Lecturers:** the staff account page has Employment: `ACTIVE` to `RETIRING` (shown as Leaving), then `RETIRED` or `RESIGNED`, or back to `ACTIVE`. Open work stops the last step. Retired and resigned lecturers keep their profile, have sign-in off, and can go back to `ACTIVE`, which turns sign-in on. It answers 409 if someone else now coordinates their programme.
- **Acting coordinators:** a Registry tab. Only a Programme Coordinator can cover another programme, for set dates, alongside its regular coordinator.

## Semesters and graduation in Student Registry (`/api/registry/`)

How long a programme takes, how far along each student is, and acting on many students at once. Everything is Office only unless stated. See `docs/superpowers/plans/2026-11-02-semesters-and-graduation.md` for the UM rules behind it.

| Method | Path | What it does |
| ------ | ---- | ------------ |
| GET, PUT | `programme-rules/` | Minimum, maximum and whether a Special Semester counts, for each approved programme. Send `fromSession` and `fromTerm` to set a rule for that intake and later ones; earlier intakes keep their rule. Edits are kept in `ProgrammeRuleChange`. |
| DELETE | `programme-rules/<id>/` | Remove a rule for new intakes. Those students go back to the rule before it. A programme's first rule stays. |
| GET | `students/<matric>/semesters/` | Anyone who can read that record: semesters studied, minimum, maximum semester, and the rows. |
| POST | `students/<matric>/semesters/` | Add a semester (`session`, `term`, `outcome`). |
| PATCH, DELETE | `students/<matric>/semesters/<id>/` | Correct or remove one. The record's current semester follows the latest row. |
| PUT | `students/<matric>/semester-extension/` | Up to 3 semesters past the maximum, with a reason. |
| GET | `semester-move/` | Who is on the active semester and who still needs it (the Current semester page). `?summary=1` gives only the counts, for the Students tab. Anyone whose intake is later is left out and counted as `notStarted`. |
| POST | `semester-move/` | Put students on it (`semesterId`, `matrics`). Activating a semester already does this for everyone, so this is for anyone who arrives afterwards. At a Special Semester, students back from leave are not put on it, so the office adds any who registered here. Only the active semester, and running it twice changes nothing. Later intakes are skipped. |
| GET | `graduation/` | The Graduation page: Active students near or past the minimum as `ready`, `check` and `stop`, plus `lastSemesters`. Students 2 or more below the minimum, or who have not started, are only counted (`tooEarly`). |
| POST | `graduation/graduate/` | Mark as graduated (`matrics`, `earlyApproved`, `lastSession`, `lastTerm`). Each student is checked separately, and one problem does not stop the others. Unfinished Marks and waiting requests stop a student, and so does a last semester they did not study. A later Registered or Not registered semester is removed. Appointments close and the student is told. Returns `graduated` and `skipped`. |
| POST | `graduation/correct/` | Undo a wrong graduation (`matric`, `reason`). The student goes back to Active. Closed appointments stay closed. |
| POST | `students/<matric>/status-action/` | Record what happened (`action`: `LEAVE`, `END_LEAVE`, `WITHDRAW`, `TERMINATE`, `DECEASED`, `REINSTATE`; `reason`; `outcome` for leave; `exitReason` for termination). The student is told the reason, except for `DECEASED`. |
| GET | `project-stages/` | Office and coordinators: each student's RP1/RP2 stage for a semester (`?semester=`), with who has no supervisor yet and who has not answered. Coordinators only see the programmes they manage. `?student=<matric>` narrows it to one student (the Student Record card). |
| GET | `project-stages/waiting/` | `{corrections}`: open correction requests in the current semester for the coordinator's programmes (0 for everyone else). Drives the red number on Registry Management and Project stages. |
| GET | `project-stages/impact/` | Coordinators: what one change would touch in Marks, without saving it (`semester`, `matric`, `stage`). |
| POST | `project-stages/change/` | Coordinators: set RP1, RP2, Not started or back to automatic for the current semester (`semesterId`, `stage`, `reason`, `students` with what the page showed, `checked`, `token`). Students whose change touches Marks are left out when several change at once. |
| GET, POST | `project-stages/mine/` | Students: this semester's Research Project question, and their answer (`YES` or `NO`). The answer is given once; a different answer later is refused (409). `correction` is `null`, `REQUESTED`, `KEPT` or `DONE`. |
| POST | `project-stages/mine/correction/` | Students: ask the programme coordinator to correct a locked answer (`note`, optional, up to 300 characters). Once a semester; the student's coordinators are notified. |
| POST | `project-stages/keep/` | Coordinators: close correction requests where the student's answer was right (`semesterId`, `students` as matric numbers); the student is notified. A stage change through `project-stages/change/` closes an open request too. |
| GET | `retention/` | Who has passed the retention period (`STUDENT_RETENTION_YEARS`, default 8), how many reach it within a year (`soon`), how many ended students have no end date (`missing`), and past removals (`removals`). |
| POST | `retention/remove/` | Office: remove the data of the students the page showed (`reference`, the disposal approval reference; `students`, matric numbers). Only students still due are removed, each in its own transaction. Returns `removed` (a count) and `failed` (names). |
| GET | `students/<matric>/graduation-check/` | The same check for one student. |

- **Counting:** `accounts.semester_rules` counts semesters studied from `StudentSemester` rows. The maximum semester is the intake plus the programme's maximum, in normal semesters, moved later only by medical or mobility leave and extensions.
- **One set of status rules.** Student Record, `status-action/` and `/api/accounts/participants/students/<matric>/transition/` all go through `transition_student`. Only the Graduation rules can graduate a student; the other routes answer 409. Leave needs an active semester that the student has started and is taking (`leave_problem`). Termination needs an `exitReason`.
- **The minimum is enforced in `transition_student`,** so Student Record and Manage Participants cannot get around it. One semester below needs `early_approved` (Regulation 20(3)), which only Student Registry sends. Further below, or with no semester rows, is refused.
- **Stops graduating:** unfinished marks; waiting supervisor, supporting supervisor or panel requests; too few semesters; no semester record. **Only warns:** letter requests, a waiting transfer or research change, past the maximum, no rule for the programme.
- CGPA and credits are in Maya. The portal does not check them; the office marks who has graduated.
- A student's semesters come from their intake and current semester when they are registered or imported, including the Special Semesters in between, because all three programmes plan one after Semester II. Migration `accounts.0016` filled in normal semesters only for students who existed then.
- Notices (`accounts.lifecycle_notices`, target `DASHBOARD` / `STUDENT_STATUS`): the student, whenever their academic status changes.
- An appointment that ends as `COMPLETED` keeps its issued letter (`letters.appointment_letters.revoke_after_end`). Other endings still revoke it.
- **Data retention** (`accounts.retention`): removal keeps the academic record and takes away who the student was. Name, matric, email, phone, IC, passport, address and the status note are replaced or cleared, the account is turned off and its sign-ins end. Their notifications, request letters, supervisor application drafts and uploads, and files only about them are deleted. Every other text and JSON column is searched, and their matric, email, phone, IC and passport are replaced wherever they appear; their name too, but when someone else has the same name, only in rows that belong to this student or also carry one of their details. `RetentionRemoval` keeps the date, who removed, the approval reference and the removed record numbers, never names. Removed students leave the Registry; their record link answers 404 with `removed: true`. Database backups still hold the data until they are replaced, so keep backups no longer than the disposal rules allow.

## FAQ knowledge base endpoints (`/api/faq/`)

The chatbot's answers (UC28, UC29).

**Asking** (students only; lecturers and programme coordinators have no FAQ menu):

| Method | Path | Body | Returns |
| ------ | ---- | ---- | ------- |
| GET | `start/` | | topics with their questions, up to four common questions (only those a Published entry still has as its question), the contact text (the office may read it too) |
| POST | `ask/` | `{question}`, or `{entryId, questionId, token}` for a picked choice or related question | `{outcome: ANSWERED, CHOICES or NO_MATCH, answer, choices, related, contactText, mode, questionId, token}` |
| POST | `feedback/` | `{questionId, token, helpful}` | `{helpful, contactText}` (the contact text after "No") |

- At most 30 questions a minute per person (`FAQ_ASK_THROTTLE_RATE`); more get 429.
- Questions are saved with the text, outcome, entry shown, score and "Did this help?", but no name or student ID. Feedback needs the signed `token` from that answer.
- `python manage.py purge_faq_questions` deletes questions older than 12 months (`FAQ_QUESTION_RETENTION_DAYS`). Run it daily with the other scheduled commands.

**How an answer is found.**
- A keyword search (BM25) and a meaning search with `paraphrase-multilingual-MiniLM-L12-v2` (through `fastembed`, on the CPU) both run over every Published entry and its other ways of asking.
- Their rankings are merged with reciprocal rank fusion.
- The top entry's confidence decides: at least `FAQ_STRONG_MATCH` shows the answer; at least `FAQ_POSSIBLE_MATCH` offers up to three choices; anything lower is No match with the office's contact text. Both cut-offs are set from the evaluation in phase C6.
- Vectors are stored in `FaqVector`, so a restart does not work them out again.
- `python manage.py rebuild_faq_index` works them out ahead of time and drops unused ones.

**The model.**
- `pip install -r requirements.txt` brings `fastembed`.
- The first question downloads the model (about 220 MB) into `backend/faq_model_cache/`, which git ignores. The first answer then takes a few seconds; later ones take milliseconds.
- If the model can't be installed or loaded, the chatbot answers with keyword search alone. The office's `search-status/` says so.
- `FAQ_SEARCH=keywords` forces keyword search.
- Tests never download the model: they use `faq.fake_encoder.FakeEncoder`. `FAQ_REAL_MODEL_TESTS=1` also runs one check with the real model.

**Managing** (Office Staff/Admin only; `try/` shows what a student would see, with each candidate's scores, and saves nothing):

| Method | Path | Body or query | Returns |
| ------ | ---- | ------------- | ------- |
| POST | `try/` | `{question}` | the reply plus `match` (Strong, Possible, None) and the top five candidates with scores |
| GET | `search-status/` | | `{mode: hybrid or keywords, model, published, vectors}` |
| GET | `questions/` (`?only=stats` for the numbers alone) | | `{stats: {thisMonth, answeredPercent, helpfulPercent, waiting}, groups}` |
| POST | `questions/review/` | `{ids, action: add, create or dismiss, entryId, text}` | `{settled, stats}` |
| GET, PATCH | `settings/` | `{contactText, commonQuestions}` (at most four) | the settings |

**Student questions.**
- The list holds questions with No match, or marked "No", that nobody has looked at.
- Questions are grouped when they have the same content words, or are close in meaning (0.75 with the model).
- "add" puts the group's wording on an entry as another way to ask. "create" notes that an entry was made for it. "dismiss" clears it.
- The numbers count typed questions from the 1st of this month, Malaysia time.

**Measuring the chatbot** (`python manage.py evaluate_faq [--out results.json]`):
- It runs the 122 questions in `docs/faq/evaluation-set.json` through keywords only, meaning only and both combined: 82 English (paraphrases, short questions, slang and typos), 20 Malay or mixed, and 20 off-topic.
- It reports top-1 and top-3, answered right, helped (answered right, or the right entry among the choices), wrong answers, off-topic refused, and time per question.
- The cut-offs are chosen by one rule: answer as many questions right as possible, with at most 2 wrong answers and at least 90% of off-topic questions refused.
- The results of 2026-10-16 are in `docs/faq/evaluation-results.json`. Combined (0.69 / 0.42): top-1 91.2%, top-3 94.1%, answered right 64.7%, helped 89.2%, 2 wrong answers, 90% of off-topic refused, about 12 ms per question.
- Keyword search alone has its own cut-offs (`FAQ_KEYWORD_STRONG_MATCH` 0.61, `FAQ_KEYWORD_POSSIBLE_MATCH` 0.22), because it scores on another scale.
- `faq.test_evaluation` fails if keyword search drops below its level. With `FAQ_REAL_MODEL_TESTS=1` it also checks the combined search.

**AI replies** (`faq/ai.py`, off until the office turns them on in Settings):
- The search still chooses the answers. The model only writes a short reply from the top 4 published answers. Any error, slow model, spent limit or failed check gives the student the usual search answer.
- Set `OPENROUTER_API_KEY` in `backend/.env` only, never in a `VITE_` variable. `FAQ_AI_MODELS` lists the models in order and only `:free` ones are ever called. Requests refuse hosts that train on prompts.
- Not sent to the model: names, student IDs and profiles. Emails, IC, passport, phone and matric numbers typed in a question are removed first.
- **FAQ only.** The model is asked only when the search is sure the FAQ has the answer (Strong). Unsure questions keep the usual choices and no match goes to the counter, as before. A question typed exactly as the FAQ words it and a clicked question never reach the model either.
- Only a question that reads like a follow-up ("what if", "and", "it", "kalau") uses the question before it. Anything else is searched alone and sends no earlier turns, so an unrelated question can't borrow the last match.
- A reply is shown only if it names the answers it used, every link, email and sum of money in it is in those answers, and every other number is too, or is the student's own number beside one from the FAQ. The reply and each longer part of it must also come from those answers: half its words shared, or for Malay some words shared and close in meaning. Words from the student's question do not count.
- Limits: `FAQ_AI_DAILY_LIMIT` (45) and `FAQ_AI_STUDENT_DAILY_LIMIT` (10) model calls a day. The same question is reused for 24 hours at no cost. After a rate limit the AI rests for `FAQ_AI_PAUSE_SECONDS` (600).
- Tests use `faq.fake_ai.FakeAiClient` through `FAQ_AI_CLIENT` and never reach the internet.
- `python manage.py evaluate_faq_ai [--limit 40]` measures real replies on the trap questions in `docs/faq/ai-test-questions.json` plus the evaluation set. It saves after each question to `docs/faq/evaluation-ai-results.json`, stops at the free limit, and carries on from there next run.

**Reference documents** (handbooks and guides the chatbot may quote):

| Method | Path | Body | Returns |
| ------ | ---- | ---- | ------- |
| GET, POST | `documents/` | multipart `{file, title}` (PDF or Word, the File Management checks, 10 MB) | documents with status (READY or NO_TEXT), passages and archived |
| PATCH | `documents/<id>/` | `{title}` | the document |
| POST | `documents/<id>/replace/` (multipart `{file}`), `archive/`, `restore/` | | the document |
| GET | `documents/<id>/file/` | | the file as an attachment: the office always; students and coordinators only while it is ready and not archived |

- PDF text comes from PDFium, and Word text from the file's own XML. A scanned PDF has no text, so it is kept as NO_TEXT and never searched.
- Text is cut into passages of about 150 words that end at a sentence and keep their page.
- Passages are searched only when no entry matches (below `FAQ_POSSIBLE_MATCH`). The reply's outcome is then DOCUMENT, with `passage: {documentId, title, fileName, page, text}`, as long as the passage reaches `FAQ_DOCUMENT_MATCH` (meaning with the model; with keywords alone, at least two words must agree).
- The chat labels it as a passage, not a reviewed answer.

**The office's corrections.**
- `python manage.py import_faq_corrections <filled review list.xlsx>` loads the "Correct answer" column, plus "Correct question" where filled.
- Each corrected entry counts as checked and is published (`--draft` keeps it a draft).
- Blank rows are skipped, so the list can come back in parts.
| GET | `entries/` | `search`, `category` (id), `status` (PUBLISHED, DRAFT, NEEDS_CHECKING, ARCHIVED), `page`, `pageSize` | `{count, page, pageSize, statusCounts, results}`; each entry carries `askedThisMonth` and `notHelpfulThisMonth` |
| POST | `entries/` | `{question, answer, category, portalLink, altQuestions, publish}` | the entry (a draft unless `publish`) |
| GET, PATCH, DELETE | `entries/<id>/` | `{question, answer, category, portalLink, altQuestions}` | the entry with its other ways of asking, PDF text and history |
| POST | `entries/<id>/publish/`, `checked/`, `archive/`, `restore/` | | the entry |
| GET, POST | `categories/` | `{name, position}` | categories with entry counts per status |
| PATCH | `categories/<id>/` | `{name, position}` | the category |
| GET | `review-list/` (`?all=1` for every entry) | | an Excel file of the entries to check |

**Statuses.**
- Students only ever see Published entries.
- Needs checking holds imported rows that came out damaged. "Mark as checked" makes one a draft; publishing it straight away also counts as checked.
- Publishing needs a question and an answer. Archived entries can be restored as drafts.

**Answers** can use the same light formatting as letters. Links must start with `https://`, `http://`, `mailto:` or `/`, so an answer can never carry a script link.

**History.** Every change is a `FaqChange` row. Rows cannot be edited or deleted, and keep the question as text after an entry is deleted.

**Importing the office's FAQ.**
```
python manage.py import_faq            # docs/faq/faq-entries.json
python manage.py export_faq_review     # the review list for the office, as Excel
```
- Clean rows from the six category sheets are Published: 56 at the start.
- Damaged rows (37), and the 24 rows found only on the PDF's "ALL" sheet, wait as Needs checking: 61 in all. The PDF's own text is kept beside them.
- The 46 "ALL" rows that repeat a categorised question are skipped.
- Running the import again adds nothing and never overwrites the office's edits.

## File Management endpoints (`/api/documents/`)

| Method | Path | Actor |
| ------ | ---- | ----- |
| GET | `options/` | Everyone: the types they may choose, semesters, programmes and intakes; a student also gets `me` (their programme, intake and RP stage) |
| GET | `students/?search=`, `students/<matric>/` | Staff: students they may tag, and one student's header |
| GET, POST | `/` (list with `view`, `q`, `type`, `group`, `semester`, `programme`, `intake`, `student`, `uploader`, `sender`, `required`, `kind`, `from`, `to`, `archived`; multipart upload) | Everyone, by the access rules below |
| GET | `summary/` | Everyone (tab counts; a student also gets `toDo`, their open submissions) |
| GET, PATCH, DELETE | `<id>/` | View right; edit and delete by the uploader |
| GET | `<id>/download/?version=`, `<id>/preview/`, `<id>/preview/pages/<n>/` | View right |
| POST | `download-zip/` (`{ids}`) | View right on every file |
| POST | `<id>/versions/` (multipart) | The uploader |
| GET, PUT | `<id>/sharing/` | The staff member who uploaded a staff file (`audience`, `programmes`) |
| POST | `<id>/archive/` (`{reason}`), `<id>/restore/` | The programme coordinator of a student the file is about |
| GET | `history/?show=&q=` | Office Staff/Admin |
| GET, POST | `submissions/` | List: programme coordinators (their programmes) and the office. Set one up: coordinators, for the current semester (`title`, `type`, `programmes`, `stage` ALL/P1/P2, `dueAt`, `afterDue` CLOSE/ACCEPT_LATE, `lateUntil`). `newType` instead of `type` adds the coordinator's own file type on save (same name in any case reuses a type; stage follows `stage`); also on PATCH |
| GET, PATCH | `submissions/<id>/` | Detail with each student's status, time sent and how late. Change: coordinators of all its programmes; moving the due date earlier needs `confirm` when files sent on time would become late. Students who still have to send it are told about a new date |
| POST | `submissions/<id>/open/` | Coordinators: switch it on or off (`open`) |
| POST, DELETE | `submissions/<id>/extensions/`, `submissions/<id>/extensions/<matric>/` | Coordinators: one student's later due date (`matric`, `dueAt`, `reason`), or remove it |
| POST | `submissions/<id>/remind/` | Coordinators: tell students who can still send it, once a day |
| GET | `submissions/mine/` | Student: their submissions, due dates, status and the `version` and `fileName` they sent |
| POST | `submissions/<id>/send/` | Student: multipart `{file}`. The time is taken on the server. Refused when it is switched off, past its close, or no longer for this student; late files are recorded with how late |

**Who sees what.**
- The office sees every file, but only uploads, and changes only what it uploaded. Uploaders see their own. Students see only what they uploaded, and never who else can see it (`sharedWith` is empty for them).
- Staff see a student's files through real relationships, as the file's type names them: supervisors and co-supervisors (active appointments), the panel member (active panel appointment), and the programme coordinator (acting delegations included). Nobody picks this per file.
- A lecturer also reads every current file about the students of the programme set on their account, and may upload the types whose `uploaders` include `LECTURER` about them: Supporting Document since `documents.0014`, and Staff Document. Other types need the relationship the type names, so a Turnitin Report comes from the student or a supervisor, and the research reports and AI Use Declaration from the student. Adding a student to a file already uploaded follows the same check.
- Staff files (about no student) go to all lecturers and coordinators, coordinators only, or the office only, optionally narrowed to programmes. Students never see them.
- A programme coordinator archives and restores files about students in their programme. A programme that no coordinator runs (regular or acting) is covered by every coordinator for archiving.
- Archived files are seen by the office and by the coordinator of the student's programme. A file someone may not see answers 404, the same as a missing one.

**Uploads.**
- Up to 10 MB (`DOCUMENT_MAX_UPLOAD_BYTES`) and 100 an hour per person (`DOCUMENT_UPLOAD_THROTTLE_RATE`).
- PDF, Word and images for everyone; Excel and PowerPoint for staff only.
- Checks: real file signatures; no hidden inner extensions; PDFs without JavaScript, attachments or passwords and at most 500 pages (`pypdfium2`); Office files without macros, ActiveX, OLE objects or external links; images re-saved upright without hidden data (`Pillow`).
- Files are stored under `MEDIA_ROOT/documents/<year>/<month>/` with random names and are only served through the permission-checked download, as attachments.
- Previews are drawn on the server as PNG pages, because the production security policy blocks the browser's own PDF viewer.

**Versions.** An upload counts as handed in straight away. A new version keeps the older ones. Nobody accepts or returns files: the coordinator check was removed in `documents.0007` (11 November 2026).

**Automatic tags (2026-10-26).** Nobody types tags. Each file's `autoTags` are worked out when it is shown: Category (the type's group), Semester, From (`sender`: student, lecturer, coordinator or office), and each student's Programme and Intake (a staff file's chosen programmes). Each tag carries the list filter it opens. They follow a student who changes programme. Search also matches programme, intake and category words. Typed tags and their endpoints were removed in `documents.0005`.

**Document types (11 November 2026).** The list follows the faculty's research project timeline: P1 Research Report (RP1); Final Research Report, Turnitin Report and AI Use Declaration (RP2); Supporting Document (any time, kept from the panel); Staff Document. Supervisor appointment forms, evaluations and letters live in their own modules. There is no settings page: the Technical Admin adds, changes or switches off a type in Django admin (Documents > Document types), and who sees a type's files changes for the files already there too. A student's upload page shows their own RP stage first (`options.me.stage`). Migrations `documents.0008` and `0009` built the list, removed the types other modules handle with their files, and dropped required documents and the settings history. Students hand in dated work through Submissions.

**Links to submissions (13 November 2026).** For staff, a file's detail lists the `submissions` it was sent for (`id`, `title`, `dueAt`, `open`, `student`, `canOpen`); a student gets an empty list. Archiving such a file shows its student as not sent, so the archive pop-up warns first: when `open` is true the student can send again, otherwise they cannot. Restoring the file brings the entry back.

**Version sent (14 December 2026).** Each submission keeps the `version` the student sent, so a newer version sent for another submission does not change it. `documents.0013` filled older rows where only one version could be the one sent. The rest stay empty: the screen says the version is not confirmed, and Django admin (Documents > Submission entries) can filter them.

**Which date counts (14 December 2026).** An extension counts while it is later than the date for everyone (`extends`, `due_for`). The same date decides what is shown, accepted, late and reminded.

**Leaving the group (14 December 2026).** A student the submission is no longer for can still read what they sent, but cannot replace it, on the submission or on the file's own page.

**Restoring.** A student's file of a type they may have only one of is not restored while a newer one is in use (409, `already_replaced`).

**History.** The office reads the history, which keeps deleted files as text.

## Dashboard tasks from Registry, Letters, File Management and the FAQ

`accounts.dashboard_tasks.module_tasks(user, now)` returns each module's waiting work in the dashboard's task shape, and `dashboard.actions.build_dashboard_tasks` adds it to the list. Each module answers for its own work in its own `dashboard_tasks.py`:

| Role | Task | Opens |
| ---- | ---- | ----- |
| Student | One per document that is due and not sent (`submission_<id>`), with its due date | File Submission |
| Programme coordinator | RP Registration correction requests waiting (`registry_stage_corrections`) | RP Registration |
| Office Staff/Admin | Letter requests still Pending (`letters_requests`), the same number as the Requests tab | Letter requests |
| Office Staff/Admin | Student questions with no answer yet (`faq_questions`) | FAQ > Student questions |

The office's two tasks show under Needs attention as the groups Letter requests and Student questions (`dashboard/office_attention.py`).

## Portal maintenance

The technical administrator switches it in Django admin: **Portal maintenance**
(`/admin/maintenance/portalmaintenance/`). Choose Off, On now, or Planned with a
start time; add an expected end and a message if wanted. **Maintenance history**
lists every change. Office staff have no switch: it is a technical task.

While it is on, nobody can sign in or use the portal, office staff included.
Every page shows only the maintenance page, with the message and the expected
end, and checks every minute; people who were signed in stay signed in and carry
on when it ends. The API turns requests away with `503`, code
`portal_maintenance`, and a `Retry-After` header. Before a planned start,
signed-in people and the sign-in page see a warning banner. It ends only when the
technical administrator switches it off; the expected end is only shown.

| Method | Path | Who | What |
| ------ | ---- | --- | ---- |
| GET | `/api/maintenance/` | Anyone | `{status: off/planned/on, startsAt, expectedEnd, message}` |

A check in `maintenance.middleware` runs before every signed-in `/api/` request.
Requests without a token only reach public views: sign-in, the password link
views and the status check maintenance themselves, so a new public view should
call `maintenance.state.is_on()` too. Session renewal, sign-out and reading
one's own account (`GET /api/auth/me/`) stay open. The Django admin site is not
under `/api/`, so it keeps working. The state is cached, so a normal request
costs no extra query.

`python manage.py maintenance status|on|off [--message TEXT] [--hours N]` does
the same from the command line, for deploy scripts. With the in-memory
development cache, restart the server afterwards. In development the admin site
is at `http://localhost:8000/admin/`. This only works while Django runs: an
upgrade that stops the server needs a page at the web server.

## Scheduled commands

There is no background worker. These management commands are safe to run
repeatedly, so schedule them every few minutes:

| Command | What it does |
| ------- | ------------ |
| `release_announcements` | Publishes scheduled announcements that are due and expires finished ones. A lecturer's or coordinator's notice goes to the students they have now; with none left it goes back to draft and they are told. The announcement and notification list endpoints also do this on every read, so the command only matters when nobody is signed in. |
| `send_deadline_reminders --days 3` | Creates opening, approaching/one-day/due-day and extension notices for informational timelines, enabled appointment periods and eligible unfinished Marks tasks using effective personal deadlines. Linked calendar entries do not duplicate operational reminders, and students get only the dates of their own project stage. Optional emails use a durable retry queue and current audience/deadline checks. |
| `send_deadline_reminders --dry-run` | Reports pending recipient/event counts without creating notifications, run records or email deliveries. |
| `check_document_storage [--remove-orphans]` | Reports stored File Management files that are missing, and left-over files nothing refers to. With `--remove-orphans` it deletes left-overs more than an hour old. Run it weekly, or after restoring a backup. |

While portal maintenance is on, `release_announcements` and
`send_deadline_reminders` skip their run, so nobody is sent to a portal they
cannot open. Both catch up on the first run after it ends.

Each person's Settings switches decide what they get: no reminders when
"Deadline reminders" is off, and email copies of announcements and reminders
only with "Email alerts" on. Everyone an announcement is for always gets it in
the portal. Run `release_announcements` every 5 minutes and
`send_deadline_reminders` every 15 minutes.

Notifications from Letters, File Management, the Student Registry and the
appointment workflows are also emailed with "Email alerts" on (`email_notice`
in `announcements/emails.py`). An account closed in the same step gets no email.
An email that cannot be sent never stops the action or the notification. The
reason is written to the server log.

For connected periods, Office uses Dashboard → Timeline Management to configure
appointment intake, explicitly enable its date rules, link calendar events and
extend deadlines for everyone or selected eligible cases/tasks. Marks keeps its
existing period configuration/rubrics and completion-window history. Closed
semesters remain accessible for eligible selected Marks recovery; they do not
reopen calendar edits or appointment intake. An entirely past informational
spreadsheet requires warning acknowledgement and cannot publish intake rules.

The local Windows installer is `scripts/install-deadline-reminders.ps1` from the
repository root. It registers a hidden job every 15 minutes using the repository
virtual environment and backend working directory. Its default is **preview
only**, so installing it does not contact users. After approving real delivery,
run that installer with `-EnableDelivery`. Jobs use an interactive current-user
principal and run while that user is signed in. Production requires an appropriate
host scheduler/service identity; no credentials are stored by this installer.
Stdout/stderr are in `%LOCALAPPDATA%/FSKTM/deadline-reminders/`. Actual job results
and pending/retried optional email copies are inspection-only records in Django
admin (`DeadlineReminderRun`, `DeadlineEmailDelivery`). A PostgreSQL advisory lock
prevents concurrent actual runs. Delivery honours existing notification/email
preferences. Console mail backend success is not proof of SMTP delivery.

Windows Task Scheduler:

```powershell
$py = "C:\path\to\backend\.venv\Scripts\python.exe"; $manage = "C:\path\to\backend\manage.py"
schtasks /Create /TN "FSKTM release announcements" /SC MINUTE /MO 5 /TR "\"$py\" \"$manage\" release_announcements"
# From the repository root, install safe preview mode first:
./scripts/install-deadline-reminders.ps1
```

cron:

```
*/5 * * * * cd /path/to/backend && .venv/bin/python manage.py release_announcements
*/15 * * * * cd /path/to/backend && ../.venv/bin/python manage.py send_deadline_reminders --days 3
```

## Development demo logins

Demo fixtures use fictional `example.test` emails and `DEMO-*` identifiers.
They are disabled by default. To use them locally, set
`ENABLE_DEMO_ACCOUNTS=true` and all four `DEMO_*_PASSWORD` values in the
ignored `backend/.env`, then run `python manage.py seed_users` while
`DJANGO_DEBUG=True`.

The command refuses to modify data if any guard is missing. Passwords are not
stored in source or documentation. The optional `DEMO_LEGACY_EMAIL_MAP` JSON
setting can rename existing local fixtures in place so workflow and audit
foreign keys retain their user IDs.

## Password-reset email

- No Gmail credentials in `.env`: the email and reset link are printed to the `runserver` console.
- Gmail App Password set: a real email is sent via `smtp.gmail.com`.

The reset link points at `${FRONTEND_URL}/reset-password?uid=...&token=...`.

## Django admin

`http://localhost:8000/admin/` opens Django admin. Log in with the super admin
from setup step 4 to manage user accounts and appointment records.

## Notes

- Opt-in development demo accounts live in `accounts_user`.
- Panel workflow records live in the `appointments_*` tables.
- The old Node `users` table, if present in the same DB, is unused.
