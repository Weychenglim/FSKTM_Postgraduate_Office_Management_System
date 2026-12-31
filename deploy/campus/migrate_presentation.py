"""Apply the RP1 presentation data on an already provisioned local Campus server."""
import argparse
from decimal import Decimal

STUDENT_EMAIL = "nur.roslan12@siswa.um.edu.my"
REASON = "Prepare the Campus RP1 presentation."
TARGET = Decimal("100.00")
RUBRICS = (
    (
        "rp1-supervisor-test", "RP1 Supervisor Progress Assessment", "SUPERVISOR",
        "Assesses the student's research planning, progress, independence, and response to supervision feedback.",
        (
            ("planning", "Research planning", "Sets clear objectives and realistic milestones.", 25),
            ("progress", "Research progress", "Completes agreed work and provides evidence of progress.", 35),
            ("independence", "Research independence", "Takes initiative and works through research problems.", 20),
            ("feedback", "Response to feedback", "Applies feedback and explains revisions.", 20),
        ),
    ),
    (
        "rp1-panel-test", "RP1 Panel Proposal Assessment", "PANEL",
        "Assesses the research proposal and how well the student explains and defends it.",
        (
            ("problem", "Research problem and objectives", "Defines a clear research problem and objectives.", 25),
            ("literature", "Literature review", "Synthesizes relevant work and identifies a research gap.", 20),
            ("methodology", "Methodology and feasibility", "Justifies the method, scope, and evaluation plan.", 35),
            ("defence", "Presentation and defence", "Communicates the proposal clearly and answers questions.", 20),
        ),
    ),
)


def prepare_registration(student, semester):
    from accounts.authorization import programme_coordinators
    from accounts.models import ProjectRegistration
    from accounts.project_stages import change_stages, project_stages, shown

    stage = ProjectRegistration.Stage.P1
    answer = project_stages(semester, [student.pk])[student.pk]
    registered = ProjectRegistration.objects.filter(
        student=student, academic_semester=semester, stage=stage,
        status=ProjectRegistration.Status.CONFIRMED,
    ).exists()
    if registered and answer.stage == stage:
        return "already confirmed"
    coordinator = programme_coordinators(student.programme).order_by("pk").first()
    if coordinator is None:
        raise ValueError("The presentation student's programme needs an active coordinator.")
    change_stages(
        semester, [(student.matric_no, shown(answer))], choice=stage,
        reason="OTHER", actor=coordinator,
    )
    if project_stages(semester, [student.pk])[student.pk].stage != stage:
        raise ValueError("The student could not be made eligible for RP1 in the active semester.")
    return "confirmed"


def prepare_requirement(office):
    from appointments.models import SupervisorDocumentRequirement
    from appointments.supervisor_documents import (
        create_requirement, document_setup_status, set_document_setup, update_requirement,
    )

    requirement = SupervisorDocumentRequirement.objects.filter(code="research-proposal").first()
    if requirement and requirement.is_required and requirement.is_active and requirement.label == "Research Proposal":
        return "already required"
    if document_setup_status()["noDocumentsRequired"]:
        set_document_setup(actor=office, no_documents_required=False, reason=REASON)
    values = {"label": "Research Proposal", "is_active": True, "is_required": True}
    if requirement:
        update_requirement(requirement, actor=office, values=values, reason=REASON)
        return "updated"
    create_requirement(actor=office, values={
        **values, "description": "Upload your current research proposal.", "display_order": 1,
    })
    return "created"


def prepare_rubric(office, family_code, name, role, description, components):
    from marks.models import Rubric
    from marks.services import create_rubric, create_rubric_component

    rubric = Rubric.objects.filter(family_code__iexact=family_code).order_by("-version").first()
    if rubric:
        if (rubric.is_active and not rubric.is_archived and rubric.is_ready
                and rubric.allowed_evaluator_roles == [role] and rubric.target_mark == TARGET):
            return "already ready"
        raise ValueError(f"Review the existing {family_code} family in Marks before migrating.")
    rubric = create_rubric(
        actor=office, family_code=family_code, name=name, description=description,
        target_mark=TARGET, allowed_evaluator_roles=[role],
    )
    for order, (code, title, detail, marks) in enumerate(components, start=1):
        create_rubric_component(rubric=rubric, actor=office, values={
            "code": code, "name": title, "description": detail,
            "max_marks": Decimal(marks), "display_order": order,
        })
    if not rubric.is_ready:
        raise ValueError(f"{family_code} components must total {TARGET}.")
    return "created and ready"


def migrate(*, dry_run=False, student_email=STUDENT_EMAIL):
    from django.db import transaction

    from accounts.models import Student, User
    from accounts.project_stages import current_semester

    with transaction.atomic():
        student = Student.objects.filter(user__email__iexact=student_email, user__is_active=True).get()
        office = User.objects.filter(role=User.Role.OFFICE_ADMIN, is_active=True).order_by("pk").first()
        semester = current_semester()
        if office is None or semester is None:
            raise ValueError("Start Campus and make sure an office account and current semester are active.")
        results = [
            (f"RP1 registration ({semester.label})", prepare_registration(student, semester)),
            ("Research Proposal", prepare_requirement(office)),
        ]
        for spec in RUBRICS:
            results.append((spec[1], prepare_rubric(office, *spec)))
        if dry_run:
            transaction.set_rollback(True)
    return results


def main():
    from campus import configure

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Verify the changes and roll them back.")
    args = parser.parse_args()
    configure()
    from django.core.exceptions import ObjectDoesNotExist, ValidationError

    from accounts.project_stages import StageConflict
    from marks.services import MarksStateConflict

    try:
        results = migrate(dry_run=args.dry_run)
    except ObjectDoesNotExist:
        parser.exit(1, "Campus presentation migration stopped. The seeded student account is missing.\n")
    except (ValueError, ValidationError, StageConflict, MarksStateConflict) as exc:
        parser.exit(1, f"Campus presentation migration rolled back. {exc}\n")
    for item, outcome in results:
        print(f"{item} - {outcome}")
    print("Dry run complete. Changes rolled back." if args.dry_run else "Campus presentation data is ready.")


if __name__ == "__main__":
    main()
