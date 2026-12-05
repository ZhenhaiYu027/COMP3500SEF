# -*- coding: utf-8 -*-
"""
EMVS v2 —— 数据访问层（SQLite + 标准库，无第三方依赖）

设计约定
--------
1. 本模块只返回"前端要的形状"：字段名、时间格式、状态值都按
   Frontend/ 多页前端使用的接口契约给（camelCase + ISO-8601 UTC）。
   旧单文件版本保存在 legacy/v2_standalone/，字段形状一致。
   后端同事把这层直接 jsonify() 出去即可，不用再做转换。
2. 表结构见 schema.sql，9 张表。
3. 时间一律 UTC 存 'YYYY-MM-DD HH:MM:SS'；对外给 '2026-10-23T09:24:13Z'。
4. 匿名性：ballots 记"谁投过"，votes 记"投了什么"，两者之间没有任何可对齐的字段
   （votes 不含 user_id，也不含时间戳）。
5. 业务规则（时间窗、一人一票、状态机、配置冻结）在数据库层由约束和触发器保证，
   本模块只负责给出友好的错误码，不是唯一的防线。

用法
----
    import database as db
    db.init_db()                 # 建表（幂等，不删数据）
    db.ensure_admin()            # 没有任何管理员时创建一个
    user, err = db.authenticate("2023110456", "Vote@2026", "voter")
"""

import hashlib
import json
import os
import secrets
import sqlite3
import sys
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("EMVS_DB_PATH", os.path.join(BASE_DIR, "emvs.db"))
SCHEMA_PATH = os.path.join(BASE_DIR, "schema.sql")

LOCK_THRESHOLD = 5          # 连续失败 5 次锁定
LOCK_MINUTES = 15
MFA_TTL_SECONDS = 300       # 二次验证 5 分钟有效
MFA_MAX_ATTEMPTS = 5

ELECTION_TYPES = ("Student Council", "By-election", "Referendum", "Other")
AUDIT_CATEGORIES = ("Configuration", "Voting", "Data", "Security", "System")


# ============================================================
# 基础设施
# ============================================================

def _utcnow():
    """当前 UTC 时间（naive），与 SQLite 的 datetime('now') 同一时区。"""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _ts(moment=None):
    """datetime -> 数据库时间串（UTC）。"""
    return (moment or _utcnow()).strftime("%Y-%m-%d %H:%M:%S")


def _iso(value):
    """数据库时间串 -> 前端要的 ISO-8601 UTC。"""
    if not value:
        return None
    return value.replace(" ", "T") + "Z"


def _parse_iso(value):
    """前端传来的 ISO / datetime-local -> 数据库时间串（统一按 UTC 处理）。"""
    if not value:
        return None
    text = str(value).strip().replace("Z", "").replace("T", " ")
    text = text.split(".")[0]           # 丢掉 toISOString() 带的毫秒
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return None


@contextmanager
def connect():
    """一个事务一个连接：正常提交、出错回滚、必定关闭。"""
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    conn.execute("PRAGMA journal_mode = WAL")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(force=False):
    """建表 + 建视图（幂等）。force=True 才会删库重建。"""
    if force:
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(DB_PATH + suffix):
                os.remove(DB_PATH + suffix)
    with open(SCHEMA_PATH, "r", encoding="utf-8") as handle:
        script = handle.read()
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(script)
        conn.commit()
    finally:
        conn.close()
    return DB_PATH


def _err(code, message, status=400, **details):
    return {"code": code, "message": message, "status": status, "details": details or None}


# ============================================================
# 密码与账号
# ============================================================

def hash_password(password):
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
    return f"{salt}${digest}"


def verify_password(password, stored):
    try:
        salt, digest = stored.split("$", 1)
    except (ValueError, AttributeError):
        return False
    calc = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
    return secrets.compare_digest(calc, digest)


def _hash_code(code):
    return hashlib.sha256(f"emvs-mfa::{code}".encode()).hexdigest()


def _user_dict(row):
    """users 行 -> 前端 user 对象。"""
    return {
        "id": str(row["user_id"]),
        "name": row["full_name"],
        "role": row["role"],
        "studentId": row["student_id"],
        "college": row["college"],
        "year": row["year_of_study"],
        "email": row["email"],
        "verified": bool(row["is_active"]),
        "title": row["title"],
        "department": row["department"],
        "mfaEnabled": bool(row["mfa_enabled"]),
    }


def create_user(username, password, role, full_name, student_id=None, college="",
                year_of_study="", email="", title="", department="",
                mfa_enabled=0, is_active=1):
    """建账号。username / student_id 重复时返回 (None, 错误)。"""
    if role not in ("voter", "admin"):
        return None, _err("INVALID_ROLE", "角色只能是 voter 或 admin", 422)
    if role == "voter" and not student_id:
        return None, _err("VALIDATION_ERROR", "选民账号必须有学号", 422, field="student_id")
    try:
        with connect() as conn:
            cur = conn.execute(
                "INSERT INTO users (username, student_id, full_name, role, college, "
                "year_of_study, email, title, department, password_hash, mfa_enabled, is_active) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (username, student_id, full_name, role, college, year_of_study, email,
                 title, department, hash_password(password), int(mfa_enabled), int(is_active)),
            )
            user_id = cur.lastrowid
    except sqlite3.IntegrityError:
        return None, _err("ACCOUNT_EXISTS", "该学号或用户名已注册", 409)
    return get_user(user_id), None


def get_user(user_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()
    return _user_dict(row) if row else None


def set_password(username, new_password):
    """管理员忘记密码时的兜底（界面不提供改密码）。"""
    with connect() as conn:
        cur = conn.execute(
            "UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL "
            "WHERE username = ? OR student_id = ?",
            (hash_password(new_password), username, username),
        )
        return cur.rowcount > 0


def authenticate(identifier, password, role="voter"):
    """
    登录。identifier 可以是用户名或学号。
    返回 (user, None) 或 (None, 错误字典)。
    错误码：INVALID_CREDENTIALS / WRONG_ROLE / ACCOUNT_LOCKED / ACCOUNT_DISABLED
    """
    identifier = (identifier or "").strip()
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? OR student_id = ?",
            (identifier, identifier),
        ).fetchone()

        if row is None or not verify_password(password or "", row["password_hash"]):
            # 账号不存在和密码错给同一个提示，避免被用来枚举学号
            if row is not None:
                _register_failure(conn, row)
            return None, _err("INVALID_CREDENTIALS", "账号或密码不正确", 401)

        if row["locked_until"] and row["locked_until"] > _ts():
            return None, _err("ACCOUNT_LOCKED", "失败次数过多，账号已临时锁定，请稍后再试", 429)

        if not row["is_active"]:
            return None, _err("ACCOUNT_DISABLED", "该账号已被停用", 403)

        if role and row["role"] != role:
            return None, _err("WRONG_ROLE", "该账号不是" + ("管理员" if role == "admin" else "选民") + "账号", 403)

        conn.execute(
            "UPDATE users SET failed_logins = 0, locked_until = NULL WHERE user_id = ?",
            (row["user_id"],),
        )
        return _user_dict(row), None


def _register_failure(conn, row):
    failed = row["failed_logins"] + 1
    if failed >= LOCK_THRESHOLD:
        until = _ts(_utcnow() + timedelta(minutes=LOCK_MINUTES))
        conn.execute("UPDATE users SET failed_logins = ?, locked_until = ? WHERE user_id = ?",
                     (failed, until, row["user_id"]))
    else:
        conn.execute("UPDATE users SET failed_logins = ? WHERE user_id = ?",
                     (failed, row["user_id"]))


def ensure_admin(username=None, password=None, mfa_code="246810"):
    """
    系统里一个管理员都没有时创建初始管理员（有则什么都不做，绝不覆盖密码）。
    默认 admin / Admin@2026，二次验证码 246810 —— 与前端演示登录一致。
    """
    username = username or os.environ.get("EMVS_ADMIN_USER", "admin")
    password = password or os.environ.get("EMVS_ADMIN_PASSWORD", "Admin@2026")
    with connect() as conn:
        existing = conn.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").fetchone()
        if existing:
            return None
        cur = conn.execute(
            "INSERT INTO users (username, student_id, full_name, role, email, title, "
            "department, password_hash, mfa_enabled, mfa_pin_hash) "
            "VALUES (?, NULL, ?, 'admin', ?, ?, ?, ?, 1, ?)",
            (username, "系统管理员", "admin@example.edu", "Election Officer",
             "Campus Election Committee", hash_password(password),
             _hash_code(str(mfa_code)) if mfa_code else ""),
        )
        user_id = cur.lastrowid
    return get_user(user_id)


def set_mfa_code(user_id, code):
    """给管理员设置固定验证码（离线/演示环境用；真实实现应接 TOTP 或短信）。"""
    with connect() as conn:
        conn.execute("UPDATE users SET mfa_enabled = 1, mfa_pin_hash = ? WHERE user_id = ?",
                     (_hash_code(str(code)), user_id))
    return True


# ============================================================
# 管理员二次验证（MFA）
# ============================================================

def create_mfa_challenge(user_id, code=None):
    """
    发起二次验证。返回 (challenge_id, 明文验证码, 有效秒数, 打码邮箱)。
    没有短信/邮件通道，验证码由调用方决定怎么送达（演示时后台打印即可）。
    """
    code = code or f"{secrets.randbelow(1000000):06d}"
    challenge_id = "mfa-" + secrets.token_hex(12)
    expires = _ts(_utcnow() + timedelta(seconds=MFA_TTL_SECONDS))
    with connect() as conn:
        conn.execute(
            "INSERT INTO mfa_challenges (challenge_id, user_id, code_hash, expires_at) "
            "VALUES (?, ?, ?, ?)",
            (challenge_id, user_id, _hash_code(code), expires),
        )
        email = conn.execute("SELECT email FROM users WHERE user_id = ?",
                             (user_id,)).fetchone()["email"]
    return challenge_id, code, MFA_TTL_SECONDS, _mask_email(email)


def verify_mfa_challenge(challenge_id, code):
    """校验验证码。成功即消费，返回 (user, None)。"""
    submitted = _hash_code(str(code or "").strip())
    with connect() as conn:
        row = conn.execute("SELECT * FROM mfa_challenges WHERE challenge_id = ?",
                           (challenge_id,)).fetchone()
        if row is None or row["consumed_at"]:
            return None, _err("MFA_INVALID", "验证码已失效，请重新登录", 401)
        if row["expires_at"] < _ts():
            return None, _err("MFA_EXPIRED", "验证码已过期，请重新登录", 401)
        if row["attempts"] >= MFA_MAX_ATTEMPTS:
            return None, _err("MFA_INVALID", "尝试次数过多，请重新登录", 429)

        user_row = conn.execute("SELECT * FROM users WHERE user_id = ?",
                                (row["user_id"],)).fetchone()
        pin = user_row["mfa_pin_hash"] or ""
        matched = secrets.compare_digest(row["code_hash"], submitted) or \
            (bool(pin) and secrets.compare_digest(pin, submitted))
        if not matched:
            conn.execute("UPDATE mfa_challenges SET attempts = attempts + 1 WHERE challenge_id = ?",
                         (challenge_id,))
            return None, _err("MFA_INVALID", "验证码不正确", 401)

        conn.execute("UPDATE mfa_challenges SET consumed_at = datetime('now') WHERE challenge_id = ?",
                     (challenge_id,))
    return _user_dict(user_row), None


def _mask_email(email):
    if not email or "@" not in email:
        return "***"
    name, domain = email.split("@", 1)
    return (name[:3] + "***@" + domain) if len(name) > 3 else ("***@" + domain)


# ============================================================
# 选举：读取
# ============================================================

def _summary(row):
    """v_election_overview 行 -> 前端 electionSummary。"""
    return {
        "id": str(row["election_id"]),
        "title": row["title"],
        "shortTitle": row["short_title"] or row["title"],
        "type": row["type"],
        "status": row["effective_status"],
        "startsAt": _iso(row["starts_at"]),
        "endsAt": _iso(row["ends_at"]),
        "constituency": row["constituency"],
        "eligibility": row["eligibility"],
        "summary": row["summary"],
        "eligibleVoters": row["eligible_voters"],
        "ballotsCast": row["ballots_cast"],
        "turnout": row["turnout_pct"],
        "resultsPublished": bool(row["results_published_at"]),
        "candidateCount": row["candidate_count"],
        "contestCount": row["contest_count"],
    }


def list_elections():
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM v_election_overview ORDER BY starts_at DESC, election_id DESC"
        ).fetchall()
    return [_summary(row) for row in rows]


def _get_overview_row(conn, election_id):
    return conn.execute("SELECT * FROM v_election_overview WHERE election_id = ?",
                        (election_id,)).fetchone()


def _contests_of(conn, election_id, with_options=True, only_active_options=False):
    rows = conn.execute(
        "SELECT * FROM contests WHERE election_id = ? ORDER BY position, contest_id",
        (election_id,),
    ).fetchall()
    contests = []
    for row in rows:
        item = {"id": str(row["contest_id"]), "title": row["title"],
                "kind": row["kind"], "instruction": row["instruction"]}
        if with_options:
            item["options"] = _options_of(conn, row["contest_id"],
                                           only_active=only_active_options)
            if only_active_options and not item["options"]:
                continue
        contests.append(item)
    return contests


def _options_of(conn, contest_id, only_active=False):
    sql = "SELECT * FROM options WHERE contest_id = ?"
    params = [contest_id]
    if only_active:
        sql += " AND status = 'active'"
    sql += " ORDER BY position, option_id"
    rows = conn.execute(sql, params).fetchall()
    return [{
        "id": str(row["option_id"]),
        "label": row["label"],
        "description": row["description"],
        "meta": row["meta"],
        "candidateId": str(row["candidate_id"]) if row["candidate_id"] else None,
        "accent": row["accent"],
        "status": row["status"],
    } for row in rows]


def _candidates_of(conn, election_id):
    rows = conn.execute(
        "SELECT cd.* FROM candidates cd JOIN contests c ON c.contest_id = cd.contest_id "
        "WHERE c.election_id = ? ORDER BY c.position, cd.candidate_no, cd.candidate_id",
        (election_id,),
    ).fetchall()
    return [{
        "id": str(row["candidate_id"]),
        "number": row["candidate_no"],
        "name": row["full_name"],
        "college": row["college"],
        "year": row["year_of_study"],
        "slogan": row["slogan"],
        "manifesto": row["manifesto"],
        "accent": row["accent"],
        "status": row["status"],
    } for row in rows]


def get_election(election_id):
    """选举详情：summary + 议题 + 候选人 + 完整性卡片。不存在返回 None。"""
    with connect() as conn:
        row = _get_overview_row(conn, int(election_id))
        if row is None:
            return None
        detail = _summary(row)
        detail["contests"] = _contests_of(conn, row["election_id"])
        detail["candidates"] = _candidates_of(conn, row["election_id"])
    integrity_code = _format_hash(row["tally_hash"]) or row["integrity_code"] or "DRAFT"
    detail["integrity"] = {
        "verified": integrity_code != "DRAFT",
        "label": row["integrity_label"] or (
            "Results verified and published" if row["results_published_at"] else
            ("Counting complete, awaiting release" if row["tally_hash"] else
             ("Ballot configuration locked" if row["integrity_code"] else "Draft not locked"))
        ),
        "code": integrity_code,
    }
    return detail


def get_ballot(user_id, election_id):
    """取选票。返回 (ballot, None) 或 (None, 错误)；已投过 / 未开放都会被拒。"""
    with connect() as conn:
        row = _get_overview_row(conn, int(election_id))
        if row is None:
            return None, _err("ELECTION_NOT_FOUND", "选举不存在", 404)
        if row["effective_status"] != "active":
            return None, _err("ELECTION_NOT_OPEN", "该选举当前不在投票时间内", 409)
        if _has_voted(conn, user_id, row["election_id"]):
            return None, _err("ALREADY_VOTED", "你已在这场选举中投过票", 409)
        contests = _contests_of(conn, row["election_id"], only_active_options=True)
        if not contests:
            return None, _err("BALLOT_EMPTY", "该选举还没有可投票的议题/选项", 409)
    return {
        "electionId": str(row["election_id"]),
        "title": row["title"],
        "endsAt": _iso(row["ends_at"]),
        "constituency": row["constituency"],
        "contests": contests,
        "ballotVersion": row["integrity_code"] or "v1",
    }, None


def _has_voted(conn, user_id, election_id):
    return conn.execute(
        "SELECT 1 FROM ballots WHERE user_id = ? AND election_id = ?",
        (user_id, election_id),
    ).fetchone() is not None


def has_voted(user_id, election_id):
    with connect() as conn:
        return _has_voted(conn, user_id, election_id)


def get_voting_status(user_id, election_id):
    """投票状态页用：投过就返回回执，没投过返回 hasVoted=false。"""
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM ballots WHERE user_id = ? AND election_id = ?",
            (user_id, int(election_id)),
        ).fetchone()
    if row is None:
        return {"hasVoted": False, "receipt": None, "castAt": None}
    return {
        "hasVoted": True,
        "receipt": row["receipt_code"],
        "castAt": _iso(row["cast_at"]),
        "status": row["status"],
        "electionId": str(row["election_id"]),
        "ballotVersion": row["ballot_version"],
    }


# ============================================================
# 投票
# ============================================================

def _normalize_answers(conn, election_id, answers):
    """
    把 {contestId: optionId|null} 收敛成 [(contest_id, option_id|None)]。
    校验：每个议题都要作答（null 表示弃权）、选项必须属于该议题。
    """
    if not isinstance(answers, dict):
        return None, _err("INVALID_BALLOT", "选票格式不正确", 422)

    contests = conn.execute(
        "SELECT contest_id FROM contests WHERE election_id = ?", (election_id,)
    ).fetchall()
    if not contests:
        return None, _err("BALLOT_EMPTY", "该选举还没有配置任何议题", 409)

    normalized = []
    for contest in contests:
        cid = contest["contest_id"]
        if str(cid) not in answers and cid not in answers:
            return None, _err("INCOMPLETE_BALLOT", "每个议题都要选择或弃权", 422, contestId=str(cid))
        raw = answers.get(str(cid), answers.get(cid))
        if raw is None:
            normalized.append((cid, None))
            continue
        try:
            option_id = int(raw)
        except (TypeError, ValueError):
            return None, _err("INVALID_OPTION", "选项无效", 422, contestId=str(cid))
        ok = conn.execute(
            "SELECT 1 FROM options WHERE option_id = ? AND contest_id = ? "
            "AND status = 'active'",
            (option_id, cid),
        ).fetchone()
        if not ok:
            return None, _err("INVALID_OPTION", "选项不属于该议题或已停用", 422,
                              contestId=str(cid))
        normalized.append((cid, option_id))
    return normalized, None


def cast_ballot(user_id, election_id, answers, idempotency_key=None):
    """
    提交选票：同一事务里写 1 行 ballots + 每个议题 1 行 votes。
    返回 (回执, None) 或 (None, 错误)。
    幂等：同一个 idempotency_key 重复提交，返回原来的回执，不会重复计票。
    """
    election_id = int(election_id)
    if not idempotency_key:
        return None, _err("IDEMPOTENCY_KEY_REQUIRED", "缺少幂等键，请刷新后重试", 400)
    payload_hash = hashlib.sha256(
        json.dumps(answers, ensure_ascii=False, sort_keys=True,
                   separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    with connect() as conn:
        row = _get_overview_row(conn, election_id)
        if row is None:
            return None, _err("ELECTION_NOT_FOUND", "选举不存在", 404)

        # 幂等重放：只在"本人 + 本场选举"内生效；同键换内容会被拒绝
        if idempotency_key:
            dup = conn.execute(
                "SELECT * FROM ballots WHERE idempotency_key = ? "
                "AND user_id = ? AND election_id = ?",
                (idempotency_key, user_id, election_id),
            ).fetchone()
            if dup:
                if dup["payload_hash"] and dup["payload_hash"] != payload_hash:
                    return None, _err("IDEMPOTENCY_CONFLICT",
                                      "同一个幂等键对应了不同的选票内容", 409)
                return _receipt(dup), None

        if row["effective_status"] != "active":
            return None, _err("ELECTION_NOT_OPEN", "该选举当前不在投票时间内", 409)
        if _has_voted(conn, user_id, election_id):
            return None, _err("ALREADY_VOTED", "你已在这场选举中投过票", 409)

        normalized, error = _normalize_answers(conn, election_id, answers)
        if error:
            return None, error

        receipt = "EMVS-{}-{}-{}".format(
            _utcnow().year,
            secrets.token_hex(2).upper(),
            secrets.token_hex(2).upper(),
        )
        token = secrets.token_hex(16)          # 同一张票的 N 行共享，不落任何身份表
        version = row["integrity_code"] or "v1"

        try:
            cur = conn.execute(
                "INSERT INTO ballots (user_id, election_id, receipt_code, ballot_version, "
                "idempotency_key, payload_hash) VALUES (?, ?, ?, ?, ?, ?)",
                (user_id, election_id, receipt, version, idempotency_key, payload_hash),
            )
            ballot_id = cur.lastrowid
            conn.executemany(
                "INSERT INTO votes (election_id, contest_id, option_id, ballot_token) "
                "VALUES (?, ?, ?, ?)",
                [(election_id, cid, oid, token) for cid, oid in normalized],
            )
        except sqlite3.IntegrityError as exc:
            message = str(exc)
            if "ballots.idempotency_key" in message:
                return None, _err("IDEMPOTENCY_CONFLICT",
                                  "同一个幂等键对应了不同的选票内容", 409)
            if "UNIQUE" in message or "PRIMARYKEY" in message:
                return None, _err("ALREADY_VOTED", "你已在这场选举中投过票", 409)
            if "ELECTION-NOT-OPEN" in message:
                return None, _err("ELECTION_NOT_OPEN", "该选举当前不在投票时间内", 409)
            if "OUTSIDE-VOTING-WINDOW" in message:
                return None, _err("ELECTION_NOT_OPEN", "已超出投票时间", 409)
            if "NOT-A-VOTER" in message:
                return None, _err("FORBIDDEN", "只有选民可以投票", 403)
            if "ACCOUNT-DISABLED" in message:
                return None, _err("ACCOUNT_DISABLED", "账号已停用", 403)
            raise

        ballot = conn.execute("SELECT * FROM ballots WHERE ballot_id = ?",
                              (ballot_id,)).fetchone()
        payload = _receipt(ballot)

    # 审计只记"某场选举收到一张票"，不记是谁 —— 否则审计日志的时间戳就能反查身份
    log_audit(None, "Voting", "Ballot submitted", target=row["title"], result="Accepted")
    return payload, None


def _receipt(row):
    return {
        "receipt": row["receipt_code"],
        "castAt": _iso(row["cast_at"]),
        "status": row["status"],
        "electionId": str(row["election_id"]),
        "ballotVersion": row["ballot_version"],
    }


# ============================================================
# 计票与结果
# ============================================================

def _contest_results(conn, election_id):
    contests = conn.execute(
        "SELECT * FROM contests WHERE election_id = ? ORDER BY position, contest_id",
        (election_id,),
    ).fetchall()
    options = conn.execute(
        "SELECT * FROM v_option_results WHERE election_id = ? ORDER BY position, option_id",
        (election_id,),
    ).fetchall()
    blank_rows = {r["contest_id"]: (r["blank_votes"] or 0) for r in conn.execute(
        "SELECT * FROM v_contest_turnout WHERE election_id = ?", (election_id,)
    ).fetchall()}

    grouped = {}
    for row in options:
        grouped.setdefault(row["contest_id"], []).append(row)

    results = []
    for contest in contests:
        items = grouped.get(contest["contest_id"], [])
        valid = sum(item["votes"] for item in items)          # 该议题的非空白票
        ranking = sorted((item["votes"] for item in items), reverse=True)
        winner_id = None
        # 并列第一不宣布获胜者（避免"同票算谁赢"的争议）
        if ranking and ranking[0] > 0 and (len(ranking) == 1 or ranking[0] > ranking[1]):
            winner_id = next(item["option_id"] for item in items if item["votes"] == ranking[0])

        results.append({
            "contestId": str(contest["contest_id"]),
            "title": contest["title"],
            "totalVotes": valid,
            "blankVotes": blank_rows.get(contest["contest_id"], 0),
            "options": [{
                "id": str(item["option_id"]),
                "label": item["label"],
                "votes": item["votes"],
                "percentage": round(100.0 * item["votes"] / valid, 1) if valid else 0.0,
                "winner": item["option_id"] == winner_id,
            } for item in items],
        })
    return results


def _ballot_stats(conn, election_id, overview_row):
    """有效票 = 至少有一个议题作了选择的票；空白票 = 全部议题都弃权。"""
    row = conn.execute(
        "SELECT COUNT(*) AS ballots, "
        "       SUM(has_valid) AS valid_ballots "
        "FROM (SELECT ballot_token, "
        "             MAX(CASE WHEN option_id IS NOT NULL THEN 1 ELSE 0 END) AS has_valid "
        "      FROM votes WHERE election_id = ? GROUP BY ballot_token)",
        (election_id,),
    ).fetchone()
    ballots = overview_row["ballots_cast"] or 0
    valid = row["valid_ballots"] or 0
    return {
        "eligibleVoters": overview_row["eligible_voters"],
        "ballotsCast": ballots,
        "turnout": overview_row["turnout_pct"],
        "validVotes": valid,
        "blankVotes": max(ballots - valid, 0),
        # 格式非法 / 选项越界这类票在写入前就被拒了，库里不存在无效票
        "invalidVotes": 0,
    }


def _format_hash(digest):
    if not digest:
        return ""
    upper = str(digest).upper()
    groups = [upper[i:i + 4] for i in range(0, min(len(upper), 16), 4)]
    return "SHA-256 · " + " ".join(groups)


def _tally_payload(conn, election_id, overview_row):
    return {
        "electionId": str(election_id),
        "contests": _contest_results(conn, election_id),
        "stats": _ballot_stats(conn, election_id, overview_row),
    }


def _store_tally(conn, election_id):
    """结束投票时固化计票快照；结果与发布都以这个哈希为准。"""
    row = _get_overview_row(conn, election_id)
    payload = _tally_payload(conn, election_id, row)
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True,
                           separators=(",", ":"))
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    conn.execute(
        "UPDATE elections SET tally_hash = ?, tally_generated_at = datetime('now'), "
        "integrity_label = 'Counting complete, awaiting release' WHERE election_id = ?",
        (digest, int(election_id)),
    )
    return digest


def get_results(election_id, require_published=True):
    """
    计票结果。返回 (dict, None) 或 (None, 错误)。
    选民端要求已发布；管理端传 require_published=False 可提前预览。
    """
    election_id = int(election_id)
    with connect() as conn:
        row = _get_overview_row(conn, election_id)
        if row is None:
            return None, _err("ELECTION_NOT_FOUND", "选举不存在", 404)
        published_at = row["results_published_at"]
        if require_published and not published_at:
            return None, _err("RESULTS_NOT_PUBLISHED", "结果尚未公布", 409,
                              expectedAt=_iso(row["ends_at"]))
        contests = _contest_results(conn, election_id)
        stats = _ballot_stats(conn, election_id, row)

    payload = {
        "electionId": str(election_id),
        "title": row["title"],
        "publishedAt": _iso(published_at),
        "results": {
            "publishedAt": _iso(published_at),
            "integrityCode": _format_hash(row["tally_hash"]) or (row["integrity_code"] or ""),
            "stats": stats,
            "contests": contests,
            # 匿名选票不含学院，无法按选区拆票；前端对空数组有兜底
            "byConstituency": [],
        },
    }
    return payload, None


def get_turnout_series(election_id=None, election_ids=None):
    """按小时累计投票率，给管理台折线图用。

    数据库存 UTC；管理台按校园本地时间（UTC+8）展示，所以这里把 cast_at
    平移 8 小时再分桶。如果部署到其他时区，改这一个偏移即可。
    """
    with connect() as conn:
        if election_id is not None:
            rows = conn.execute(
                "SELECT strftime('%H:00', datetime(cast_at, '+8 hours')) AS hour, "
                "       COUNT(*) AS n FROM ballots "
                "WHERE election_id = ? GROUP BY hour ORDER BY hour",
                (int(election_id),),
            ).fetchall()
            eligible = conn.execute(
                "SELECT eligible_voters FROM elections WHERE election_id = ?", (int(election_id),)
            ).fetchone()
            base = eligible["eligible_voters"] if eligible else 0
        else:
            rows = conn.execute(
                "SELECT strftime('%H:00', datetime(cast_at, '+8 hours')) AS hour, "
                "       COUNT(*) AS n FROM ballots GROUP BY hour ORDER BY hour"
            ).fetchall()
            base = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'voter'").fetchone()["n"]

    series, running = [], 0
    for row in rows:
        running += row["n"]
        series.append({"time": row["hour"],
                       "value": round(100.0 * running / base, 1) if base else 0.0})
    return series


# ============================================================
# 管理端：写操作
# ============================================================

def create_election(payload, created_by=None):
    """新建选举（草稿）。payload 字段与前端表单一致。"""
    title = (payload.get("title") or "").strip()
    election_type = payload.get("type") or "Other"
    starts_at = _parse_iso(payload.get("startsAt"))
    ends_at = _parse_iso(payload.get("endsAt"))

    if not title:
        return None, _err("VALIDATION_ERROR", "请填写选举名称", 422, field="title")
    if election_type not in ELECTION_TYPES:
        return None, _err("VALIDATION_ERROR", "选举类型不合法", 422, field="type")
    if not starts_at or not ends_at:
        return None, _err("VALIDATION_ERROR", "请填写开始与结束时间", 422, field="startsAt")
    if ends_at <= starts_at:
        return None, _err("INVALID_DATE_RANGE", "结束时间必须晚于开始时间", 422, field="endsAt")

    try:
        eligible = int(payload.get("eligibleVoters") or 0)
    except (TypeError, ValueError):
        return None, _err("VALIDATION_ERROR", "预计选民数必须是整数", 422, field="eligibleVoters")
    if eligible < 0:
        return None, _err("VALIDATION_ERROR", "预计选民数不能为负数", 422, field="eligibleVoters")

    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO elections (title, short_title, type, status, starts_at, ends_at, "
            "constituency, eligibility, summary, eligible_voters, created_by) "
            "VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)",
            (title, title, election_type, starts_at, ends_at,
             (payload.get("constituency") or "All students").strip(),
             (payload.get("eligibility") or "").strip(),
             (payload.get("summary") or "").strip(),
             eligible, created_by),
        )
        election_id = cur.lastrowid
        row = _get_overview_row(conn, election_id)
        result = _summary(row)

    log_audit(created_by, "Configuration", "Create election", target=title, result="Success")
    return result, None


def set_election_status(election_id, status, operator_id=None):
    """推进状态：draft → upcoming → active → closed。非法流转由触发器拒绝。"""
    with connect() as conn:
        row = conn.execute("SELECT * FROM elections WHERE election_id = ?",
                           (int(election_id),)).fetchone()
        if row is None:
            return False, _err("ELECTION_NOT_FOUND", "选举不存在", 404)
        if status not in ("draft", "upcoming", "active", "closed"):
            return False, _err("VALIDATION_ERROR", "状态不合法", 422)

        if status == "active":
            configured = conn.execute(
                "SELECT 1 FROM contests c JOIN options o ON o.contest_id = c.contest_id "
                "WHERE c.election_id = ? AND o.status = 'active' LIMIT 1",
                (int(election_id),),
            ).fetchone()
            if configured is None:
                return False, _err("CONFIG_EMPTY", "至少需要一个议题和一个选项才能开放投票", 409)

        try:
            if status == "active":
                # 开放投票时锁定选票配置（写入版本号，前端据此显示"已锁定"）
                conn.execute(
                    "UPDATE elections SET status = 'active', "
                    "integrity_code = COALESCE(NULLIF(integrity_code, ''), ?), "
                    "integrity_label = 'Ballot configuration locked', "
                    "updated_at = datetime('now') WHERE election_id = ?",
                    (f"CFG-{_utcnow().strftime('%Y-%m-%d')} v1", int(election_id)),
                )
            else:
                conn.execute(
                    "UPDATE elections SET status = ?, updated_at = datetime('now') "
                    "WHERE election_id = ?", (status, int(election_id)),
                )
            if status == "closed":
                _store_tally(conn, int(election_id))
        except sqlite3.IntegrityError as exc:
            if "ELECTION-STATE" in str(exc):
                return False, _err("ELECTION_STATE", "状态只能 草稿→已排期→进行中→已结束 依次推进", 409)
            raise

    log_audit(operator_id, "Configuration", f"Set status to {status}",
              target=row["title"], result="Success")
    return True, None


def reschedule_election(election_id, starts_at, ends_at, operator_id=None):
    """调整投票时间窗（提前 / 延后）。已结束的选举拒绝改动。"""
    new_start, new_end = _parse_iso(starts_at), _parse_iso(ends_at)
    if not new_start or not new_end:
        return False, _err("VALIDATION_ERROR", "时间格式不正确", 422)
    if new_end <= new_start:
        return False, _err("INVALID_DATE_RANGE", "结束时间必须晚于开始时间", 422)

    with connect() as conn:
        row = conn.execute("SELECT * FROM elections WHERE election_id = ?",
                           (int(election_id),)).fetchone()
        if row is None:
            return False, _err("ELECTION_NOT_FOUND", "选举不存在", 404)
        if row["status"] == "closed":
            return False, _err("ELECTION_CLOSED", "已结束的选举不能再改时间", 409)
        try:
            conn.execute(
                "UPDATE elections SET starts_at = ?, ends_at = ?, updated_at = datetime('now') "
                "WHERE election_id = ?", (new_start, new_end, int(election_id)),
            )
        except sqlite3.IntegrityError:
            return False, _err("ELECTION_CLOSED", "已结束的选举不能再改时间", 409)

    log_audit(operator_id, "Configuration", "Reschedule voting window",
              target=row["title"], result=f"{new_start} → {new_end}")
    return True, None


def publish_results(election_id, operator_id=None, published_at=None):
    """公布结果：必须已结束、且只公布一次。返回 (publishedAt, None)。"""
    with connect() as conn:
        row = conn.execute("SELECT * FROM elections WHERE election_id = ?",
                           (int(election_id),)).fetchone()
        if row is None:
            return None, _err("ELECTION_NOT_FOUND", "选举不存在", 404)
        if row["status"] != "closed":
            return None, _err("ELECTION_NOT_CLOSED", "投票尚未结束，不能公布结果", 409)
        if row["results_published_at"]:
            return None, _err("ALREADY_PUBLISHED", "结果已经公布过了", 409)
        if not row["tally_hash"]:
            _store_tally(conn, int(election_id))

        stamp = _parse_iso(published_at) or _ts()
        try:
            conn.execute(
                "UPDATE elections SET results_published_at = ?, "
                "integrity_label = 'Results verified and published' WHERE election_id = ?",
                (stamp, int(election_id)),
            )
        except sqlite3.IntegrityError:
            return None, _err("ALREADY_PUBLISHED", "结果已经公布过了", 409)

    log_audit(operator_id, "Data", "Publish results", target=row["title"], result="Success")
    return _iso(stamp), None


def add_contest(election_id, title, kind="single", instruction="", position=0):
    """给选举加一个议题（开始投票后会被触发器拒绝）。"""
    try:
        with connect() as conn:
            cur = conn.execute(
                "INSERT INTO contests (election_id, title, kind, instruction, position) "
                "VALUES (?, ?, ?, ?, ?)",
                (int(election_id), title, kind, instruction, position),
            )
            return cur.lastrowid, None
    except sqlite3.IntegrityError as exc:
        if "CONFIG-LOCKED" in str(exc):
            return None, _err("CONFIG_LOCKED", "投票已开始，选票配置已冻结", 409)
        return None, _err("DUPLICATE", "该选举下已有同名议题", 409)


def add_candidate(contest_id, full_name, candidate_no=None, college="", year_of_study="",
                  slogan="", manifesto="", accent=""):
    """加候选人：同时建 candidates 档案和对应的 option，返回 (candidate_id, None)。"""
    try:
        with connect() as conn:
            cur = conn.execute(
                "INSERT INTO candidates (contest_id, candidate_no, full_name, college, "
                "year_of_study, slogan, manifesto, accent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (int(contest_id), candidate_no, full_name, college, year_of_study,
                 slogan, manifesto, accent),
            )
            candidate_id = cur.lastrowid
            meta = " · ".join(part for part in (
                f"No. {candidate_no}" if candidate_no else "",
                college, year_of_study) if part)
            position = conn.execute(
                "SELECT COUNT(*) AS n FROM options WHERE contest_id = ?", (int(contest_id),)
            ).fetchone()["n"]
            conn.execute(
                "INSERT INTO options (contest_id, candidate_id, label, description, meta, "
                "accent, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (int(contest_id), candidate_id, full_name, slogan, meta, accent, position),
            )
            return candidate_id, None
    except sqlite3.IntegrityError as exc:
        if "CONFIG-LOCKED" in str(exc):
            return None, _err("CONFIG_LOCKED", "投票已开始，候选人名单已冻结", 409)
        return None, _err("DUPLICATE", "该议题下已有同名候选人", 409)


def add_option(contest_id, label, description="", meta="", accent="", position=None):
    """给公投议题加选项（赞成 / 反对）。"""
    try:
        with connect() as conn:
            if position is None:
                position = conn.execute(
                    "SELECT COUNT(*) AS n FROM options WHERE contest_id = ?", (int(contest_id),)
                ).fetchone()["n"]
            cur = conn.execute(
                "INSERT INTO options (contest_id, label, description, meta, accent, position) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (int(contest_id), label, description, meta, accent, position),
            )
            return cur.lastrowid, None
    except sqlite3.IntegrityError as exc:
        if "CONFIG-LOCKED" in str(exc):
            return None, _err("CONFIG_LOCKED", "投票已开始，选项已冻结", 409)
        return None, _err("DUPLICATE", "该议题下已有同名选项", 409)


def set_candidate_status(candidate_id, status, operator_id=None):
    """退选 / 恢复参选。不删行 —— 已投给他的票必须继续能统计。"""
    if status not in ("active", "withdrawn"):
        return False, _err("VALIDATION_ERROR", "状态只能是 active 或 withdrawn", 422)
    with connect() as conn:
        cur = conn.execute("UPDATE candidates SET status = ? WHERE candidate_id = ?",
                           (status, int(candidate_id)))
        if cur.rowcount == 0:
            return False, _err("NOT_FOUND", "候选人不存在", 404)
        # 候选人退选 = 对应选项停用；否则新选票上仍会出现已退选的人
        conn.execute("UPDATE options SET status = ? WHERE candidate_id = ?",
                     (status, int(candidate_id)))
    log_audit(operator_id, "Configuration", f"Candidate {status}",
              target=f"candidate:{candidate_id}")
    return True, None


# ============================================================
# 管理端：概览
# ============================================================

def get_admin_overview():
    """管理台首屏：统计卡 + 投票率曲线 + 选举表 + 最近动态 + 系统状态。"""
    elections = list_elections()
    active_election = next((item for item in elections if item["status"] == "active"), None)
    active_ids = [int(active_election["id"])] if active_election else []
    with connect() as conn:
        registered = conn.execute(
            "SELECT COUNT(*) AS n FROM users WHERE role = 'voter' AND is_active = 1"
        ).fetchone()["n"]
        total_ballots = conn.execute("SELECT COUNT(*) AS n FROM ballots").fetchone()["n"]

    # 与选举总览保持同一口径：分母是 eligible_voters，不是系统里的账号数
    if active_election:
        registered = active_election["eligibleVoters"]
        active_ballots = active_election["ballotsCast"]
        turnout = active_election["turnout"]
    else:
        active_ballots = 0
        turnout = 0.0

    return {
        "stats": {
            "activeElections": len(active_ids),
            "registeredVoters": registered,
            "ballotsCast": active_ballots,
            "turnout": turnout,
            "openIncidents": 0,
        },
        "turnoutSeries": get_turnout_series(active_ids[0]) if active_ids else [],
        "elections": elections,
        "activity": _activity_feed(),
        "system": {
            "status": "healthy",
            "uptime": "-",
            "lastBackup": _iso(_db_mtime()),
            "integrity": "verified",
            "totalBallots": total_ballots,
        },
    }


def _db_mtime():
    try:
        moment = datetime.fromtimestamp(os.path.getmtime(DB_PATH), timezone.utc)
        return _ts(moment.replace(tzinfo=None))
    except OSError:
        return None


def _activity_feed(limit=5):
    """最近动态：从审计日志取，映射成前端要的 {type, text, time}。"""
    tone = {"Configuration": "success", "Voting": "vote", "Data": "info",
            "Security": "warning", "System": "info"}
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM audit_logs ORDER BY created_at DESC, log_id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    feed = []
    for row in rows:
        text = row["action"] + (f" · {row['target']}" if row["target"] else "")
        try:
            local = datetime.strptime(row["created_at"], "%Y-%m-%d %H:%M:%S") +                 timedelta(hours=8)
            clock = local.strftime("%H:%M")
        except (TypeError, ValueError):
            clock = (row["created_at"] or "")[11:16]
        feed.append({"type": tone.get(row["category"], "info"),
                     "text": text, "time": clock})
    return feed


# ============================================================
# 审计日志
# ============================================================

def log_audit(actor_id, category, action, target="", result="Success", ip="",
              created_at=None):
    """
    写一条审计。actor_id 为 None 时记为"匿名/系统"——
    投票动作必须这样记，否则日志时间戳会泄露谁投的票。
    created_at 仅供导入演示数据时指定历史时间。
    """
    if category not in AUDIT_CATEGORIES:
        category = "System"
    stamp = created_at or _ts()
    with connect() as conn:
        name, role = "", ""
        if actor_id:
            row = conn.execute("SELECT full_name, role, title FROM users WHERE user_id = ?",
                               (actor_id,)).fetchone()
            if row:
                name, role = row["full_name"], row["title"] or row["role"]
        conn.execute(
            "INSERT INTO audit_logs (actor_id, actor_name, actor_role, category, action, "
            "target, result, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (actor_id, name, role, category, action, target, result, ip, stamp),
        )


def get_audit_logs(category=None, query=None, limit=200):
    """审计列表，支持类别过滤 + 全文搜索（操作人 / 动作 / 对象 / IP）。"""
    where = " WHERE 1 = 1"
    params = []
    if category and category != "all":
        where += " AND category = ?"
        params.append(category)
    if query:
        like = f"%{query.strip()}%"
        where += " AND (actor_name LIKE ? OR action LIKE ? OR target LIKE ? OR ip LIKE ?)"
        params.extend([like] * 4)

    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM audit_logs" + where +
            " ORDER BY created_at DESC, log_id DESC LIMIT ?",
            params + [int(limit)],
        ).fetchall()
        total = conn.execute(
            "SELECT COUNT(*) AS n FROM audit_logs" + where, params
        ).fetchone()["n"]

    return {
        "items": [{
            "id": str(row["log_id"]),
            "time": _iso(row["created_at"]),
            "actor": row["actor_name"] or "System",
            "actorRole": row["actor_role"] or "-",
            "category": row["category"],
            "action": row["action"],
            "target": row["target"],
            "result": row["result"],
            "ip": row["ip"],
        } for row in rows],
        "total": total,
        "categories": list(AUDIT_CATEGORIES),
    }


# ============================================================
# 命令行：python db/database.py [init|passwd <用户名> <新密码>|stats]
# ============================================================

def _main(argv):
    command = argv[1] if len(argv) > 1 else "init"
    if command == "init":
        force = "--force" in argv
        init_db(force=force)
        admin = ensure_admin()
        print(f"数据库：{DB_PATH}" + ("（已删库重建）" if force else ""))
        print("表结构已就绪。" + ("已创建初始管理员。" if admin else ""))
    elif command == "passwd" and len(argv) >= 4:
        print("密码已更新。" if set_password(argv[2], argv[3]) else "用户不存在。")
    elif command == "stats":
        overview = get_admin_overview()
        print(f"选举 {len(overview['elections'])} 场，"
              f"进行中 {overview['stats']['activeElections']} 场，"
              f"选民 {overview['stats']['registeredVoters']} 人，"
              f"选票合计 {overview['system']['totalBallots']} 张")
        for election in overview["elections"]:
            print(f"  [{election['status']:8}] {election['title']} "
                  f"({election['ballotsCast']}/{election['eligibleVoters']}, {election['turnout']}%)")
    else:
        print(__doc__)
        print("用法：python database.py [init | passwd <用户名> <新密码> | stats]")


if __name__ == "__main__":
    _main(sys.argv)
