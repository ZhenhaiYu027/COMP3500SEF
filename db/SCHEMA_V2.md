# EMVS v2 数据库说明（给后端同学对接用）

对应前端：`Frontend/` 下的多页版本（index / login / home / ballot / admin ...）。
旧单文件版本保存在 `legacy/v2_standalone/EMVS_standalone.html`，字段形状一致。
前端默认走 mock 数据；页面只调用 `EMVS.api.*`，后端就绪后在 `core.js` 替换实现即可。

本目录主要文件：

| 文件 | 作用 |
|---|---|
| `schema.sql` | 表结构 + 视图 + 触发器（9 表 / 3 视图 / 20 触发器） |
| `database.py` | 数据访问层，**只返回前端要的形状**，直接 `jsonify()` 即可 |
| `emvs.db` | 已灌好演示数据的 SQLite 库 |

```bash
python db/database.py init                 # 建表 + 创建初始管理员（幂等，不删数据）
python db/database.py passwd admin 新密码   # 管理员忘记密码（界面没入口）
python db/database.py stats               # 看选举与投票概况
python db/seed_demo.py                    # 空库时灌演示数据
python db/seed_demo.py --force            # 删库重灌（推荐）
python db/selftest.py                     # 19 项约束测试
python db/export_fixtures.py              # 导出 API 样例
```

初始管理员：`admin` / `Admin@2026`，二次验证码 `246810`（与前端 mock 一致）。
改初始值：启动前设 `EMVS_ADMIN_USER` / `EMVS_ADMIN_PASSWORD`。


## 一、为什么是这 9 张表

前端的数据模型是「一场选举 → 多个议题 → 每个议题多个选项」，所以不能再用
「选举 → 候选人」的两层结构：公投议题（延长图书馆开放时间）根本没有候选人。

| 表 | 一行代表什么 | 关键约束 |
|---|---|---|
| `users` | 一个账号（选民或管理员） | `student_id` 唯一 → 一个学号只能有一个账号；`username` NOCASE 唯一 |
| `elections` | 一场选举 | 状态只能是 `draft/upcoming/active/closed`；`ends_at > starts_at`；结束时写 `tally_hash` |
| `contests` | 一场选举里的一个议题 | 同场选举不允许同名议题 |
| `candidates` | 候选人档案（编号/学院/年级/口号/政纲） | 同议题不允许同名；退选改 `status`，**不删行** |
| `options` | 选票上的一个可选项 | `status='withdrawn'` 后不再出现在新选票；投票指向 option |
| `ballots` | 一次领票 = 谁投过 | `UNIQUE(user_id, election_id)` → 一人一票；`UNIQUE(idempotency_key, user_id, election_id)` |
| `votes` | 一个议题上的一次选择 | **没有 user_id，没有时间戳**；`option_id IS NULL` = 弃权 |
| `audit_logs` | 一条审计 | 触发器禁止 UPDATE / DELETE |
| `mfa_challenges` | 一次管理员二次验证 | 一次性、5 分钟过期、只存哈希 |

`candidates` 和 `options` 分开是有意的：候选人是「人」，公投选项是「方案」。
把两者塞进一张表，计票虽然能用，但"候选人名单"就没法单独查询、退选也无处表达。

---

## 二、前端字段 ← 数据库列

`database.py` 已经做完这一层映射，后端不用再拼字段。

### 选举摘要（`GET /api/elections` 的每一项）

| 前端字段 | 来源 |
|---|---|
| `id` (string) | `elections.election_id` |
| `title` / `shortTitle` | `title` / `short_title` |
| `type` | `type`（Student Council / By-election / Referendum / Other） |
| `status` | **`v_election_overview.effective_status`**（不是 `elections.status`） |
| `startsAt` / `endsAt` | ISO-8601 UTC，如 `2026-10-23T10:00:00Z` |
| `constituency` / `eligibility` / `summary` | 同名文本列 |
| `eligibleVoters` | `eligible_voters`（投票率的分母） |
| `ballotsCast` | 实时统计 `COUNT(ballots)` |
| `turnout` | `ballotsCast / eligibleVoters × 100`，保留 1 位 |
| `resultsPublished` | `results_published_at IS NOT NULL` |
| `candidateCount` / `contestCount` | 实时统计 |

### 选举详情 / 选票

| 前端 | 数据库 |
|---|---|
| `contests[].id` | `contests.contest_id`（字符串） |
| `contests[].kind` | `single` / `yesno` |
| `options[].id` | `options.option_id`（字符串，**提交选票时用它**） |
| `options[].candidateId` | `options.candidate_id`，公投选项为 `null` |
| `options[].status` | `options.status`（active / withdrawn；退选候选人不会出现在新选票） |
| `candidates[].number` | `candidates.candidate_no` |
| `results.integrityCode` | `elections.tally_hash` 格式化；未结束时回退到 `integrity_code` |

### 投票提交

前端发 `POST /elections/<id>/ballots`，body 是
`{"answers": {"<contestId>": <optionId> | null}}`，外加 `Idempotency-Key` 头。
`null` = 该议题弃权。`cast_ballot()` 会校验每个议题都作答、选项属于该议题。

---

## 三、接口 ↔ 函数对照

| 接口 | `database.py` | 返回 |
|---|---|---|
| `POST /auth/login` | `authenticate(identifier, password, role)` | `(user, err)`；管理员还需走 MFA |
| `POST /auth/mfa/verify` | `verify_mfa_challenge(challenge_id, code)` | `(user, err)` |
| `POST /auth/logout` | —（清 Flask session） | |
| `GET /elections` | `list_elections()` | `{"items": [...], "serverTime": ...}` |
| `GET /elections/<id>` | `get_election(id)` | 详情，找不到返回 `None` → 404 |
| `GET /elections/<id>/ballot` | `get_ballot(user_id, id)` | `(ballot, err)` |
| `GET /elections/<id>/voting-status` | `get_voting_status(user_id, id)` | `{hasVoted, receipt, castAt, ...}` |
| `POST /elections/<id>/ballots` | `cast_ballot(user_id, id, answers, key)` | `(receipt, err)` |
| `GET /elections/<id>/results` | `get_results(id)` | `(payload, err)`，未公布返回 409 |
| `GET /admin/overview` | `get_admin_overview()` | 统计卡 + 曲线 + 选举表 + 动态 |
| `GET /admin/elections/<id>/results` | `get_results(id, require_published=False)` | 管理员可预览未公布结果 |
| `POST /admin/elections` | `create_election(payload, admin_id)` | `(summary, err)` |
| `POST /admin/elections/<id>/publish` | `publish_results(id, admin_id)` | `(publishedAt, err)` |
| `GET /admin/audit-logs` | `get_audit_logs(category, query)` | `{items, total, categories}` |

错误统一是 `{"error": {"code": ..., "message": ..., "details": ...}}`，
`err` 里已经带了 `code / message / status`，直接照着拼响应即可：

```python
user, err = db.authenticate(identifier, password, role)
if err:
    return jsonify({"error": {k: err[k] for k in ("code", "message", "details")}}), err["status"]
```

错误码清单：`INVALID_CREDENTIALS` `WRONG_ROLE` `ACCOUNT_LOCKED` `ACCOUNT_DISABLED`
`MFA_INVALID` `MFA_EXPIRED` `ELECTION_NOT_FOUND` `ELECTION_NOT_OPEN` `ALREADY_VOTED`
`INCOMPLETE_BALLOT` `INVALID_OPTION` `IDEMPOTENCY_KEY_REQUIRED` `IDEMPOTENCY_CONFLICT`
`RESULTS_NOT_PUBLISHED` `ELECTION_NOT_CLOSED` `ALREADY_PUBLISHED`
`CONFIG_LOCKED` `CONFIG_EMPTY` `ELECTION_STATE`。

---

## 四、三条安全边界

1. **身份与选票物理分离。**
   `ballots` 记「谁在什么时候投了」，`votes` 记「某个议题选了什么」。
   `votes` 里既没有 `user_id`，也**没有任何时间戳** —— 没有可对齐的字段，
   一句 JOIN 反查不出"张三投给了谁"。`ballots` 里也没有 `option_id`。
2. **一人一票不靠代码。**
   `UNIQUE(user_id, election_id)` 是硬约束，即使应用层判断被绕过也写不进第二张。
3. **规则下沉到数据库。**
   时间窗、状态机、开始投票后冻结名单、选票不可改不可删、审计只追加，
   全部是触发器。用 sqlite3 命令行直接 UPDATE 一样会被拒绝。

---

## 五、几个刻意的取舍（报告里可以直接写）

- **`upcoming` 不会自动变成 `active`。** 到点也需要管理员点一次"开启投票"。
  否则"候选人名单还在审"的选举会自己开票。时间窗是第二道闸：
  管理员开了但没到 `starts_at`，触发器同样拒绝写入。
- **`byConstituency` 返回空数组。** 匿名票里没有学院信息，按学院拆票就等于
  把票和身份重新绑上。前端对空数组有兜底（表格显示 0 行），不会报错。
- **`invalidVotes` 恒为 0。** 格式错、选项越界、漏答议题在写库前就被拒了，
  库里不可能存在无效票，所以这个数没有来源。
- **投票率的分母是 `eligible_voters`**（管理员建选举时填的应投人数），
  不是系统里的账号数 —— 不是所有学生都会注册。
- **时间统一 UTC。** `datetime('now')` 本身就是 UTC，与前端 `toISOString()` 一致。
  以前用 `localtime` 会和前端差 8 小时，`new Date()` 一算就错。管理台的
  投票进度/最近动态在 API 层按 UTC+8（校园时区）分桶和显示，数据库仍然存 UTC。
- **审计里的投票动作没有操作人。** 记成 `System`，只留"某场选举收到一张票"。
  若记 `user_id`，审计日志的时间戳立刻就能反查身份。
- **计票结果在结束时固化。** `set_election_status(closed)` 会把规范化计票 JSON 的
  SHA-256 写进 `elections.tally_hash`；发布后 `tally_hash` 与 `results_published_at`
  都被触发器冻结，改票/改结果/撤回发布都会被拒绝。
- **幂等键按"人 + 选举"隔离。** 同一个 key 只在同一个选民、同一场选举内重放；
  同键换答案返回 `IDEMPOTENCY_CONFLICT`，不会被当成新票。
- **退选同步停用选项。** 候选人 `status` 改成 `withdrawn` 时，对应 `options.status`
  一起改；新选票只读取 active 选项，历史票仍保留并参与计票。

---

## 六、改 schema 之后怎么办

`CREATE TABLE IF NOT EXISTS` 不会给已存在的表补列。改了 `schema.sql` 就删库重建：

```bash
python db/database.py init --force      # 或者在 Python 里 db.init_db(force=True)
```

注意：`votes` / `ballots` / `audit_logs` 都被触发器保护，删不掉记录，只能整库重建。
这是有意的 —— 能删的选票就不叫选票了。
