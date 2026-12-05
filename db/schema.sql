-- ============================================================
-- EMVS v2 —— 选举管理与投票系统 数据库结构（SQLite）
-- ============================================================
-- 这一版按 Frontend/ 多页前端（以及 legacy/v2_standalone）使用的数据结构重建：
--   一场选举 = 多个议题（contest），每个议题 = 多个选项（option）
--   候选人只是"选项"的一种，公投议题的选项没有候选人档案
--
-- 9 张表，一条业务链路对应一张表：
--   users           账户（选民 + 管理员，登录标识为学号或用户名）
--   elections       选举（状态机 + 投票时间窗 + 结果发布）
--   contests        议题（一场选举下的一问，单选 / 是-否）
--   candidates      候选人档案（姓名、编号、学院、年级、口号、政纲）
--   options         选项（候选人或"赞成/反对"，投票直接选它）
--   ballots         谁投过（一人一票 + 回执码）—— 唯一含身份的投票记录
--   votes           投了什么（匿名，不含 user_id，不含时间）
--   audit_logs      审计日志（只追加）
--   mfa_challenges  管理员二次验证挑战（一次性、有有效期）
--
-- 3 条安全边界（答辩重点）：
--   1) 身份与选票物理分离：ballots 有 user_id，votes 没有，且 votes 无任何时间戳
--      —— 无法用时间戳把"谁"和"投了什么"对起来
--   2) 一人一票由 UNIQUE(user_id, election_id) 保证，不依赖应用层判断
--   3) 状态机、投票时间窗、配置冻结全部下沉为触发器，绕过应用直接写 SQL 也会被拒
--
-- 时间约定：全部 UTC，格式 'YYYY-MM-DD HH:MM:SS'。
--   datetime('now') 本身就是 UTC，与前端 ISO-8601（带 Z）一致，不会差 8 小时。
-- ============================================================

PRAGMA foreign_keys = ON;


-- ------------------------------------------------------------
-- 1. users 账户
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    username       TEXT    NOT NULL COLLATE NOCASE UNIQUE,  -- 登录名（选民即学号，管理员为 admin）
    student_id     TEXT    UNIQUE,                          -- 学号：一个学号只能有一个账号
    full_name      TEXT    NOT NULL,
    role           TEXT    NOT NULL CHECK (role IN ('voter', 'admin')),
    college        TEXT    NOT NULL DEFAULT '',             -- 学院（前端展示，不参与资格判定）
    year_of_study  TEXT    NOT NULL DEFAULT '',             -- Year 3
    email          TEXT    NOT NULL DEFAULT '',
    title          TEXT    NOT NULL DEFAULT '',             -- 管理员职务，如 Election Officer
    department     TEXT    NOT NULL DEFAULT '',
    password_hash  TEXT    NOT NULL,                        -- pbkdf2_sha256 + 每账号随机盐
    mfa_enabled    INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0, 1)),
    mfa_pin_hash   TEXT    NOT NULL DEFAULT '',             -- 固定验证码（演示用，不存明文）
    failed_logins  INTEGER NOT NULL DEFAULT 0,              -- 连续失败次数（登录成功清零）
    locked_until   TEXT,                                    -- 锁定截止时间（UTC）
    is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    -- 管理员不需要学号，选民必须有
    CHECK (role = 'admin' OR student_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role, is_active);


-- ------------------------------------------------------------
-- 2. elections 选举
-- ------------------------------------------------------------
-- status 是"管理员动作"，不是"时间推导"：
--   draft    草稿，只有管理员可见，可自由改配置
--   upcoming 已排期（名单已定），等开始时间
--   active   已开放投票
--   closed   已结束，等待/已发布结果
-- 能不能真的投票由触发器同时看 status 和 [starts_at, ends_at]。
CREATE TABLE IF NOT EXISTS elections (
    election_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    title           TEXT    NOT NULL,
    short_title     TEXT    NOT NULL DEFAULT '',
    type            TEXT    NOT NULL DEFAULT 'Other'
                    CHECK (type IN ('Student Council', 'By-election', 'Referendum', 'Other')),
    status          TEXT    NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'upcoming', 'active', 'closed')),
    starts_at       TEXT    NOT NULL,
    ends_at         TEXT    NOT NULL,
    constituency    TEXT    NOT NULL DEFAULT 'All students', -- 选区（描述性字段）
    eligibility     TEXT    NOT NULL DEFAULT '',             -- 投票资格说明
    summary         TEXT    NOT NULL DEFAULT '',
    eligible_voters INTEGER NOT NULL DEFAULT 0 CHECK (eligible_voters >= 0), -- 应投人数，投票率的分母
    integrity_code  TEXT    NOT NULL DEFAULT '',             -- 前端展示的配置版本号/校验码
    integrity_label TEXT    NOT NULL DEFAULT '',
    tally_hash      TEXT    NOT NULL DEFAULT '',             -- 结束投票时固化的计票快照 SHA-256
    tally_generated_at TEXT,                                 -- 计票快照生成时间（UTC）
    results_published_at TEXT,                               -- 非空 = 结果已对选民公开
    created_by      INTEGER REFERENCES users (user_id),
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_elections_status ON elections (status, starts_at);


-- ------------------------------------------------------------
-- 3. contests 议题
-- ------------------------------------------------------------
-- 一场选举可以有多个议题，例如"选主席" + "图书馆开放时间公投"。
-- 前端把每个议题渲染成选票上独立的一问。
CREATE TABLE IF NOT EXISTS contests (
    contest_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    election_id INTEGER NOT NULL REFERENCES elections (election_id) ON DELETE CASCADE,
    title       TEXT    NOT NULL,
    kind        TEXT    NOT NULL DEFAULT 'single'
                CHECK (kind IN ('single', 'yesno')),   -- 单选 / 是-否公投
    instruction TEXT    NOT NULL DEFAULT '',
    position    INTEGER NOT NULL DEFAULT 0,            -- 在选票上的顺序
    UNIQUE (election_id, title),
    UNIQUE (contest_id, election_id)                    -- 供 votes 做复合外键
);

CREATE INDEX IF NOT EXISTS idx_contests_election ON contests (election_id, position);


-- ------------------------------------------------------------
-- 4. candidates 候选人档案
-- ------------------------------------------------------------
-- 只有"选人"的议题才有候选人；公投议题（yesno）直接写 options，不建候选人。
CREATE TABLE IF NOT EXISTS candidates (
    candidate_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    contest_id     INTEGER NOT NULL REFERENCES contests (contest_id) ON DELETE CASCADE,
    candidate_no   INTEGER,                              -- 选票上的编号，如 No.1
    full_name      TEXT    NOT NULL,
    college        TEXT    NOT NULL DEFAULT '',
    year_of_study  TEXT    NOT NULL DEFAULT '',
    slogan         TEXT    NOT NULL DEFAULT '',
    manifesto      TEXT    NOT NULL DEFAULT '',
    accent         TEXT    NOT NULL DEFAULT '',          -- 前端配色
    status         TEXT    NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'withdrawn')),  -- 退选不删行，已投的票仍要能统计
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (contest_id, full_name),
    UNIQUE (candidate_id, contest_id)
);


-- ------------------------------------------------------------
-- 5. options 选项
-- ------------------------------------------------------------
-- 投票指向的永远是 option，不是 candidate。
-- 这样"选人"和"公投"用同一张票表统计，计票逻辑只有一份。
-- candidate_id 为空 = 公投选项（赞成 / 反对）。
CREATE TABLE IF NOT EXISTS options (
    option_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    contest_id   INTEGER NOT NULL REFERENCES contests (contest_id) ON DELETE CASCADE,
    candidate_id INTEGER,
    label        TEXT    NOT NULL,                       -- 选项文字："Emily Chen" / "Extend library hours"
    description  TEXT    NOT NULL DEFAULT '',
    meta         TEXT    NOT NULL DEFAULT '',
    accent       TEXT    NOT NULL DEFAULT '',
    position     INTEGER NOT NULL DEFAULT 0,
    status       TEXT    NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'withdrawn')),  -- 退选/停用后不再出现在新选票上
    UNIQUE (contest_id, label),
    UNIQUE (option_id, contest_id),                      -- 供 votes 做复合外键
    FOREIGN KEY (candidate_id, contest_id)
        REFERENCES candidates (candidate_id, contest_id)
);

CREATE INDEX IF NOT EXISTS idx_options_contest ON options (contest_id, position);


-- ------------------------------------------------------------
-- 6. ballots 领票记录（谁投过）
-- ------------------------------------------------------------
-- 这是唯一把"身份"和"投票行为"放在一起的表，且只记"投过"，不记投给谁。
-- UNIQUE(user_id, election_id) = 一人一票的数据库级保证。
CREATE TABLE IF NOT EXISTS ballots (
    ballot_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users (user_id),
    election_id    INTEGER NOT NULL REFERENCES elections (election_id) ON DELETE CASCADE,
    receipt_code   TEXT    NOT NULL UNIQUE,              -- 回执码，选民可凭它核对"我的票被接收了"
    ballot_version TEXT    NOT NULL DEFAULT 'v1',        -- 投票时的选票版本
    status         TEXT    NOT NULL DEFAULT 'accepted'
                   CHECK (status IN ('accepted', 'review')),
    idempotency_key TEXT,                               -- 前端重试同一请求时返回同一张回执
    payload_hash    TEXT   NOT NULL DEFAULT '',          -- 幂等键对应选票内容的指纹
    cast_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (user_id, election_id),
    UNIQUE (idempotency_key, user_id, election_id)       -- 幂等键只在"本人 + 本场"内生效
);

CREATE INDEX IF NOT EXISTS idx_ballots_election ON ballots (election_id, cast_at);


-- ------------------------------------------------------------
-- 7. votes 匿名选票
-- ------------------------------------------------------------
-- 注意这里没有 user_id，也没有 cast_at —— 这是刻意的：
--   只要 votes 里出现任何一个能与 ballots 对齐的时间/编号，匿名性就被一句话 JOIN 破掉。
-- ballot_token 是同一次提交的 N 行共享的随机串，只用于"一张票对每个议题只能有一行"，
-- 不写进任何别的表，因此无法反查投票人。
CREATE TABLE IF NOT EXISTS votes (
    vote_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    election_id  INTEGER NOT NULL,
    contest_id   INTEGER NOT NULL,
    option_id    INTEGER,                                -- NULL = 该议题弃权（空白票）
    ballot_token TEXT    NOT NULL,
    UNIQUE (contest_id, ballot_token),
    FOREIGN KEY (contest_id, election_id)
        REFERENCES contests (contest_id, election_id),
    FOREIGN KEY (option_id, contest_id)
        REFERENCES options (option_id, contest_id)
);

CREATE INDEX IF NOT EXISTS idx_votes_contest ON votes (contest_id, option_id);


-- ------------------------------------------------------------
-- 8. audit_logs 审计日志（只追加）
-- ------------------------------------------------------------
-- 字段与前端"审计"页一一对应：时间 / 操作人 / 角色 / 类别 / 动作 / 对象 / 结果 / IP
CREATE TABLE IF NOT EXISTS audit_logs (
    log_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id   INTEGER REFERENCES users (user_id),
    actor_name TEXT    NOT NULL DEFAULT '',              -- 快照：账号改名/删除后仍可追溯
    actor_role TEXT    NOT NULL DEFAULT '',
    category   TEXT    NOT NULL
               CHECK (category IN ('Configuration', 'Voting', 'Data', 'Security', 'System')),
    action     TEXT    NOT NULL,
    target     TEXT    NOT NULL DEFAULT '',
    result     TEXT    NOT NULL DEFAULT 'Success',
    ip         TEXT    NOT NULL DEFAULT '',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_category ON audit_logs (category, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs (created_at);


-- ------------------------------------------------------------
-- 9. mfa_challenges 管理员二次验证
-- ------------------------------------------------------------
-- 只存验证码的哈希，不存明文；一次性消费；5 分钟过期。
CREATE TABLE IF NOT EXISTS mfa_challenges (
    challenge_id TEXT    PRIMARY KEY,                    -- 随机串，返回给前端
    user_id      INTEGER NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    code_hash    TEXT    NOT NULL,
    attempts     INTEGER NOT NULL DEFAULT 0,
    expires_at   TEXT    NOT NULL,
    consumed_at  TEXT
);


-- ============================================================
-- 触发器：把规则放在数据旁边，绕过应用也改不了
-- ============================================================

-- 9.1 领票校验：只有 active + 在时间窗内 + 账号正常 + 角色是选民，才允许写 ballots
CREATE TRIGGER IF NOT EXISTS trg_ballots_window
BEFORE INSERT ON ballots
BEGIN
    SELECT RAISE(ABORT, 'ELECTION-NOT-OPEN')
     WHERE NOT EXISTS (SELECT 1 FROM elections
                        WHERE election_id = NEW.election_id AND status = 'active');
    SELECT RAISE(ABORT, 'OUTSIDE-VOTING-WINDOW')
     WHERE NOT EXISTS (SELECT 1 FROM elections
                        WHERE election_id = NEW.election_id
                          AND datetime('now') BETWEEN starts_at AND ends_at);
    SELECT RAISE(ABORT, 'NOT-A-VOTER')
     WHERE NOT EXISTS (SELECT 1 FROM users
                        WHERE user_id = NEW.user_id AND role = 'voter');
    SELECT RAISE(ABORT, 'ACCOUNT-DISABLED')
     WHERE NOT EXISTS (SELECT 1 FROM users
                        WHERE user_id = NEW.user_id AND is_active = 1);
END;

-- 9.2 投过票的记录不能删（否则可以"删掉记录再投一次"）
CREATE TRIGGER IF NOT EXISTS trg_ballots_no_delete
BEFORE DELETE ON ballots
BEGIN
    SELECT RAISE(ABORT, 'BALLOT-IMMUTABLE');
END;

-- 9.3 匿名选票同样只能追加：改票、删票一律拒绝
CREATE TRIGGER IF NOT EXISTS trg_votes_no_update
BEFORE UPDATE ON votes
BEGIN
    SELECT RAISE(ABORT, 'VOTE-IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS trg_votes_no_delete
BEFORE DELETE ON votes
BEGIN
    SELECT RAISE(ABORT, 'VOTE-IMMUTABLE');
END;

-- 9.4 直接往 votes 塞票也要过同样的窗口校验
CREATE TRIGGER IF NOT EXISTS trg_votes_window
BEFORE INSERT ON votes
BEGIN
    SELECT RAISE(ABORT, 'ELECTION-NOT-OPEN')
     WHERE NOT EXISTS (SELECT 1 FROM elections
                        WHERE election_id = NEW.election_id AND status = 'active');
    SELECT RAISE(ABORT, 'OUTSIDE-VOTING-WINDOW')
     WHERE NOT EXISTS (SELECT 1 FROM elections
                        WHERE election_id = NEW.election_id
                          AND datetime('now') BETWEEN starts_at AND ends_at);
END;

-- 9.5 状态只能单向前进：draft → upcoming → active → closed
--     禁止回退（closed → active），也禁止跳跃（draft → closed）
CREATE TRIGGER IF NOT EXISTS trg_elections_status_forward
BEFORE UPDATE OF status ON elections
WHEN NEW.status <> OLD.status
BEGIN
    SELECT RAISE(ABORT, 'ELECTION-STATE')
     WHERE NOT (
            (OLD.status = 'draft'    AND NEW.status = 'upcoming')
         OR (OLD.status = 'upcoming' AND NEW.status = 'active')
         OR (OLD.status = 'active'   AND NEW.status = 'closed')
     );
END;

-- 9.6 结束之后不能再改时间窗（否则等于给已结束的选举加时）
CREATE TRIGGER IF NOT EXISTS trg_elections_time_locked
BEFORE UPDATE OF starts_at, ends_at ON elections
WHEN OLD.status = 'closed'
 AND (NEW.starts_at <> OLD.starts_at OR NEW.ends_at <> OLD.ends_at)
BEGIN
    SELECT RAISE(ABORT, 'ELECTION-CLOSED');
END;

-- 9.7 开始投票后选票配置冻结：还能改文案/退选，但不能新增或删除
CREATE TRIGGER IF NOT EXISTS trg_contests_frozen
BEFORE INSERT ON contests
WHEN (SELECT status FROM elections WHERE election_id = NEW.election_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_contests_no_delete
BEFORE DELETE ON contests
WHEN (SELECT status FROM elections WHERE election_id = OLD.election_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_candidates_frozen
BEFORE INSERT ON candidates
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = NEW.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_candidates_no_delete
BEFORE DELETE ON candidates
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = OLD.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_options_frozen
BEFORE INSERT ON options
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = NEW.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_options_no_delete
BEFORE DELETE ON options
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = OLD.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

-- 9.7b 开始投票后，候选人/选项的"文案字段"也不能改；status 仍可改（退选/恢复）
CREATE TRIGGER IF NOT EXISTS trg_candidates_edit_frozen
BEFORE UPDATE OF full_name, candidate_no, college, year_of_study, slogan, manifesto, accent
ON candidates
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = OLD.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

CREATE TRIGGER IF NOT EXISTS trg_options_edit_frozen
BEFORE UPDATE OF label, description, meta, accent, position, candidate_id ON options
WHEN (SELECT e.status FROM elections e JOIN contests c ON c.election_id = e.election_id
       WHERE c.contest_id = OLD.contest_id) IN ('active', 'closed')
BEGIN
    SELECT RAISE(ABORT, 'CONFIG-LOCKED');
END;

-- 9.8 结果发布只能一次，且必须已结束 + 已生成计票快照
CREATE TRIGGER IF NOT EXISTS trg_results_publish_once
BEFORE UPDATE OF results_published_at ON elections
WHEN NEW.results_published_at IS NOT NULL
 AND (OLD.results_published_at IS NOT NULL
      OR OLD.status <> 'closed'
      OR OLD.tally_hash = '')
BEGIN
    SELECT RAISE(ABORT, 'PUBLISH-NOT-ALLOWED');
END;

-- 9.8b 已发布的结果不能被撤回（把时间戳改回 NULL）
CREATE TRIGGER IF NOT EXISTS trg_results_no_unpublish
BEFORE UPDATE OF results_published_at ON elections
WHEN OLD.results_published_at IS NOT NULL AND NEW.results_published_at IS NULL
BEGIN
    SELECT RAISE(ABORT, 'PUBLISH-LOCKED');
END;

-- 9.8c 发布后计票快照冻结
CREATE TRIGGER IF NOT EXISTS trg_tally_frozen
BEFORE UPDATE OF tally_hash ON elections
WHEN OLD.results_published_at IS NOT NULL AND NEW.tally_hash IS NOT OLD.tally_hash
BEGIN
    SELECT RAISE(ABORT, 'PUBLISH-LOCKED');
END;

-- 9.9 审计日志只追加
CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
BEFORE UPDATE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'AUDIT-APPEND-ONLY');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
BEFORE DELETE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'AUDIT-APPEND-ONLY');
END;


-- ============================================================
-- 视图：把口径（状态、票数、投票率）定义在数据库里，前后端共用一套算法
-- ============================================================

-- 10.1 选举总览：结案状态 + 议题数 + 候选人数 + 已投票数 + 投票率
-- effective_status 是给前端看的"实际状态"：
--   draft / upcoming / closed 原样返回 —— 开放投票必须由管理员点一次，
--   到点不会自动开票（避免候选人名单还在审核时自动开票，也避免"状态"和"实际"
--   两个真相打架）。时间窗是第二道闸：管理员开了，但还没到 starts_at，仍然投不了。
--   status='active' 时按时间细分：没到点显示 upcoming，过了 ends_at 显示 closed。
CREATE VIEW IF NOT EXISTS v_election_overview AS
SELECT
    e.*,
    CASE
        WHEN e.status IN ('draft', 'upcoming', 'closed') THEN e.status
        WHEN datetime('now') <  e.starts_at              THEN 'upcoming'
        WHEN datetime('now') >= e.ends_at                THEN 'closed'
        ELSE 'active'
    END AS effective_status,
    (SELECT COUNT(*) FROM contests c
      WHERE c.election_id = e.election_id)                       AS contest_count,
    (SELECT COUNT(*) FROM candidates cd JOIN contests c2
        ON c2.contest_id = cd.contest_id
      WHERE c2.election_id = e.election_id
        AND cd.status = 'active')                                AS candidate_count,
    (SELECT COUNT(*) FROM ballots b
      WHERE b.election_id = e.election_id)                       AS ballots_cast,
    CASE WHEN e.eligible_voters > 0 THEN
        ROUND(100.0 * (SELECT COUNT(*) FROM ballots b
                        WHERE b.election_id = e.election_id)
              / e.eligible_voters, 1)
    ELSE 0.0 END                                                 AS turnout_pct
FROM elections e;

-- 10.2 每个议题每个选项的得票数（含 0 票选项）
CREATE VIEW IF NOT EXISTS v_option_results AS
SELECT
    c.contest_id,
    c.election_id,
    c.title       AS contest_title,
    o.option_id,
    o.label,
    o.candidate_id,
    o.position,
    COUNT(v.vote_id) AS votes
FROM contests c
JOIN options o ON o.contest_id = c.contest_id
LEFT JOIN votes v ON v.option_id = o.option_id AND v.contest_id = c.contest_id
GROUP BY o.option_id;

-- 10.3 每个议题的有效票 / 空白票
CREATE VIEW IF NOT EXISTS v_contest_turnout AS
SELECT
    c.contest_id,
    c.election_id,
    COUNT(v.vote_id)                                          AS marks,
    SUM(CASE WHEN v.option_id IS NULL THEN 1 ELSE 0 END)       AS blank_votes
FROM contests c
LEFT JOIN votes v ON v.contest_id = c.contest_id
GROUP BY c.contest_id;
