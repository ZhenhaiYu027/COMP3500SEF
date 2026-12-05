/* EMVS MPA core: session, mock API, guards, helpers.
 * Pages only call EMVS.api.* so a real API adapter can replace this layer later.
 */
(function () {
  "use strict";

  var CFG = window.EMVS_CONFIG;
  var DATA = window.EMVS_DATA;
  var KEY = CFG.storageKey;
  var FLASH_KEY = "emvs.flash";

  function EmvsError(code, message, status) {
    this.name = "EmvsError";
    this.code = code;
    this.message = message;
    this.status = status || 400;
  }
  EmvsError.prototype = Object.create(Error.prototype);
  EmvsError.prototype.constructor = EmvsError;

  function nowIso() { return new Date().toISOString(); }

  function defaults() {
    return {
      session: null,
      receipts: {},
      registered: [],
      created: [],
      status: {},
      published: {},
      audits: []
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      var parsed = JSON.parse(raw);
      var base = defaults();
      Object.keys(base).forEach(function (name) {
        if (parsed[name] === undefined) parsed[name] = base[name];
      });
      return parsed;
    } catch (err) {
      return defaults();
    }
  }

  var state = loadState();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) { /* demo */ }
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function currentSession() {
    if (!state.session) return null;
    if (state.session.expiresAt && Date.now() > state.session.expiresAt) {
      state.session = null;
      save();
      return null;
    }
    return state.session;
  }

  function currentUser() {
    var session = currentSession();
    return session ? session.user : null;
  }

  function setSession(user) {
    state.session = {
      user: user,
      issuedAt: nowIso(),
      expiresAt: Date.now() + 2 * 60 * 60 * 1000
    };
    save();
  }

  function logout() {
    state.session = null;
    save();
  }

  function audit(category, action, target, result, actor, actorRole) {
    state.audits.unshift({
      id: "log-local-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      time: nowIso(),
      actor: actor || "System",
      actorRole: actorRole || "—",
      category: category,
      action: action,
      target: target || "",
      result: result || "Success",
      ip: "127.0.0.1"
    });
  }

  /* ---------- elections ---------- */

  var STATUS_ORDER = { active: 0, upcoming: 1, draft: 2, closed: 3 };
  var FLOW = { draft: "upcoming", upcoming: "active", active: "closed" };

  function decorate(election) {
    var out = clone(election);
    var status = state.status[election.id] || election.status;
    var publishedAt = state.published[election.id] ||
      (election.resultsPublished && election.results ? election.results.publishedAt : null);

    out.status = status;
    out.resultsPublished = Boolean(publishedAt);
    if (out.results) {
      out.results = clone(out.results);
      out.results.publishedAt = publishedAt || null;
    }
    return out;
  }

  function sortElections(list) {
    return list.sort(function (a, b) {
      var delta = (STATUS_ORDER[a.status] === undefined ? 9 : STATUS_ORDER[a.status]) -
        (STATUS_ORDER[b.status] === undefined ? 9 : STATUS_ORDER[b.status]);
      if (delta !== 0) return delta;
      return new Date(b.startsAt) - new Date(a.startsAt);
    });
  }

  function getElections() {
    var list = DATA.elections.map(decorate).concat((state.created || []).map(decorate));
    return sortElections(list);
  }

  function getElection(id) {
    var target = String(id);
    var list = getElections();
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i].id) === target) return list[i];
    }
    return null;
  }

  function getVotingStatus(electionId) {
    var record = state.receipts[String(electionId)];
    if (!record) return { hasVoted: false, receipt: null, castAt: null };
    return {
      hasVoted: true,
      receipt: record.receipt,
      castAt: record.castAt,
      status: record.status,
      electionId: String(electionId)
    };
  }

  function getBallot(electionId) {
    var election = getElection(electionId);
    if (!election) throw new EmvsError("ELECTION_NOT_FOUND", "Election not found.", 404);
    if (election.status !== "active") {
      throw new EmvsError("ELECTION_NOT_OPEN", "This election is not open for voting.", 409);
    }
    if (getVotingStatus(election.id).hasVoted) {
      throw new EmvsError("ALREADY_VOTED", "You have already voted in this election.", 409);
    }
    if (!election.contests || !election.contests.length) {
      throw new EmvsError("BALLOT_EMPTY", "This election has no contests configured yet.", 409);
    }
    return {
      electionId: election.id,
      title: election.title,
      endsAt: election.endsAt,
      constituency: election.constituency,
      ballotVersion: election.integrity ? election.integrity.code : "v1",
      contests: clone(election.contests)
    };
  }

  function receiptBlock(length) {
    var alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var out = "";
    for (var i = 0; i < length; i += 1) {
      out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return out;
  }

  function castBallot(electionId, answers, idempotencyKey) {
    var election = getElection(electionId);
    if (!election) throw new EmvsError("ELECTION_NOT_FOUND", "Election not found.", 404);
    if (!idempotencyKey) {
      throw new EmvsError("IDEMPOTENCY_KEY_REQUIRED", "Missing idempotency key.", 400);
    }
    if (election.status !== "active") {
      throw new EmvsError("ELECTION_NOT_OPEN", "This election is not open for voting.", 409);
    }
    if (getVotingStatus(election.id).hasVoted) {
      throw new EmvsError("ALREADY_VOTED", "You have already voted in this election.", 409);
    }
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      throw new EmvsError("INVALID_BALLOT", "The ballot format is invalid.", 422);
    }

    var contests = election.contests || [];
    for (var i = 0; i < contests.length; i += 1) {
      var contest = contests[i];
      if (!Object.prototype.hasOwnProperty.call(answers, contest.id)) {
        throw new EmvsError("INCOMPLETE_BALLOT", "Choose an option or abstain for every contest.", 422);
      }
      var value = answers[contest.id];
      if (value === null) continue;
      var valid = contest.options.some(function (option) { return option.id === value; });
      if (!valid) throw new EmvsError("INVALID_OPTION", "The ballot contains an invalid option.", 422);
    }
    Object.keys(answers).forEach(function (key) {
      var known = contests.some(function (contest) { return contest.id === key; });
      if (!known) throw new EmvsError("INVALID_BALLOT", "The ballot contains an unknown contest.", 422);
    });

    var year = new Date(election.startsAt).getFullYear();
    var receipt = {
      receipt: "EMVS-" + year + "-" + receiptBlock(4) + "-" + receiptBlock(4),
      castAt: nowIso(),
      status: "accepted",
      electionId: election.id,
      ballotVersion: election.integrity ? election.integrity.code : "v1"
    };
    state.receipts[election.id] = receipt;
    audit("Voting", "Ballot submitted", election.title, "Success", "Anonymous voter", "—");
    save();
    return clone(receipt);
  }

  function getResults(electionId, options) {
    var preview = options && options.preview;
    var election = getElection(electionId);
    if (!election) throw new EmvsError("ELECTION_NOT_FOUND", "Election not found.", 404);
    if (!election.results) {
      throw new EmvsError("RESULTS_NOT_AVAILABLE", "No results are available for this election yet.", 409);
    }
    if (!election.resultsPublished && !preview) {
      throw new EmvsError("RESULTS_NOT_PUBLISHED", "Results for this election have not been published yet.", 409);
    }
    return {
      electionId: election.id,
      title: election.title,
      publishedAt: election.results.publishedAt || null,
      results: clone(election.results)
    };
  }

  function getAdminOverview() {
    var all = getElections();
    var active = null;
    for (var i = 0; i < all.length; i += 1) {
      if (all[i].status === "active") { active = all[i]; break; }
    }
    var totalBallots = all.reduce(function (sum, election) {
      return sum + (election.ballotsCast || 0);
    }, 0);
    var auditResult = getAuditLogs({});
    var activity = auditResult.items.slice(0, 4).map(function (item) {
      var type = "success";
      if (item.result === "Blocked" || item.result === "Failed") type = "warning";
      else if (item.category === "Voting") type = "vote";
      else if (item.category === "Security") type = "info";
      return { type: type, text: item.action + " · " + item.target, time: item.time };
    });

    return {
      stats: {
        activeElections: all.filter(function (election) { return election.status === "active"; }).length,
        registeredVoters: active ? active.eligibleVoters : 0,
        ballotsCast: active ? active.ballotsCast : 0,
        turnout: active ? active.turnout : 0,
        openIncidents: 0
      },
      turnoutSeries: clone(DATA.turnoutSeries),
      elections: all,
      activity: activity,
      system: {
        status: "healthy",
        uptime: "99.98%",
        lastBackup: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
        integrity: "verified",
        totalBallots: totalBallots
      }
    };
  }

  function createElection(payload) {
    var title = String(payload.title || "").trim();
    var type = String(payload.type || "").trim();
    if (!title) throw new EmvsError("VALIDATION_ERROR", "Election title is required.", 422);
    if (!type) throw new EmvsError("VALIDATION_ERROR", "Election type is required.", 422);
    if (!payload.startsAt || !payload.endsAt) {
      throw new EmvsError("VALIDATION_ERROR", "Start and end times are required.", 422);
    }
    var starts = new Date(payload.startsAt);
    var ends = new Date(payload.endsAt);
    if (!(starts instanceof Date) || isNaN(starts.getTime()) || isNaN(ends.getTime())) {
      throw new EmvsError("VALIDATION_ERROR", "Please provide valid dates.", 422);
    }
    if (ends <= starts) {
      throw new EmvsError("INVALID_DATE_RANGE", "The end time must be later than the start time.", 422);
    }
    var eligible = Number(payload.eligibleVoters || 0);
    if (!isFinite(eligible) || eligible < 0) {
      throw new EmvsError("VALIDATION_ERROR", "Eligible voters must be a positive number.", 422);
    }

    var election = {
      id: "draft-" + Date.now(),
      title: title,
      shortTitle: title,
      type: type,
      status: "draft",
      startsAt: starts.toISOString(),
      endsAt: ends.toISOString(),
      constituency: payload.constituency || "All students",
      eligibility: payload.eligibility || "All current students",
      summary: payload.summary || "No description yet.",
      eligibleVoters: eligible,
      ballotsCast: 0,
      turnout: 0,
      resultsPublished: false,
      candidateCount: 0,
      contestCount: 0,
      contests: [],
      candidates: [],
      results: null,
      integrity: { verified: false, label: "Draft not locked", code: "DRAFT" }
    };
    state.created.push(election);
    audit("Configuration", "Create election", title, "Success", "Daniel Zhou", "Election Officer");
    save();
    return clone(election);
  }

  function setStatus(electionId, target) {
    var election = getElection(electionId);
    if (!election) throw new EmvsError("ELECTION_NOT_FOUND", "Election not found.", 404);
    if (FLOW[election.status] !== target) {
      throw new EmvsError("ELECTION_STATE", "That status change is not allowed.", 409);
    }
    if (target === "active" && (!election.contests || !election.contests.length)) {
      throw new EmvsError("CONFIG_EMPTY", "Add at least one contest before opening voting.", 409);
    }
    state.status[election.id] = target;
    var action = target === "active" ? "Open voting" : (target === "closed" ? "Close voting" : "Schedule election");
    audit("Configuration", action, election.title, "Success", "Daniel Zhou", "Election Officer");
    save();
    return getElection(election.id);
  }

  function publishResults(electionId) {
    var election = getElection(electionId);
    if (!election) throw new EmvsError("ELECTION_NOT_FOUND", "Election not found.", 404);
    if (election.resultsPublished) {
      throw new EmvsError("ALREADY_PUBLISHED", "Results for this election have already been published.", 409);
    }
    if (election.status !== "closed") {
      throw new EmvsError("ELECTION_NOT_CLOSED", "Voting has not closed, so results cannot be published yet.", 409);
    }
    if (!election.results) {
      throw new EmvsError("RESULTS_NOT_AVAILABLE", "No publishable results are available.", 409);
    }
    var publishedAt = nowIso();
    state.published[election.id] = publishedAt;
    audit("Data", "Publish results", election.title, "Success", "Daniel Zhou", "Election Officer");
    save();
    return { ok: true, publishedAt: publishedAt };
  }

  function getAuditLogs(filters) {
    filters = filters || {};
    var category = filters.category && filters.category !== "all" ? filters.category : "";
    var query = String(filters.query || "").trim().toLowerCase();
    var items = clone(DATA.auditLogs).concat(clone(state.audits));
    items = items.filter(function (item) {
      if (category && item.category !== category) return false;
      if (!query) return true;
      return [item.actor, item.action, item.target, item.ip].join(" ").toLowerCase().indexOf(query) !== -1;
    });
    items.sort(function (a, b) { return new Date(b.time) - new Date(a.time); });
    return {
      items: items,
      total: items.length,
      categories: ["Configuration", "Voting", "Data", "Security", "System"]
    };
  }

  /* ---------- auth ---------- */

  function loginVoter(identifier, password) {
    var id = String(identifier || "").trim();
    var user = null;

    if (id === DATA.demoCredentials.voter.identifier && password === DATA.demoCredentials.voter.password) {
      user = clone(DATA.voterProfile);
    } else {
      var found = (state.registered || []).filter(function (item) {
        return item.studentId === id && item.password === password;
      })[0];
      if (found) {
        user = {
          id: found.id, name: found.name, role: "voter", studentId: found.studentId,
          constituency: found.constituency, year: found.year, email: found.email, verified: true
        };
      }
    }

    if (!user) throw new EmvsError("INVALID_CREDENTIALS", "Incorrect student ID or password.", 401);
    setSession(user);
    audit("Security", "Voter sign-in", "Voter portal", "Success", user.name, "voter");
    save();
    return user;
  }

  var pendingAdmin = null;

  function beginAdminLogin(identifier, password) {
    if (identifier !== DATA.demoCredentials.admin.identifier || password !== DATA.demoCredentials.admin.password) {
      throw new EmvsError("INVALID_CREDENTIALS", "Incorrect account or password.", 401);
    }
    pendingAdmin = {
      challengeId: "mfa-" + Date.now() + "-" + receiptBlock(6),
      maskedTarget: "adm***@example.edu"
    };
    return clone(pendingAdmin);
  }

  function verifyAdminMfa(challengeId, code) {
    if (!pendingAdmin || pendingAdmin.challengeId !== challengeId) {
      throw new EmvsError("MFA_EXPIRED", "The verification code has expired. Please sign in again.", 401);
    }
    if (String(code || "").trim() !== CFG.mfaCode) {
      throw new EmvsError("INVALID_MFA", "Incorrect verification code. Please try again.", 401);
    }
    var user = clone(DATA.adminProfile);
    pendingAdmin = null;
    setSession(user);
    audit("Security", "MFA verified", "Admin portal", "Success", user.name, "admin");
    save();
    return user;
  }

  function registerVoter(payload) {
    var name = String(payload.name || "").trim();
    var studentId = String(payload.studentId || "").trim();
    var email = String(payload.email || "").trim();
    var password = String(payload.password || "");

    if (!name) throw new EmvsError("VALIDATION_ERROR", "Please enter your full name.", 422);
    if (!/^[0-9]{6,12}$/.test(studentId)) {
      throw new EmvsError("VALIDATION_ERROR", "Student ID must be 6–12 digits.", 422);
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new EmvsError("VALIDATION_ERROR", "Please enter a valid email address.", 422);
    }
    if (password.length < 8) {
      throw new EmvsError("VALIDATION_ERROR", "Password must be at least 8 characters.", 422);
    }
    if (studentId === DATA.demoCredentials.voter.identifier ||
        (state.registered || []).some(function (item) { return item.studentId === studentId; })) {
      throw new EmvsError("VALIDATION_ERROR", "This student ID is already registered.", 409);
    }
    if (email === DATA.voterProfile.email ||
        (state.registered || []).some(function (item) { return item.email === email; })) {
      throw new EmvsError("VALIDATION_ERROR", "This email is already registered.", 409);
    }

    var voter = {
      id: "voter-" + String((state.registered || []).length + 2),
      name: name,
      studentId: studentId,
      email: email,
      password: password,
      constituency: payload.constituency || "All students",
      year: payload.year || "",
      role: "voter"
    };
    state.registered.push(voter);
    audit("Data", "Voter registration", "Voter roll", "Success", name, "voter");
    save();
    return clone(voter);
  }

  /* ---------- guards / navigation ---------- */

  function pageName() {
    var parts = window.location.pathname.split("/");
    return parts[parts.length - 1] || "index.html";
  }

  function requireUser() {
    var session = currentSession();
    if (!session) {
      var next = pageName() + window.location.search;
      window.location.replace("login.html?next=" + encodeURIComponent(next));
      return null;
    }
    return session.user;
  }

  function requireVoter() {
    var user = requireUser();
    if (!user) return null;
    if (user.role !== "voter") {
      window.location.replace("admin.html");
      return null;
    }
    return user;
  }

  function requireAdmin() {
    var user = requireUser();
    if (!user) return null;
    if (user.role !== "admin") {
      window.location.replace("home.html");
      return null;
    }
    return user;
  }

  function flash(message, type) {
    try {
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message: message, type: type || "info" }));
    } catch (err) { /* demo */ }
  }

  function redirect(url, message, type) {
    if (message) flash(message, type);
    window.location.href = url;
  }

  function resetDemo() {
    try { localStorage.removeItem(KEY); } catch (err) { /* demo */ }
    window.location.href = "login.html";
  }

  function randomKey() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "key-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }

  window.EMVS = {
    EmvsError: EmvsError,
    api: {
      getElections: getElections,
      getElection: getElection,
      getBallot: getBallot,
      getVotingStatus: getVotingStatus,
      castBallot: castBallot,
      getResults: getResults,
      getAdminOverview: getAdminOverview,
      createElection: createElection,
      setStatus: setStatus,
      publishResults: publishResults,
      getAuditLogs: getAuditLogs,
      loginVoter: loginVoter,
      beginAdminLogin: beginAdminLogin,
      verifyAdminMfa: verifyAdminMfa,
      registerVoter: registerVoter
    },
    user: currentUser,
    isAdmin: function () { var u = currentUser(); return Boolean(u && u.role === "admin"); },
    isVoter: function () { var u = currentUser(); return Boolean(u && u.role === "voter"); },
    requireUser: requireUser,
    requireVoter: requireVoter,
    requireAdmin: requireAdmin,
    logout: logout,
    flash: flash,
    redirect: redirect,
    resetDemo: resetDemo,
    randomKey: randomKey,
    mfaCode: CFG.mfaCode
  };
})();
