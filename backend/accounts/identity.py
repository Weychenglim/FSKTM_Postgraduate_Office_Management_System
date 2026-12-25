"""A student's identity document: an NRIC or a passport number, never both."""
import re

from rest_framework import serializers

NRIC = "NRIC"
PASSPORT = "PASSPORT"
IDENTITY_TYPES = (NRIC, PASSPORT)
MAX_ADDRESS_LENGTH = 2000

_NRIC_SHAPE = re.compile(r"^[0-9]{6}-?[0-9]{2}-?[0-9]{4}$")
_PASSPORT_SHAPE = re.compile(r"^[A-Z0-9]{5,20}$")


def _compact(value):
    return re.sub(r"\s+", "", value or "")


def identity_of(registry):
    """``(type, number)`` on a registry row; the NRIC comes first."""
    if registry is None:
        return "", ""
    if registry.ic_number:
        return NRIC, registry.ic_number
    if registry.passport_number:
        return PASSPORT, registry.passport_number
    return "", ""


def identity_problem(kind, number):
    """What is wrong with a number, without repeating the number itself."""
    text = _compact(number)
    if kind == NRIC and not _NRIC_SHAPE.match(text):
        return "NRIC must have 12 digits, for example 990101-14-5678."
    if kind == PASSPORT and not (_PASSPORT_SHAPE.match(text.upper()) and any(c.isdigit() for c in text)):
        return "Passport number must be 5 to 20 letters and digits."
    return None


def tidy_identity(kind, number):
    text = _compact(number).upper()
    if kind == NRIC:
        digits = text.replace("-", "")
        return f"{digits[:6]}-{digits[6:8]}-{digits[8:]}"
    return text


def identity_columns(kind, number):
    """The registry values for one identity; the other document is cleared."""
    return {
        "ic_number": number if kind == NRIC else "",
        "passport_number": number if kind == PASSPORT else "",
    }


def check_identity(attrs):
    """Check and tidy ``identityType`` and ``identityNumber``, which are only
    ever changed together. Both blank clears the identity."""
    if "identityType" not in attrs and "identityNumber" not in attrs:
        return attrs
    kind = attrs.get("identityType", "")
    number = attrs.get("identityNumber", "").strip()
    if not kind and number:
        raise serializers.ValidationError({"identityType": ["Choose the identity type."]})
    if kind and not number:
        raise serializers.ValidationError({"identityNumber": ["Enter the identity number."]})
    problem = identity_problem(kind, number)
    if problem:
        raise serializers.ValidationError({"identityNumber": [problem]})
    if "identityType" not in attrs or "identityNumber" not in attrs:
        raise serializers.ValidationError({"identityType": ["Give the identity type and number together."]})
    return {**attrs, "identityNumber": tidy_identity(kind, number) if kind else ""}


def personal_columns(data):
    """Registry values for whichever identity and address details were sent."""
    columns = {}
    if "identityType" in data:
        columns.update(identity_columns(data["identityType"], data["identityNumber"]))
    if "address" in data:
        columns["address"] = data["address"]
    return columns
