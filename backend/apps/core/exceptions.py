"""Consistent API error envelope.

Every error response has the shape::

    {"error": {"code": "validation_error", "message": "...", "details": {...}}}
"""

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler


class BusinessRuleError(exceptions.APIException):
    """Raised when a request is well-formed but violates a business rule."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "business_rule_violation"
    default_detail = "The request violates a business rule."


def _first_message(detail) -> str:
    if isinstance(detail, list) and detail:
        return _first_message(detail[0])
    if isinstance(detail, dict) and detail:
        key, value = next(iter(detail.items()))
        msg = _first_message(value)
        if key in ("non_field_errors", "detail"):
            return msg
        return f"{key.replace('_', ' ').capitalize()}: {msg}"
    return str(detail)


def api_exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = exceptions.ValidationError(exc.message_dict if hasattr(exc, "message_dict") else exc.messages)
    elif isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()

    response = exception_handler(exc, context)
    if response is None:
        return None

    code = getattr(exc, "default_code", "error")
    if isinstance(exc, exceptions.ValidationError):
        code = "validation_error"
    detail = response.data
    if isinstance(exc, exceptions.ValidationError):
        details = detail
        message = _first_message(detail)
    else:
        details = None
        message = detail.get("detail", str(detail)) if isinstance(detail, dict) else str(detail)
        exc_detail = getattr(exc, "detail", None)
        if isinstance(exc_detail, exceptions.ErrorDetail) and exc_detail.code:
            code = exc_detail.code
        elif isinstance(exc_detail, dict) and isinstance(exc_detail.get("detail"), exceptions.ErrorDetail):
            code = exc_detail["detail"].code or code
    response.data = {"error": {"code": str(code), "message": str(message), "details": details}}
    return response


def error_response(message: str, code: str = "error", http_status: int = 400, details=None) -> Response:
    return Response({"error": {"code": code, "message": message, "details": details}}, status=http_status)
