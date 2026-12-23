"""Filter only the actions already visible to the authenticated user."""
from collections import Counter

from rest_framework import serializers


class ActionQuery(serializers.Serializer):
    page = serializers.IntegerField(required=False, min_value=1)
    pageSize = serializers.IntegerField(required=False, min_value=1, max_value=50)
    search = serializers.CharField(required=False, max_length=150, allow_blank=True)
    category = serializers.CharField(required=False, max_length=100)
    group = serializers.ChoiceField(required=False, choices=("all", "action", "waiting", "upcoming"))
    state = serializers.ChoiceField(required=False, choices=("OVERDUE", "DUE_TODAY", "UPCOMING", "PENDING"))
    sort = serializers.ChoiceField(required=False, choices=("priority", "oldest", "deadline"))


CATEGORIES = {
    "CO_SUPERVISOR_NOMINATION": "Co-supervisor nominations",
    "RESEARCH_AMENDMENT": "Research amendments",
    "TIMELINE_ENTRY": "Academic deadlines",
    "RECONCILIATION_ISSUE": "Reconciliation",
    "LECTURER_CAPACITY": "Lecturer capacity",
}


def _group(task, student):
    if task.get("waitingForOthers") or (student and task.get("waitingOn")):
        return "waiting"
    if task.get("recordType") == "TIMELINE_ENTRY" and task.get("deadlineState") == "UPCOMING":
        return "upcoming"
    return "action"


def action_page(tasks, params, *, student):
    counts = Counter()
    categories = set()
    matches = []
    search = params.get("search", "").casefold()
    for task in tasks:
        group = _group(task, student)
        category = CATEGORIES.get(task.get("recordType"), task["target"])
        categories.add(category)
        if params.get("category", category) != category:
            continue
        state = task.get("deadlineState")
        if state in (None, "NO_DEADLINE"):
            state = "PENDING"
        if params.get("state", state) != state:
            continue
        if search and search not in " ".join([task["name"], task.get("context") or "", category]).casefold():
            continue
        counts[group] += 1
        if params.get("group", "all") in ("all", group):
            matches.append(task)

    # Stable sorting preserves the feed's priority order for ties.
    if params.get("sort") == "oldest":
        matches.sort(key=lambda t: (
            t.get("waitingDays") is None,
            -(t.get("waitingDays") or 0),
            str(t.get("waitingSince") or ""),
        ))
    elif params.get("sort") == "deadline":
        matches.sort(key=lambda t: (not t.get("dueAt"), str(t.get("dueAt") or "")))
    else:
        matches.sort(key=lambda t: _priority(t, student))

    size = params.get("pageSize", 10)
    page = min(params.get("page", 1), max(1, (len(matches) + size - 1) // size))
    return {
        "tasks": matches[(page - 1) * size:page * size],
        "total": len(matches), "page": page, "pageSize": size,
        "counts": {"all": sum(counts.values()), **counts}, "categories": sorted(categories),
    }


def _priority(task, student):
    # Keep the original overdue / due today order within assigned work.
    group = _group(task, student)
    if group == "upcoming":
        return 4
    if group == "waiting":
        return 3
    if task.get("deadlineState") in ("OVERDUE", "DUE_TODAY"):
        return 0
    return 2 if task.get("deadlineState") == "UPCOMING" else 1
