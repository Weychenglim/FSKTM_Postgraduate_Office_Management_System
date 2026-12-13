"""Django admin for the custom user + role profiles: a technical maintenance
screen. Office staff manage students in the portal; Technical Administrator
accounts are maintenance-only and never hold a portal profile.

A User is edited together with its one matching profile (Student / Office staff /
Lecturer) via inlines. A Lecturer's overlapping specializations (Coordinator /
Supervisor / Panel) are managed on the dedicated Lecturer admin page.
"""
from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.admin.utils import unquote
from django.core.exceptions import PermissionDenied

from .forms import UserCreationForm, UserChangeForm
from .models import (
    AccountChange,
    Coordinator,
    CoordinatorDelegation,
    Lecturer,
    OfficeStaff,
    Panel,
    ParticipantLifecycleAudit,
    Student,
    StudentRegistry,
    Supervisor,
    User,
)


class ProfileOwnerAdmin(admin.ModelAdmin):
    """An existing profile keeps its owner, which is also its primary key."""

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        return (*fields, "user") if obj is not None else fields

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        if request.method == "POST" and object_id is not None and "user" in request.POST:
            obj = self.get_object(request, unquote(object_id))
            if obj is not None and any(
                owner != str(obj.user_id) for owner in request.POST.getlist("user")
            ):
                raise PermissionDenied("An existing profile cannot be reassigned to another user.")
        return super().changeform_view(request, object_id, form_url, extra_context)


# Profile inlines shown on the User page


class StudentInline(admin.StackedInline):
    model = Student
    fk_name = "user"
    extra = 0
    verbose_name_plural = "Student profile"
    readonly_fields = ("status", "status_changed_at", "status_changed_by", "status_reason")

    def get_readonly_fields(self, request, obj=None):
        from appointments.models import StudentResearchProfile
        fields = super().get_readonly_fields(request, obj)
        if obj and StudentResearchProfile.objects.filter(student_id=obj.pk).exists():
            return (*fields, "programme")
        return fields


class OfficeStaffInline(admin.StackedInline):
    model = OfficeStaff
    extra = 0
    verbose_name_plural = "Office staff profile"


class LecturerInline(admin.StackedInline):
    model = Lecturer
    fk_name = "user"
    extra = 0
    verbose_name_plural = "Lecturer profile"
    readonly_fields = (
        "lifecycle_status",
        "lifecycle_changed_at",
        "lifecycle_changed_by",
        "lifecycle_reason",
    )


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    add_form = UserCreationForm
    form = UserChangeForm
    model = User
    inlines = [StudentInline, OfficeStaffInline, LecturerInline]

    list_display = ("email", "full_name", "role", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")
    search_fields = (
        "email",
        "full_name",
        "student__matric_no",
        "office_staff__staff_no",
        "lecturer__staff_no",
    )
    ordering = ("full_name",)
    filter_horizontal = ("groups", "user_permissions")
    readonly_fields = ("last_login", "date_joined")

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Profile", {"fields": ("full_name", "role", "phone", "must_change_password")}),
        (
            "Permissions",
            {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")},
        ),
        ("Important dates", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": ("email", "full_name", "role", "phone", "password1", "password2"),
            },
        ),
    )

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if not request.user.is_superuser:
            # Only a Technical Administrator may change roles or privileges.
            fields = (*fields, "role", "is_staff", "is_superuser", "groups", "user_permissions")
        return fields

    def get_inline_instances(self, request, obj=None):
        # Profiles can only attach to a saved user, so hide inlines on the add
        # page, and a Technical Administrator never has a portal profile.
        if obj is None or obj.is_technical_admin:
            return []
        return super().get_inline_instances(request, obj)


# Lecturer specialization inlines (managed on the Lecturer page)


class CoordinatorInline(admin.StackedInline):
    model = Coordinator
    extra = 0


class SupervisorInline(admin.StackedInline):
    model = Supervisor
    extra = 0


class PanelInline(admin.StackedInline):
    model = Panel
    extra = 0


@admin.register(Lecturer)
class LecturerAdmin(ProfileOwnerAdmin):
    inlines = [CoordinatorInline, SupervisorInline, PanelInline]
    list_display = (
        "staff_no",
        "full_name",
        "department",
        "lifecycle_status",
        "is_coordinator",
        "is_supervisor",
        "is_panel",
    )
    search_fields = ("staff_no", "user__full_name", "user__email")
    list_filter = ("lifecycle_status",)
    readonly_fields = (
        "lifecycle_status",
        "lifecycle_changed_at",
        "lifecycle_changed_by",
        "lifecycle_reason",
    )

    @admin.display(description="Name")
    def full_name(self, obj):
        return obj.user.full_name

    @admin.display(boolean=True, description="Coordinator")
    def is_coordinator(self, obj):
        return Coordinator.objects.filter(pk=obj.pk).exists()

    @admin.display(boolean=True, description="Supervisor")
    def is_supervisor(self, obj):
        return Supervisor.objects.filter(pk=obj.pk).exists()

    @admin.display(boolean=True, description="Panel")
    def is_panel(self, obj):
        return Panel.objects.filter(pk=obj.pk).exists()


class StudentRegistryInline(admin.StackedInline):
    model = StudentRegistry
    extra = 0
    verbose_name_plural = "Registry details"


@admin.register(Student)
class StudentAdmin(ProfileOwnerAdmin):
    inlines = [StudentRegistryInline]
    list_display = ("matric_no", "full_name", "programme", "status", "has_registry")
    list_filter = ("status",)
    search_fields = ("matric_no", "user__full_name", "user__email")
    readonly_fields = (
        "status",
        "status_changed_at",
        "status_changed_by",
        "status_reason",
    )

    @admin.display(description="Name")
    def full_name(self, obj):
        return obj.user.full_name

    def get_readonly_fields(self, request, obj=None):
        from appointments.models import StudentResearchProfile
        fields = super().get_readonly_fields(request, obj)
        if obj and StudentResearchProfile.objects.filter(student_id=obj.pk).exists():
            return (*fields, "programme")
        return fields

    @admin.display(boolean=True, description="Registry details")
    def has_registry(self, obj):
        return StudentRegistry.objects.filter(pk=obj.pk).exists()


@admin.register(OfficeStaff)
class OfficeStaffAdmin(ProfileOwnerAdmin):
    list_display = ("staff_no", "full_name", "department", "position")
    search_fields = ("staff_no", "user__full_name", "user__email")

    @admin.display(description="Name")
    def full_name(self, obj):
        return obj.user.full_name


@admin.register(ParticipantLifecycleAudit)
class ParticipantLifecycleAuditAdmin(admin.ModelAdmin):
    list_display = (
        "created_at",
        "participant",
        "previous_status",
        "new_status",
        "actor",
    )
    list_filter = ("new_status", "created_at")
    search_fields = (
        "student__matric_no",
        "student__user__full_name",
        "lecturer__staff_no",
        "lecturer__user__full_name",
        "reason",
    )
    readonly_fields = (
        "student",
        "lecturer",
        "actor",
        "previous_status",
        "new_status",
        "reason",
        "affected_records",
        "created_at",
    )

    @admin.display(description="Participant")
    def participant(self, obj):
        return obj.student or obj.lecturer

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return bool(obj)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CoordinatorDelegation)
class CoordinatorDelegationAdmin(admin.ModelAdmin):
    list_display = ('programme', 'coordinator', 'starts_on', 'ends_on', 'granted_by', 'revoked_at')
    readonly_fields = tuple(field.name for field in CoordinatorDelegation._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False



@admin.register(AccountChange)
class AccountChangeAdmin(admin.ModelAdmin):
    list_display = ("created_at", "account_name", "action", "actor_name")
    list_filter = ("action", "created_at")
    search_fields = ("account_name", "account_email", "actor_name")
    readonly_fields = tuple(field.name for field in AccountChange._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
