"""Telling a duplicate apart from any other change the database refused."""
from psycopg2 import errorcodes


BAD_VALUES = (errorcodes.NOT_NULL_VIOLATION, errorcodes.CHECK_VIOLATION)
NOT_SAVED = "The account could not be saved. Nothing was changed. Contact the technical administrator if this continues."


def is_duplicate(exc):
    """Whether an ``IntegrityError`` means the value is already used."""
    return getattr(exc.__cause__, "pgcode", None) == errorcodes.UNIQUE_VIOLATION


def lost_race(exc):
    """Whether an ``IntegrityError`` can come from someone else's change, so
    that loading the record again and retrying helps. A missing or refused
    value is a fault in the system, and fails the same way every time."""
    return getattr(exc.__cause__, "pgcode", None) not in BAD_VALUES
