"""FAQ entries, office files, student files and submissions for the hosted UAT."""
import io
import json
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

from academics.services import current_effective_semester
from accounts.models import Student, User
from announcements.models import Notification
from appointments.models import SupervisorApplication
from documents import submissions
from documents.models import DocumentType, Submission
from documents.services import archive_document, create_document
from documents.validation import check_upload
from faq import references
from faq.entries import record
from faq.models import FaqAltQuestion, FaqCategory, FaqChange, FaqEntry, FaqSettings

HERE = Path(__file__).resolve().parent
OFFICE_FILES = HERE / "office-files"
OFFICE = "18372"
# The dates below were written for this day. They move with the day the data is loaded.
WRITTEN_ON = date(2026, 12, 28)
TODAY = timezone.localdate()


def at(month, day, hour=10, minute=0, year=2026):
    moved = datetime(year, month, day, hour, minute) + (TODAY - WRITTEN_ON)
    return moved.replace(tzinfo=timezone.get_default_timezone())


def on(*when):
    moment = at(*when)
    return patch("django.utils.timezone.now", lambda: moment)


def staff(number):
    return User.objects.get(lecturer__staff_no=number)


def student(matric):
    return Student.objects.select_related("user").get(matric_no=matric)


def pdf(title, who, sections):
    base = getSampleStyleSheet()
    centre = ParagraphStyle("c", parent=base["Normal"], alignment=TA_CENTER, fontSize=12, leading=20)
    heading = ParagraphStyle("h", parent=base["Title"], fontSize=20, leading=26)
    body = ParagraphStyle("b", parent=base["Normal"], fontSize=11, leading=17, spaceAfter=10)
    story = [Spacer(1, 150), Paragraph(title, heading), Spacer(1, 30)]
    story += [Paragraph(line, centre) for line in who]
    story.append(PageBreak())
    for name, paragraphs in sections:
        story.append(Paragraph(name, base["Heading2"]))
        story += [Paragraph(text, body) for text in paragraphs]

    def footer(canvas, doc):
        canvas.setFont("Helvetica", 8)
        canvas.drawString(60, 30, "Sample document for demonstration")
        canvas.drawRightString(A4[0] - 60, 30, f"Page {doc.page}")

    out = io.BytesIO()
    SimpleDocTemplate(out, pagesize=A4, title=title, leftMargin=60, rightMargin=60).build(
        story, onFirstPage=footer, onLaterPages=footer)
    return out.getvalue()


def checked(name, content, doc_type, is_staff):
    return check_upload(SimpleUploadedFile(name, content), doc_type=doc_type, staff=is_staff)


def details(person, supervisor=""):
    lines = [person.user.full_name, person.matric_no, person.programme.title().replace(" Of ", " of "),
             "Faculty of Computer Science and Information Technology", "Universiti Malaya"]
    return lines + ([f"Supervisor: {supervisor}"] if supervisor else [])


def load_faq(office):
    data = json.loads((HERE / "faq.json").read_text(encoding="utf-8"))
    groups = {row["name"]: FaqCategory.objects.get_or_create(name=row["name"], defaults={"position": row["position"]})[0]
              for row in data["categories"]}
    for row in data["entries"]:
        other_ways, category = row.pop("other_ways"), groups[row.pop("category")]
        entry = FaqEntry.objects.create(category=category, status=FaqEntry.Status.PUBLISHED,
                                        checked_by=office, checked_at=timezone.now(), updated_by=office, **row)
        FaqAltQuestion.objects.bulk_create(FaqAltQuestion(entry=entry, text=text, created_by=office) for text in other_ways)
        record(entry, office, FaqChange.Action.IMPORTED if entry.source_ref else FaqChange.Action.CREATED)
    chatbot = FaqSettings.load()
    chatbot.contact_text = data["settings"]["contact_text"]
    chatbot.common_questions = data["settings"]["common_questions"]
    chatbot.updated_by = office
    chatbot.save()
    for name, title in [("UM Master's Degree Rules 2024.pdf", "Universiti Malaya (Master's Degree) Rules 2024"),
                        ("Guidelines for Thesis Preparation.pdf", "Guidelines for Preparation of Research Report, Dissertation and Thesis")]:
        if not (OFFICE_FILES / name).is_file():
            continue
        content = (OFFICE_FILES / name).read_bytes()
        references.add_document(actor=office, upload=SimpleUploadedFile(name, content), title=title)


def load_files(office):
    semester = current_effective_semester()
    term = f"{semester.get_term_display()} {semester.academic_session}"
    types = {t.code: t for t in DocumentType.objects.all()}
    ai, ds, cs = (staff(n) for n in ("15329", "16068", "16807"))

    def put(actor, code, title, name, content, *people, audience="", note=""):
        doc_type, is_staff_file = types[code], not people
        return create_document(
            actor=actor, uploader_role=actor.role, doc_type=doc_type,
            checked=checked(name, content, doc_type, actor.role != User.Role.STUDENT),
            title=title, description=note, semester=semester, students=list(people),
            is_staff_file=is_staff_file, audience=audience, programmes=[])

    staff_files = []
    for i, row in enumerate(json.loads((HERE / "office-files.json").read_text())):
        if not (OFFICE_FILES / row["file"]).is_file():
            continue
        with on(11, 10 + i // 6, 9 + i % 6, 15):
            staff_files.append(put(office if row["by"] == "office" else ai, "staff-document", row["title"], row["file"],
                                   (OFFICE_FILES / row["file"]).read_bytes(), audience=row["audience"]).pk)

    # Students working on RP1: their approved title and supervisor come from their own application.
    matrics = ["26009380", "26009397", "25009414", "26009593", "26009610", "25009627", "26009806", "26009823", "25009840"]
    project = {}
    for matric in matrics:
        found = SupervisorApplication.objects.select_related("proposed_supervisor").get(student__matric_no=matric, status="APPROVED")
        project[matric] = (student(matric), found.research_title, found.research_abstract, found.proposed_supervisor)

    def proposal(matric, draft=False):
        person, title, abstract, supervisor = project[matric]
        return pdf(title, ["Research Proposal"] + details(person, supervisor.full_name), [
            ("1. Purpose", [abstract]),
            ("2. Objectives", ["1. To review earlier work on the topic.", "2. To design a method that suits the data available.",
                               "3. To evaluate the method against a clear baseline."]),
            ("3. Work plan", ["The literature review and data preparation will be completed in RP1.",
                              "The main study and the final evaluation will be completed in RP2."])])

    def report(matric, revised=False):
        person, title, abstract, supervisor = project[matric]
        sections = [
            ("Abstract", [abstract]),
            ("Chapter 1: Introduction", [
                f"This report covers the first part of the project, {title.lower()}. It explains the problem, the objectives and the scope of the study.",
                "The study focuses on one setting so that the method can be checked carefully before it is applied more widely."]),
            ("Chapter 2: Literature Review", [
                f"Earlier studies in {supervisor.lecturer.specialization.lower()} were reviewed to find suitable methods and measures.",
                "The review shows a need for a study that uses a clear baseline and reports its limits."]),
            ("Chapter 3: Methodology", [
                "Data will be collected, cleaned and split into separate sets for development and evaluation.",
                "The same measures will be used for the baseline and the proposed method so that the two can be compared fairly."]),
            ("Chapter 4: Plan for RP2", ["The main study, the evaluation and the final report will be completed in the next semester."])]
        if revised:
            sections[3][1].append("After the supervisor's comments, a section on data privacy and consent was added.")
        return pdf(title, ["P1 Research Report"] + details(person, supervisor.full_name), sections)

    def hand_in(submission, matric, content, name, *when):
        person = project[matric][0]
        with on(*when):
            submissions.send(submission, person, actor=person.user, checked=checked(name, content, submission.doc_type, False))

    def set_up(actor, *when, title, code, due, instructions, **late):
        with on(*when):
            return submissions.create(dict(
                title=title, instructions=instructions, opens_at=None, doc_type=types[code],
                programmes=[actor.lecturer.programme], stage=Submission.Stage.P1, due_at=due,
                after_due=Submission.AfterDue.ACCEPT_LATE, late_until=late.get("late_until")), actor=actor, semester=semester)

    proposals = set_up(ai, 11, 13, 10, title=f"Research Proposal, {term}", code="supporting-document",
                       due=at(12, 4, 17), instructions="Send your proposal as one PDF file. Ask your supervisor to read it first.")
    reports = {}
    for actor, minute in ((ai, 0), (ds, 20), (cs, 40)):
        reports[actor.pk] = set_up(
            actor, 11, 16, 11, minute, title=f"P1 Research Report, {term}", code="p1-research-report",
            due=at(1, 15, 17, year=2027), late_until=at(1, 22, 17, year=2027),
            instructions="Send your full P1 report as a PDF or Word file. Write your name and matric number on the cover page.")

    hand_in(proposals, "26009397", proposal("26009397"), "Nadia_Research_Proposal.pdf", 12, 2, 15, 10)
    hand_in(proposals, "26009380", proposal("26009380"), "Yap_Research_Proposal.pdf", 12, 6, 21, 35)

    ethics = [("Study", ["This form explains the study and asks for the participant's agreement."]),
              ("Consent", ["I have read the information about this study and I agree to take part.",
                           "I understand that I can stop at any time and that my name will not be published.",
                           "Name: ______________________     Signature: ______________________     Date: ______________"])]

    def supporting(matric, title, name, sections, *when, by=None, note=""):
        person, topic, _, supervisor = project[matric]
        with on(*when):
            return put(by or person.user, "supporting-document", title, name,
                       pdf(title, [topic] + details(person, supervisor.full_name), sections), person, note=note)

    old = supporting("26009806", "Participant Consent Form (first draft)", "Danial_Consent_Form_Draft.pdf", ethics[:1], 11, 18, 14)
    supporting("26009806", "Participant Consent Form", "Danial_Consent_Form.pdf", ethics, 11, 25, 11, 20)
    supporting("26009610", "Data Collection Plan", "Saraswathi_Data_Collection_Plan.pdf", [
        ("Data needed", ["Building locations and walking routes between residential colleges and study spaces."]),
        ("Collection", ["The data will be collected over two weeks and stored on a password protected drive."])], 11, 27, 16, 5)
    supporting("25009414", "Dataset Permission Request", "Rishi_Dataset_Permission_Request.pdf", [
        ("Request", ["The student asks for permission to use sorting line images for the research project only."]),
        ("Use of the data", ["The images will not be shared and will be deleted after the project is completed."])], 12, 1, 10, 40)
    supporting("26009823", "Interview Questions", "Nur_Huda_Interview_Questions.pdf", [
        ("Questions", ["1. Do you read privacy notices before you install an app?", "2. Which part of a notice is hardest to understand?",
                       "3. What would make a notice easier to read?"])], 12, 3, 9, 30)

    for matric, name, *when in (("26009380", "Yap", 12, 9, 15), ("26009593", "Irfan", 12, 10, 11), ("25009840", "Koh", 12, 11, 16)):
        supporting(matric, f"Supervisor Meeting Notes, {at(*when):%B %Y}", f"Meeting_Notes_{name}.pdf", [
            ("Discussed", ["Progress since the last meeting and the plan for the P1 report."]),
            ("Next steps", ["1. Finish the literature review.", "2. Send a draft of the methodology chapter before the next meeting."])],
            *when, by=project[matric][3], note="Notes from the monthly supervision meeting.")

    def due_report(matric):
        programme = project[matric][0].programme
        return next(reports[c.pk] for c in (ai, ds, cs) if c.lecturer.programme == programme)

    hand_in(due_report("26009380"), "26009380", report("26009380"), "Yap_P1_Research_Report.pdf", 12, 14, 10, 25)
    hand_in(due_report("26009593"), "26009593", report("26009593"), "Irfan_P1_Research_Report.pdf", 12, 16, 14, 45)
    hand_in(due_report("26009806"), "26009806", report("26009806"), "Danial_P1_Research_Report.pdf", 12, 17, 9, 50)
    hand_in(due_report("26009397"), "26009397", report("26009397"), "Nadia_P1_Research_Report.pdf", 12, 18, 20, 5)
    hand_in(due_report("26009380"), "26009380", report("26009380", True), "Yap_P1_Research_Report_v2.pdf", 12, 21, 16, 30)
    hand_in(due_report("25009627"), "25009627", report("25009627"), "Ng_P1_Research_Report.pdf", 12, 22, 11, 15)

    with on(12, 23, 10):
        submissions.give_extension(due_report("26009610"), project["26009610"][0], due_at=at(1, 29, 17, year=2027),
                                   reason="MEDICAL", actor=ds)

    # Senior students who already have their finished project files.
    finished = [
        ("25009431", "Tang", "Detecting Fake Product Reviews with Text Classification", 11, 19),
        ("25009644", "Hana", "Predicting Library Visits from Semester Calendars", 11, 20),
        ("25009857", "Vikram", "Finding Phishing Emails with Header Analysis", 11, 23),
    ]
    for matric, short, topic, month, day in finished:
        person = student(matric)
        with on(month, day, 10, 10):
            put(person.user, "final-research-report", topic, f"{short}_Final_Research_Report.pdf", pdf(
                topic, ["Final Research Report"] + details(person), [
                    ("Abstract", ["This report describes the full research project, from the problem and the method to the evaluation."]),
                    ("Chapter 1: Introduction", ["The problem, the objectives and the scope of the study are explained in this chapter."]),
                    ("Chapter 2: Literature Review", ["Earlier methods are compared and the gap in the current work is described."]),
                    ("Chapter 3: Methodology", ["The data, the steps of the study and the evaluation measures are described."]),
                    ("Chapter 4: Discussion", ["The strengths and limits of the method are discussed."]),
                    ("Chapter 5: Conclusion", ["The chapter closes the report and suggests future work."])]), person)
        with on(month, day, 10, 25):
            put(person.user, "turnitin-report", f"Turnitin Report, {person.user.full_name}", f"{short}_Turnitin_Report.pdf", pdf(
                "Turnitin Report", [topic] + details(person), [
                    ("Summary", [f"File checked: {short}_Final_Research_Report.pdf", "Overall similarity: 11%",
                                 "References and quoted text were left out of the check."])]), person)
        with on(month, day, 10, 40):
            put(person.user, "ai-use-declaration", f"AI Use Declaration, {person.user.full_name}", f"{short}_AI_Use_Declaration.pdf", pdf(
                "AI Use Declaration", [topic] + details(person), [
                    ("Declaration", ["I used an AI tool only to check grammar and spelling.",
                                     "All ideas, analysis and conclusions in the report are my own."])]), person)

    with on(11, 26, 9):
        archive_document(old, actor=cs, reason="Replaced by the final consent form.")

    Notification.objects.filter(record_type="STUDENT_DOCUMENT", record_id__in=[str(pk) for pk in staff_files]).update(is_read=True)
