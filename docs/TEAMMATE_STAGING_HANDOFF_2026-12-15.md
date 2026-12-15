# Third integrated audit · Teammate handoff · 15 December 2026

**Please start with Registry B05, B06 and B08 together, then Letters B07.** Treat these four as staging blockers. Follow with Announcements B09 and Documents B10.

The third audit reproduced these cases in isolated tests against integrated commit `78e5cf61`. This supplements the [previous handoff](TEAMMATE_STAGING_HANDOFF_2026-12-13.md). B07 covers a remaining H06 failure case. The earlier concurrency tests still passed. These findings describe reproducible behaviour, not counts of affected live records.

Please own the changes in Registry, Letters, Announcements and Documents. I’ll verify the effects on Dashboard, Timeline, Supervisor and Panel Appointments, Marks and Workflow Tracking after integration. Flag any shared API change before merging.

## Registry

### B05 · Critical · Semester activation can leave conflicting statuses

- **Reproduce** — Before activation, give an Active student a LEAVE row in the incoming semester and a Deferred student a STUDIED row there. Activate the semester. Both students retain their old account statuses.
- **Fix** — Review `backend/accounts/semester_rules.py` in `end_leaves` and `move_everyone_on`. Include existing semester rows in the transition checks. Apply the authorised leave or return through the normal lifecycle logic. If a row cannot authorise the change, block activation with an actionable conflict. Preserve the recorded outcome.
- **Verify** — Check both directions, a normal rollover and a repeated run. Verify audit history, marking holds and resumptions. A failed transition must leave no partial activation or premature RP2 release.

### B06 · Critical · Leave can overwrite non-registration

- **Reproduce** — Set the current semester to NOT_REGISTERED. Run LEAVE followed by END_LEAVE. The semester becomes STUDIED without a registration correction.
- **Fix** — Check `backend/accounts/registry_actions.py` and shared leave validation. Reject the invalid transition before changing student status, semester records or tasks. Require an explicit Registry correction first.
- **Verify** — The rejected action preserves NOT_REGISTERED and appointment ineligibility. A valid STUDIED → LEAVE → STUDIED cycle still works. Check other entry points that use the same lifecycle service.

### B08 · High · Reinstatement can strand a student on leave

- **Reproduce** — Defer a student, terminate their candidature, then REINSTATE in the same semester. Account status becomes Active while the semester stays LEAVE. END_LEAVE returns HTTP 409.
- **Fix** — In `backend/accounts/registry_actions.py` and `participant_lifecycle.py`, reconcile reinstatement with the semester outcome in one transaction. Preserve Deferred for continuing leave or require an explicit authorised return. Confirm the intended policy with Registry before choosing a default.
- **Verify** — A continuing leave can subsequently end. A valid return produces consistent eligibility. Reinstatement must not reopen ended appointments or restore retired evaluators.

## Letters

### B07 · Critical · An ended appointment can retain an issued letter

- **Reproduce** — Issue a letter, then simulate a failure in `letters.appointment_letters.send_notice` during revocation. End the appointment. The appointment stays ended, the letter remains Issued and the missing-letter register does not flag it. Repeat for primary supervisor, supporting supervisor and Panel.
- **Fix** — Review `revoke_after_end`, `revoke_appointment_letter` and `missing_appointment_letters` in `backend/letters/appointment_letters.py`. Persist revocation independently of notification delivery. Make failed delivery visible and safe to retry. Detect existing issued letters linked to ended appointments and provide a recovery path.
- **Verify** — With notification failure injected, the letter is revoked and cannot be used as current. Retrying creates no duplicate revocation or notice. Rerun `appointments.letter_race_acceptance` as well.

## Announcements

### B09 · Medium–high · Scheduled publication skips eligibility checks

- **Reproduce** — Schedule a lecturer notice, then disable the sender before publication. Separately schedule a coordinator notice and remove all eligible recipients. Run the scheduled publisher. Both notices can become published.
- **Fix** — Recheck sender eligibility and current audience at dispatch. Return invalid notices to Draft, record why and notify the sender through the existing failure path. See `backend/announcements/views.py` and `test_sender_scope.py`.
- **Verify** — Neither invalid case delivers to students. A valid scheduled notice reaches only the current audience once, including after a worker retry.

## Documents

### B10 · Medium · Late submissions can reopen silently

- **Reproduce** — After the deadline, change only `afterDue` from CLOSE to ACCEPT_LATE with a valid late window. An affected student can submit successfully (HTTP 201) without receiving a reopening notice.
- **Fix** — In `backend/documents/submissions.py`, compare each recipient’s effective access before and after the edit, including extensions and late windows. Notify students whose ability to submit changed.
- **Verify** — Test reopening, closing again, an unaffected student with an extension and an identical repeat save. Expect one notice per actual change and none for unchanged access.

## Before handing back

1. Add regression tests for each reproduction and run the affected suites on a fresh migrated test database. Keep existing concurrency and rollback coverage.
2. Share the commit IDs, test results, any migration or repair steps and unresolved policy decisions. Report existing inconsistent rows separately before correcting data.
3. Together, rerun semester activation, leave and reinstatement through appointment eligibility, Marks, reconciliation, letters and exports. Confirm the integrated results before deciding on staging.
