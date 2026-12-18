import re

from django.http import JsonResponse
from rest_framework.exceptions import ParseError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser


# PostgreSQL cannot store a null character or half of a surrogate pair.
UNREADABLE = re.compile("[\x00\ud800-\udfff]")
UNREADABLE_MESSAGE = "The request contains a character that cannot be read. Remove it and try again."


def unreadable(value):
    if isinstance(value, str):
        return bool(UNREADABLE.search(value))
    if isinstance(value, dict):
        return any(unreadable(key) or unreadable(item) for key, item in value.items())
    if isinstance(value, (list, tuple)):
        return any(unreadable(item) for item in value)
    return False


class ObjectParser(JSONParser):
    def parse(self, stream, media_type=None, parser_context=None):
        data = super().parse(stream, media_type, parser_context)
        if data is None:
            return {}
        if not isinstance(data, dict):
            raise ParseError("The request must be a JSON object.")
        if unreadable(data):
            raise ParseError(UNREADABLE_MESSAGE)
        return data


class TextFormParser(FormParser):
    def parse(self, stream, media_type=None, parser_context=None):
        data = super().parse(stream, media_type, parser_context)
        if unreadable(dict(data.lists())):
            raise ParseError(UNREADABLE_MESSAGE)
        return data


class UploadFormParser(MultiPartParser):
    def parse(self, stream, media_type=None, parser_context=None):
        parsed = super().parse(stream, media_type, parser_context)
        if unreadable(dict(parsed.data.lists())):
            raise ParseError(UNREADABLE_MESSAGE)
        return parsed


class ReadableAddressMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if unreadable(request.path_info):
            return JsonResponse({"detail": "Not found."}, status=404)
        if unreadable(dict(request.GET.lists())):
            return JsonResponse({"detail": UNREADABLE_MESSAGE}, status=400)
        return self.get_response(request)
