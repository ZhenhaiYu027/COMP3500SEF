/* EMVS API adapter for the unchanged multi-page frontend.
 *
 * Load order in the deployed HTML:
 *   config.js -> data.js -> core.js -> api-adapter.js -> ui.js -> page.js
 *
 * The adapter is activated only when an API base is supplied:
 *   login.html?api=https://your-tunnel.trycloudflare.com/api
 * or when window.EMVS_API_BASE is set.  Without it, the original mock mode
 * remains fully functional.
 *
 * The page code is synchronous, so this adapter intentionally uses synchronous
 * XMLHttpRequest to preserve the existing EMVS.api.* signatures.  This is a
 * pragmatic compatibility layer for the course UI; a production UI should use
 * async/await.
 */
(function () {
  "use strict";

  var CFG = window.EMVS_CONFIG;
  if (!CFG || !window.EMVS || !window.EMVS.api) return;

  var BASE_KEY = "emvs.api.base.v1";
  var TOKEN_KEY = "emvs.api.token.v1";
  var TOKEN = "";
  var params = new URLSearchParams(window.location.search);
  var requested = params.get("api");
  var base = "";

  if (requested === "mock") {
    try { localStorage.removeItem(BASE_KEY); } catch (err) { /* ignore */ }
    return;
  }

  try { base = requested || localStorage.getItem(BASE_KEY) || ""; } catch (err) { base = requested || ""; }
  if (!base && CFG.mode === "api") base = CFG.apiBase || "";
  if (!base) return;

  if (!/^https?:\/\//i.test(base)) {
    base = new URL(base, window.location.href).href;
  }
  try {
    var parsed = new URL(base);
    if (!parsed.pathname || parsed.pathname === "/") parsed.pathname = "/api";
    base = parsed.toString().replace(/\/+$/, "");
    localStorage.setItem(BASE_KEY, base);
  } catch (err) {
    return;
  }

  try { TOKEN = localStorage.getItem(TOKEN_KEY) || ""; } catch (err) { TOKEN = ""; }

  function readState() {
    var fallback = { session: null, receipts: {}, registered: [], created: [], status: {}, published: {}, audits: [] };
    try {
      var raw = localStorage.getItem(CFG.storageKey);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      Object.keys(fallback).forEach(function (name) {
        if (parsed[name] === undefined) parsed[name] = fallback[name];
      });
      return parsed;
    } catch (err) {
      return fallback;
    }
  }

  function writeState(value) {
    try { localStorage.setItem(CFG.storageKey, JSON.stringify(value)); } catch (err) { /* ignore */ }
  }

  function setSession(user, token, expiresIn) {
    TOKEN = token || "";
    try { localStorage.setItem(TOKEN_KEY, TOKEN); } catch (err) { /* ignore */ }
    var state = readState();
    state.session = {
      user: user,
      issuedAt: new Date().toISOString(),
      expiresAt: Date.now() + (Number(expiresIn) || 7200) * 1000
    };
    // A different person can use the same browser later; never leak receipts.
    state.receipts = {};
    writeState(state);
  }

  function clearSession() {
    TOKEN = "";
    try { localStorage.removeItem(TOKEN_KEY); } catch (err) { /* ignore */ }
    var state = readState();
    state.session = null;
    state.receipts = {};
    writeState(state);
  }

  // Do not trust a leftover mock session when a real API is configured.
  if (!TOKEN) {
    var existing = readState();
    if (existing.session) {
      existing.session = null;
      existing.receipts = {};
      writeState(existing);
    }
  }

  function apiError(code, message, status) {
    if (window.EMVS.EmvsError) return new window.EMVS.EmvsError(code || "ERROR", message || "Request failed.", status || 400);
    var error = new Error(message || "Request failed.");
    error.code = code || "ERROR";
    error.status = status || 400;
    return error;
  }

  function request(method, path, body, options) {
    options = options || {};
    var xhr = new XMLHttpRequest();
    xhr.open(method, base + path, false);
    xhr.setRequestHeader("Accept", "application/json");
    if (TOKEN) xhr.setRequestHeader("Authorization", "Bearer " + TOKEN);
    if (body !== undefined) xhr.setRequestHeader("Content-Type", "application/json");
    if (options.idempotencyKey) xhr.setRequestHeader("Idempotency-Key", options.idempotencyKey);

    try {
      xhr.send(body === undefined ? null : JSON.stringify(body));
    } catch (err) {
      throw apiError("NETWORK_ERROR", "Cannot reach the backend. Check the API URL and your connection.", 0);
    }

    var payload = null;
    if (xhr.responseText) {
      try { payload = JSON.parse(xhr.responseText); } catch (err) {
        throw apiError("INVALID_RESPONSE", "The backend returned an unreadable response.", xhr.status);
      }
    }

    if (xhr.status < 200 || xhr.status >= 300) {
      var detail = payload && payload.error ? payload.error : {};
      if (xhr.status === 401 && !options.noAuthRedirect) {
        clearSession();
        if (!/login\.html$/i.test(window.location.pathname)) {
          var next = window.location.pathname.split("/").pop() + window.location.search;
          window.location.replace("login.html?next=" + encodeURIComponent(next));
        }
      }
      throw apiError(detail.code || "HTTP_ERROR", detail.message || "Request failed.", xhr.status);
    }
    return payload;
  }

  function queryString(filters) {
    filters = filters || {};
    var pairs = [];
    if (filters.category && filters.category !== "all") pairs.push("category=" + encodeURIComponent(filters.category));
    if (filters.query) pairs.push("query=" + encodeURIComponent(filters.query));
    return pairs.length ? "?" + pairs.join("&") : "";
  }

  // Replace only the mock application layer; page code and rendering stay untouched.
  window.EMVS.api.loginVoter = function (identifier, password) {
    var result = request("POST", "/auth/login", {
      identifier: identifier, password: password, role: "voter"
    }, { noAuthRedirect: true });
    setSession(result.user, result.token, result.expiresIn);
    return result.user;
  };

  window.EMVS.api.beginAdminLogin = function (identifier, password) {
    return request("POST", "/auth/login", {
      identifier: identifier, password: password, role: "admin"
    }, { noAuthRedirect: true });
  };

  window.EMVS.api.verifyAdminMfa = function (challengeId, code) {
    var result = request("POST", "/auth/mfa/verify", {
      challengeId: challengeId, code: code
    }, { noAuthRedirect: true });
    setSession(result.user, result.token, result.expiresIn);
    return result.user;
  };

  window.EMVS.api.registerVoter = function (payload) {
    var result = request("POST", "/auth/register", payload, { noAuthRedirect: true });
    return result.user;
  };

  window.EMVS.api.getElections = function () {
    return request("GET", "/elections").items;
  };

  window.EMVS.api.getElection = function (electionId) {
    return request("GET", "/elections/" + encodeURIComponent(electionId));
  };

  window.EMVS.api.getBallot = function (electionId) {
    return request("GET", "/elections/" + encodeURIComponent(electionId) + "/ballot");
  };

  window.EMVS.api.getVotingStatus = function (electionId) {
    return request("GET", "/elections/" + encodeURIComponent(electionId) + "/voting-status");
  };

  window.EMVS.api.castBallot = function (electionId, answers, idempotencyKey) {
    return request("POST", "/elections/" + encodeURIComponent(electionId) + "/ballots",
      { answers: answers }, { idempotencyKey: idempotencyKey });
  };

  window.EMVS.api.getResults = function (electionId, options) {
    var preview = options && options.preview;
    var path = preview
      ? "/admin/elections/" + encodeURIComponent(electionId) + "/results"
      : "/elections/" + encodeURIComponent(electionId) + "/results";
    return request("GET", path);
  };

  window.EMVS.api.getAdminOverview = function () {
    return request("GET", "/admin/overview");
  };

  window.EMVS.api.createElection = function (payload) {
    return request("POST", "/admin/elections", payload);
  };

  window.EMVS.api.addContest = function (electionId, payload) {
    return request("POST", "/admin/elections/" + encodeURIComponent(electionId) + "/contests", payload);
  };

  window.EMVS.api.addCandidate = function (contestId, payload) {
    return request("POST", "/admin/contests/" + encodeURIComponent(contestId) + "/candidates", payload);
  };

  window.EMVS.api.addOption = function (contestId, payload) {
    return request("POST", "/admin/contests/" + encodeURIComponent(contestId) + "/options", payload);
  };

  window.EMVS.api.setStatus = function (electionId, target) {
    return request("POST", "/admin/elections/" + encodeURIComponent(electionId) + "/status",
      { status: target });
  };

  window.EMVS.api.publishResults = function (electionId) {
    return request("POST", "/admin/elections/" + encodeURIComponent(electionId) + "/publish");
  };

  window.EMVS.api.getAuditLogs = function (filters) {
    return request("GET", "/admin/audit-logs" + queryString(filters));
  };

  var originalLogout = window.EMVS.logout;
  window.EMVS.logout = function () {
    try {
      if (TOKEN) request("POST", "/auth/logout", undefined, { noAuthRedirect: true });
    } catch (err) { /* local logout must still work */ }
    clearSession();
    if (typeof originalLogout === "function") originalLogout();
    var state = readState();
    state.session = null;
    state.receipts = {};
    writeState(state);
  };

  var originalReset = window.EMVS.resetDemo;
  window.EMVS.resetDemo = function () {
    try {
      if (TOKEN) request("POST", "/auth/logout", undefined, { noAuthRedirect: true });
    } catch (err) { /* ignore */ }
    clearSession();
    if (typeof originalReset === "function") originalReset();
  };

  try { localStorage.setItem("emvs.api.active", "1"); } catch (err) { /* ignore */ }
})();
