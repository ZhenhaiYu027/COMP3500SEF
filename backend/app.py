"""EMVS member-6 REST API.

Run:
    python app.py

This service is intentionally independent of where the static frontend is
hosted.  The GitHub Pages build reaches it through a public HTTPS tunnel; the
frontend passes that URL as ?api=https://<tunnel>/api and stores it locally.
"""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timezone
from fnmatch import fnmatch
from functools import wraps
from typing import Any, Callable, TypeVar

from flask import Flask, g, jsonify, request
from werkzeug.exceptions import HTTPException

import config
import store
from api_errors import ApiError, from_db

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 128 * 1024
app.config["JSON_SORT_KEYS"] = False
store.bootstrap()

F = TypeVar("F", bound=Callable[..., Any])


# ---------------------------------------------------------------------------
# helpers


def iso_z(moment: datetime | None = None) -> str:
    value = moment or datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def client_ip() -> str:
    if config.TRUST_PROXY:
        forwarded = request.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",", 1)[0].strip()[:64] or "unknown"
    return (request.remote_addr or "unknown")[:64]


def json_body() -> dict[str, Any]:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise ApiError("The request body must be a JSON object.", "INVALID_REQUEST", 400)
    return payload


def _bearer_token() -> str:
    header = request.headers.get("Authorization", "")
    if not header.lower().startswith("bearer "):
        raise ApiError("Please sign in to continue.", "UNAUTHENTICATED", 401)
    return header[7:].strip()


def authenticate_request(role: str | None = None) -> dict[str, Any]:
    token = _bearer_token()
    user = store.resolve_token(token)
    if user is None:
        raise ApiError("Your session has expired. Please sign in again.", "UNAUTHENTICATED", 401)
    if role and user.get("role") != role:
        raise ApiError("You do not have access to this resource.", "FORBIDDEN", 403)
    g.user = user
    g.token = token
    return user


def require(role: str | None = None):
    def decorator(view: F) -> F:
        @wraps(view)
        def wrapped(*args: Any, **kwargs: Any):
            authenticate_request(role)
            return view(*args, **kwargs)

        return wrapped  # type: ignore[return-value]

    return decorator


def error_response(error: ApiError):
    payload = {
        "error": {
            "code": error.code,
            "message": error.message,
            "details": error.details,
            "request_id": getattr(g, "request_id", None),
        }
    }
    response = jsonify(payload)
    response.status_code = error.status
    return response


# ---------------------------------------------------------------------------
# CORS and request lifecycle


def _allowed_origin(origin: str | None) -> str | None:
    if not origin:
        return None
    for pattern in config.CORS_ORIGINS:
        if pattern == "*" or pattern == origin or fnmatch(origin, pattern):
            return "*" if pattern == "*" else origin
    return None


def _add_cors(response):
    origin = request.headers.get("Origin")
    allowed = _allowed_origin(origin)
    if allowed:
        response.headers["Access-Control-Allow-Origin"] = allowed
        if allowed != "*":
            response.headers.add("Vary", "Origin")
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = (
        "Content-Type, Authorization, Idempotency-Key, X-Requested-With"
    )
    response.headers["Access-Control-Expose-Headers"] = "X-Request-ID"
    response.headers["Access-Control-Max-Age"] = "600"
    if request.headers.get("Access-Control-Request-Private-Network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


@app.before_request
def prepare_request():
    g.request_id = (request.headers.get("X-Request-ID") or secrets.token_hex(8)).strip()[:64]
    if request.method == "OPTIONS" and request.path.startswith("/api/"):
        response = app.response_class(status=204)
        return _add_cors(response)


@app.after_request
def finish_response(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Cache-Control"] = "no-store, max-age=0"
    if getattr(g, "request_id", None):
        response.headers["X-Request-ID"] = g.request_id
    return _add_cors(response)


@app.errorhandler(ApiError)
def handle_api_error(error: ApiError):
    return error_response(error)


@app.errorhandler(HTTPException)
def handle_http_error(error: HTTPException):
    if request.path.startswith("/api/"):
        return error_response(
            ApiError(error.description or "Request failed.", "HTTP_ERROR", error.code or 500)
        )
    return error


@app.errorhandler(Exception)
def handle_unexpected(error: Exception):
    if isinstance(error, HTTPException):
        return handle_http_error(error)
    app.logger.exception("Unhandled error on %s", request.path)
    return error_response(
        ApiError("The server could not complete the request. Please try again.", "INTERNAL_ERROR", 500)
    )


# ---------------------------------------------------------------------------
# Election helpers


def enrich_admin_election(item: dict[str, Any]) -> dict[str, Any]:
    """Admin list rows need contests/results because the page reads them."""
    detail = store.db.get_election(item["id"])
    if detail:
        item["contests"] = detail["contests"]
        item["candidates"] = detail["candidates"]
        item["integrity"] = detail["integrity"]
    if item.get("status") == "closed":
        result, error = store.db.get_results(item["id"], require_published=False)
        item["results"] = result["results"] if result and not error else None
    else:
        item["results"] = None
    return item


def elections_for(user: dict[str, Any]) -> list[dict[str, Any]]:
    items = store.db.list_elections()
    if user.get("role") == "admin":
        items = [enrich_admin_election(item) for item in items]
    return items


# ---------------------------------------------------------------------------
# Authentication


@app.get("/")
def root_index():
    return jsonify(
        {
            "service": "EMVS API",
            "status": "ok",
            "message": "This is the Python backend. The web UI runs on port 5500.",
            "api": "/api",
            "health": "/api/health",
            "frontend": "http://127.0.0.1:5500/login.html?api=http://127.0.0.1:8787/api",
        }
    )


@app.get("/api")
@app.get("/api/")
def api_index():
    """Human-friendly landing page for the API root.

    Browsers often open /api directly; without this route Flask correctly
    returns 404, which looks like the server is broken even though the real
    endpoints (e.g. /api/health) are working.
    """
    return jsonify(
        {
            "service": "EMVS API",
            "status": "ok",
            "health": "/api/health",
            "auth": "Bearer token (Authorization header)",
            "endpoints": {
                "health": "/api/health",
                "login": "POST /api/auth/login",
                "mfa": "POST /api/auth/mfa/verify",
                "elections": "GET /api/elections",
                "ballot": "GET /api/elections/<id>/ballot",
                "cast_ballot": "POST /api/elections/<id>/ballots",
                "admin_overview": "GET /api/admin/overview",
                "ballot_setup": "GET /api/admin/elections/<id>/ballot-config",
            },
        }
    )


@app.get("/api/health")
def health():
    return jsonify(
        {
            "status": "ok",
            "service": "EMVS API",
            "time": iso_z(),
            "database": store.db_status(),
        }
    )


@app.post("/api/auth/login")
def login():
    payload = json_body()
    identifier = str(payload.get("identifier") or "").strip()
    password = str(payload.get("password") or "")
    role = str(payload.get("role") or "voter").strip().lower()
    user, error = store.db.authenticate(identifier, password, role)
    if error:
        raise from_db(error)

    user = store.user_payload(user)
    if user["role"] == "admin":
        challenge_id, _code, expires_in, masked = store.db.create_mfa_challenge(
            int(user["id"]), config.MFA_CODE
        )
        store.db.log_audit(
            int(user["id"]), "Security", "Admin credentials verified", target="Admin portal",
            result="Success", ip=client_ip(),
        )
        return jsonify(
            {
                "mfaRequired": True,
                "challengeId": challenge_id,
                "maskedTarget": masked,
                "expiresIn": expires_in,
            }
        )

    token, expires = store.create_token(int(user["id"]), user["role"], False, client_ip())
    store.db.log_audit(
        int(user["id"]), "Security", "Voter sign-in", target="Voter portal",
        result="Success", ip=client_ip(),
    )
    return jsonify({"user": user, "token": token, "expiresIn": expires - store.now_ts()})


@app.post("/api/auth/mfa/verify")
def verify_mfa():
    payload = json_body()
    user, error = store.db.verify_mfa_challenge(
        str(payload.get("challengeId") or ""), str(payload.get("code") or "")
    )
    if error:
        raise from_db(error)
    if user["role"] != "admin":
        raise ApiError("This challenge is not valid for an administrator.", "FORBIDDEN", 403)
    user = store.user_payload(user)
    token, expires = store.create_token(int(user["id"]), "admin", True, client_ip())
    store.db.log_audit(
        int(user["id"]), "Security", "Admin sign-in with MFA", target="Admin portal",
        result="Success", ip=client_ip(),
    )
    return jsonify({"user": user, "token": token, "expiresIn": expires - store.now_ts()})


@app.post("/api/auth/logout")
def logout():
    token = ""
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
    if token:
        user = store.resolve_token(token)
        store.delete_token(token)
        if user:
            store.db.log_audit(
                int(user["id"]), "Security", "Signed out", target="EMVS",
                result="Success", ip=client_ip(),
            )
    return app.response_class(status=204)


@app.get("/api/auth/me")
@require()
def me():
    return jsonify({"user": g.user})


@app.post("/api/auth/register")
def register():
    payload = json_body()
    name = str(payload.get("name") or "").strip()
    student_id = str(payload.get("studentId") or "").strip()
    email = str(payload.get("email") or "").strip()
    password = str(payload.get("password") or "")

    if not name:
        raise ApiError("Please enter your full name.", "VALIDATION_ERROR", 422, {"field": "name"})
    if not re.fullmatch(r"[0-9]{6,12}", student_id):
        raise ApiError("Student ID must be 6-12 digits.", "VALIDATION_ERROR", 422, {"field": "studentId"})
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ApiError("Please enter a valid email address.", "VALIDATION_ERROR", 422, {"field": "email"})
    if len(password) < 8:
        raise ApiError("Password must be at least 8 characters.", "VALIDATION_ERROR", 422, {"field": "password"})

    user, error = store.db.create_user(
        username=student_id,
        password=password,
        role="voter",
        full_name=name,
        student_id=student_id,
        email=email,
        college=str(payload.get("constituency") or ""),
        year_of_study=str(payload.get("year") or ""),
    )
    if error:
        raise from_db(error)
    user = store.user_payload(user)
    store.db.log_audit(
        int(user["id"]), "Data", "Voter registration", target="Voter roll",
        result="Success", ip=client_ip(),
    )
    return jsonify({"user": user}), 201


# ---------------------------------------------------------------------------
# Voter APIs


@app.get("/api/elections")
@require()
def elections_index():
    return jsonify({"items": elections_for(g.user), "serverTime": iso_z()})


@app.get("/api/elections/<election_id>")
@require()
def election_detail(election_id: str):
    detail = store.db.get_election(election_id)
    if detail is None:
        raise ApiError("Election not found.", "ELECTION_NOT_FOUND", 404)
    if g.user.get("role") == "admin" and detail.get("status") in ("active", "closed"):
        result, error = store.db.get_results(election_id, require_published=False)
        if not error:
            detail["results"] = result["results"]
    return jsonify(detail)


@app.get("/api/elections/<election_id>/ballot")
@require("voter")
def get_ballot(election_id: str):
    ballot, error = store.db.get_ballot(int(g.user["id"]), election_id)
    if error:
        raise from_db(error)
    return jsonify(ballot)


@app.get("/api/elections/<election_id>/voting-status")
@require()
def get_voting_status(election_id: str):
    return jsonify(store.db.get_voting_status(int(g.user["id"]), election_id))


@app.post("/api/elections/<election_id>/ballots")
@require("voter")
def cast_ballot(election_id: str):
    payload = json_body()
    key = (request.headers.get("Idempotency-Key") or "").strip()
    receipt, error = store.db.cast_ballot(
        int(g.user["id"]), election_id, payload.get("answers"), key
    )
    if error:
        raise from_db(error)
    return jsonify(receipt), 201


@app.get("/api/elections/<election_id>/results")
@require()
def public_results(election_id: str):
    payload, error = store.db.get_results(election_id, require_published=True)
    if error:
        raise from_db(error)
    return jsonify(payload)


# ---------------------------------------------------------------------------
# Admin APIs


@app.get("/api/admin/overview")
@require("admin")
def admin_overview():
    data = store.db.get_admin_overview()
    data["elections"] = [enrich_admin_election(item) for item in data["elections"]]
    return jsonify(data)


@app.get("/api/admin/elections/<election_id>/results")
@require("admin")
def admin_results(election_id: str):
    payload, error = store.db.get_results(election_id, require_published=False)
    if error:
        raise from_db(error)
    return jsonify(payload)


@app.post("/api/admin/elections")
@require("admin")
def create_election():
    summary, error = store.db.create_election(json_body(), int(g.user["id"]))
    if error:
        raise from_db(error)
    return jsonify(summary), 201


@app.get("/api/admin/elections/<election_id>/ballot-config")
@require("admin")
def ballot_config(election_id: str):
    detail = store.db.get_election(election_id)
    if detail is None:
        raise ApiError("Election not found.", "ELECTION_NOT_FOUND", 404)
    return jsonify(detail)


@app.post("/api/admin/elections/<election_id>/contests")
@require("admin")
def add_contest(election_id: str):
    payload = json_body()
    title = str(payload.get("title") or "").strip()
    kind = str(payload.get("kind") or "single").strip()
    instruction = str(payload.get("instruction") or "").strip()
    if not title:
        raise ApiError("Contest title is required.", "VALIDATION_ERROR", 422, {"field": "title"})
    if kind not in ("single", "yesno"):
        raise ApiError("Contest kind must be single or yesno.", "VALIDATION_ERROR", 422, {"field": "kind"})
    contest_id, error = store.db.add_contest(
        election_id, title, kind, instruction, int(payload.get("position") or 0)
    )
    if error:
        raise from_db(error)
    store.db.log_audit(
        int(g.user["id"]), "Configuration", "Add contest", target=title,
        result="Success", ip=client_ip(),
    )
    return jsonify({"id": str(contest_id), "election": store.db.get_election(election_id)}), 201


@app.post("/api/admin/contests/<contest_id>/candidates")
@require("admin")
def add_candidate(contest_id: str):
    payload = json_body()
    full_name = str(payload.get("fullName") or "").strip()
    if not full_name:
        raise ApiError("Candidate name is required.", "VALIDATION_ERROR", 422, {"field": "fullName"})
    try:
        number = int(payload.get("candidateNo")) if str(payload.get("candidateNo") or "").strip() else None
    except (TypeError, ValueError):
        raise ApiError("Candidate number must be an integer.", "VALIDATION_ERROR", 422, {"field": "candidateNo"})
    candidate_id, error = store.db.add_candidate(
        contest_id,
        full_name,
        candidate_no=number,
        college=str(payload.get("college") or ""),
        year_of_study=str(payload.get("year") or ""),
        slogan=str(payload.get("slogan") or ""),
        manifesto=str(payload.get("manifesto") or ""),
        accent=str(payload.get("accent") or ""),
    )
    if error:
        raise from_db(error)
    store.db.log_audit(
        int(g.user["id"]), "Configuration", "Add candidate", target=full_name,
        result="Success", ip=client_ip(),
    )
    return jsonify({"id": str(candidate_id)}), 201


@app.post("/api/admin/contests/<contest_id>/options")
@require("admin")
def add_option(contest_id: str):
    payload = json_body()
    label = str(payload.get("label") or "").strip()
    if not label:
        raise ApiError("Option label is required.", "VALIDATION_ERROR", 422, {"field": "label"})
    option_id, error = store.db.add_option(
        contest_id,
        label,
        description=str(payload.get("description") or ""),
        meta=str(payload.get("meta") or ""),
        accent=str(payload.get("accent") or ""),
        position=payload.get("position"),
    )
    if error:
        raise from_db(error)
    store.db.log_audit(
        int(g.user["id"]), "Configuration", "Add option", target=label,
        result="Success", ip=client_ip(),
    )
    return jsonify({"id": str(option_id)}), 201


@app.post("/api/admin/elections/<election_id>/status")
@require("admin")
def set_status(election_id: str):
    payload = json_body()
    target = str(payload.get("status") or "").strip()
    ok, error = store.db.set_election_status(election_id, target, int(g.user["id"]))
    if error:
        raise from_db(error)
    detail = store.db.get_election(election_id)
    return jsonify(detail or {"ok": bool(ok)})


@app.post("/api/admin/elections/<election_id>/publish")
@require("admin")
def publish_results(election_id: str):
    published_at, error = store.db.publish_results(election_id, int(g.user["id"]))
    if error:
        raise from_db(error)
    return jsonify({"ok": True, "publishedAt": published_at})


@app.get("/api/admin/audit-logs")
@require("admin")
def audit_logs():
    category = (request.args.get("category") or "").strip()
    query = (request.args.get("query") or "").strip()
    return jsonify(store.db.get_audit_logs(category or None, query or None))


# ---------------------------------------------------------------------------
# startup


def create_app() -> Flask:
    return app


if __name__ == "__main__":
    if config.HOST in ("0.0.0.0", "::"):
        print(f"EMVS API listening on all interfaces at http://127.0.0.1:{config.PORT}/api")
    else:
        print(f"EMVS API: http://{config.HOST}:{config.PORT}/api")
    try:
        from waitress import serve

        serve(app, host=config.HOST, port=config.PORT, threads=8)
    except ImportError:
        app.run(host=config.HOST, port=config.PORT, threaded=True, use_reloader=False)
