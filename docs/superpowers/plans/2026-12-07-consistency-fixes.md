# Consistency fixes from Wey Cheng's review

Date: 2026-12-07. Owner: Xiang.

**Status: built 7 December 2026 on branch `Xiang-consistency-fixes`.** Checked in a real browser on a database copy: sidebar at wide and phone width, letters, and dates on 17 screens.

Wey Cheng sent 8 consistency points. All were checked against `main` on 7 December 2026. This plan covers only the parts in Xiang's modules and the shared sidebar.

## Skipped on purpose

Everything about filters, in all of Xiang's modules (Registry, Files, FAQ, Letters, Announcements):

- Keeping filters, view or page in a copied link.
- Keeping filters after Back.
- One filter bar layout, Clear filters, result counts.

Wey Cheng's own items (Calendar name, Calendar links, Panel links, Workflow links, Marks dates, his list footers) stay with him.

## Fix 1: Sidebar

**Problem**

- On a narrow screen the closed menu only slides off the screen. Tab still lands on its hidden links. The same happens on a wide screen when the menu is collapsed to width 0.
- Escape does not close the menu on a phone.
- The menu button does not tell screen readers whether the menu is open.

**Change**

| File | Change |
|---|---|
| `Sidebar.tsx` | Closed: add `inert` so nothing inside can take focus (React 19 supports it). Open on a narrow screen: focus moves to the current menu item, Escape closes the menu and focus goes back to the menu button. |
| `TopHeader.tsx` | Menu button gets `aria-expanded` and `aria-controls="portal-sidebar"`. |
| `AppLayout.tsx` | One line: passes whether the menu is open to the header. |

**Check:** at phone width with the menu closed, Tab from the top of the page never enters the menu. Open it, press Escape: it closes and focus is on the menu button. On a wide screen, collapse the menu: Tab skips it.

## Fix 2: Letters say "Issued" everywhere

**Problem:** the same letter is called two things.

| Screen | Now |
|---|---|
| Letter requests: status chip and row badge | Approved |
| Issued letters: status filter | Approved |
| Issued letters: row badge and letter view | Issued |
| Student's own letters list | Approved |
| Received appointment letters (lecturer) | Approved |

**Decision:** the status of a letter is **Issued** everywhere. "Approve" stays as the office's action: the APPROVE button, the "Approved" step in the progress tracker, and "Approved by … on …" on a decided request.

Why Issued:

- All the other statuses (Pending, Rejected, Withdrawn, Revoked) describe the letter, and only an issued letter can be revoked.
- Appointment letters are issued automatically. Nobody approves them.
- It matches the Issued letters page and the backend status.

**Change**

- `IssuedLetters.tsx`: `LETTER_STATUS_LABEL.Issued` and the Issued letters status filter option become "Issued". The badge's special `issued` case is no longer needed and is removed.
- `OfficeLetterRequests.tsx`: the status chip becomes "Issued".

**Check:** open each screen in the table above. Every issued letter says Issued.

## Fix 3: One date format

Use Wey Cheng's two shared helpers in `utils/malaysiaDateTime.ts`, already used by Marks and Academic semesters. That file is not edited.

| Kind | Helper | Looks like |
|---|---|---|
| Date | `formatMalaysiaDate` | 07 Dec 2026 |
| Date and time | `formatMalaysiaDateTimeCompact` | 07 Dec 2026, 08:53 pm |

**Change**

| Where | Shows now | Change |
|---|---|---|
| `utils/documentDisplay.ts` `historyTime`: Files history, file page, FAQ, Student Record, Lecturers, staff accounts, Programme rules, Submissions, "due …" lines | 7 Dec 2026, 20:53 | Use the date and time helper |
| `utils/announcementSchedule.ts` `formatScheduleMoment`: Announcements | 07 Dec 2026, 8:53 pm | Use the date and time helper |
| `utils/dateFields.ts` `dateLabel`: the date picker box | 7 Dec 2026 | Two-digit day, 07 Dec 2026. Date pickers on Wey Cheng's screens change too. |
| `DataRetention.tsx` | 7 Dec 2026 | `formatMalaysiaDate` |
| `StudentRecordPage.tsx`: Senate decision | 7 December 2026 | `formatMalaysiaDate` |
| `StudentProgressParts.tsx` `dateText` | 07 Dec 2026 in the computer's own time zone | `formatMalaysiaDate`, so it is Malaysia time |
| `utils/notificationList.ts` `receivedMoment`: notification page | 07 Dec 2026, 8:53 pm | 07 Dec 2026, 08:53 pm |
| `StudentMyRecords.tsx`: notifications on My profile | 07 Dec 2026, 08:53 PM | 07 Dec 2026, 08:53 pm |
| `backend/documents/submissions.py` `due_text`: "Opens …" on File Submission and its messages | 16 Nov 2026, 8:00 AM | 16 Nov 2026, 08:00 am |

**Kept on purpose**

- Letter documents and emails keep "07 December 2026", the usual style for a formal letter.
- The maintenance banner keeps "Mon 7 Dec, 9:00 pm", because it is part of a sentence.
- The time picker keeps "8:53 PM".
- Deadline reminder announcements keep their own wording, such as "due by 15 January 2027", inside the announcement text.
- ZIP file names are unchanged.

**Check:** Files history, a file page, FAQ, Student Record, Announcements (scheduled and sent), Data retention and a date picker all show the formats above.

## Branch and order

1. New branch `Xiang-consistency-fixes` from `Xiang-data-retention`, because Fix 3 touches `DataRetention.tsx`, which exists only there.
2. First commit: the Needs a decision warning wording and the Intake label, done on 7 December and not yet committed.
3. One commit per fix: sidebar, letters, dates.
4. Update the tests that pin the old text: `dateFields`, `announcementSchedule`, `announcementList`, `notificationList`, `submissions`, `AnnouncementPage`, `NotificationPage`, and any letters test that expects "Approved".
5. Run the type check and every test for the touched files, then check in a real browser on a database copy (servers 3200/8200).
6. Open the PR after `Xiang-data-retention` is merged.
