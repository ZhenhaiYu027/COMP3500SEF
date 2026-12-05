"""Uniform API errors.

The database layer's human messages are partly stored with a legacy encoding.
The API therefore keys user-facing text off stable error codes instead of
relaying those strings.
"""

from __future__ import annotations

from typing import Any


MESSAGES = {
    "INVALID_CREDENTIALS": "Incorrect account or password.",
    "WRONG_ROLE": "Incorrect account or password.",
    "ACCOUNT_LOCKED": "Too many failed sign-ins. The account is temporarily locked.",
    "ACCOUNT_DISABLED": "This account has been disabled.",
    "MFA_INVALID": "Incorrect verification code.",
    "MFA_EXPIRED": "The verification code has expired. Please sign in again.",
    "ELECTION_NOT_FOUND": "Election not found.",
    "ELECTION_NOT_OPEN": "This election is not open for voting.",
    "ALREADY_VOTED": "You have already voted in this election.",
    "INCOMPLETE_BALLOT": "Choose an option or abstain for every contest.",
    "INVALID_OPTION": "The ballot contains an invalid option.",
    "INVALID_BALLOT": "The ballot format is invalid.",
    "BALLOT_EMPTY": "This election has no ballot configured yet.",
    "IDEMPOTENCY_KEY_REQUIRED": "The request is missing an idempotency key.",
    "IDEMPOTENCY_CONFLICT": "This idempotency key was already used with different choices.",
    "RESULTS_NOT_PUBLISHED": "Results for this election have not been published yet.",
    "RESULTS_NOT_AVAILABLE": "No results are available for this election yet.",
    "ELECTION_NOT_CLOSED": "Voting has not closed, so results cannot be published.",
    "ALREADY_PUBLISHED": "Results for this election have already been published.",
    "CONFIG_LOCKED": "The ballot configuration is locked because voting has started.",
    "CONFIG_EMPTY": "Add at least one contest and option before opening voting.",
    "ELECTION_STATE": "That status change is not allowed.",
    "VALIDATION_ERROR": "Please complete all required fields correctly.",
    "INVALID_DATE_RANGE": "The end time must be later than the start time.",
    "ACCOUNT_EXISTS": "That student ID or username is already registered.",
    "DUPLICATE": "That item already exists.",
    "NOT_FOUND": "The requested item was not found.",
    "UNAUTHENTICATED": "Please sign in to continue.",
    "FORBIDDEN": "You do not have access to this resource.",
}


class ApiError(Exception):
    def __init__(self, message: str, code: str = "ERROR", status: int = 400, details: Any = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.details = details


def fail(message: str, code: str, status: int = 400, details: Any = None) -> None:
    raise ApiError(message, code, status, details)


def from_db(error: dict[str, Any] | None) -> ApiError:
    if not error:
        return ApiError("The request could not be completed.", "ERROR", 400)
    code = error.get("code") or "ERROR"
    status = int(error.get("status") or 400)
    message = MESSAGES.get(code)
    if not message:
        # Some database errors (CONFIG_LOCKED etc.) are already English enough.
        raw = str(error.get("message") or "").strip()
        message = raw if all(ord(ch) < 128 for ch in raw) else "The request could not be completed."
    return ApiError(message, code, status, error.get("details"))
