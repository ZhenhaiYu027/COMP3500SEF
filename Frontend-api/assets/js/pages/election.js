(function () {
  "use strict";

  var user = EMVS.requireUser();
  if (!user) return;
  var ui = EMVS.ui;
  var admin = user.role === "admin";
  ui.mount(admin ? "admin-elections" : "elections");

  var page = document.getElementById("page");
  var id = new URLSearchParams(window.location.search).get("id");
  var back = admin ? "admin-elections.html" : "elections.html";
  var election = id ? EMVS.api.getElection(id) : null;

  if (!election) {
    page.innerHTML = '<a class="link-back" href="' + back + '">← Back</a>' +
      ui.errorState("Election not found", "The link may be broken, or this election has been removed.",
        '<a class="btn" href="' + back + '">Back to elections</a>');
    return;
  }

  if (!admin && election.status === "draft") {
    page.innerHTML = '<a class="link-back" href="' + back + '">← Back</a>' +
      ui.errorState("Election not available", "This election is still a draft and has not been published.",
        '<a class="btn" href="' + back + '">Back to elections</a>');
    return;
  }

  var status = EMVS.api.getVotingStatus(election.id);
  var actions = "";

  if (admin) {
    actions += '<a class="btn" href="admin-elections.html">Manage election</a>';
    if (election.results) {
      actions += ' <a class="btn ghost" href="result.html?id=' + encodeURIComponent(election.id) + '">Preview results</a>';
    }
  } else if (election.status === "active") {
    actions += status.hasVoted
      ? '<a class="btn" href="success.html?id=' + encodeURIComponent(election.id) + '">View receipt</a>'
      : '<a class="btn" href="ballot.html?id=' + encodeURIComponent(election.id) + '">Vote now</a>';
  }
  if (election.resultsPublished) {
    actions += ' <a class="btn ghost" href="result.html?id=' + encodeURIComponent(election.id) + '">Results</a>';
  }

  function contestCard(contest, index) {
    var options = (contest.options || []).map(function (option) {
      return '<div class="opt-item">' +
        '<div class="opt-title">' + ui.esc(option.label) + '</div>' +
        (option.description ? '<div class="opt-desc">' + ui.esc(option.description) + '</div>' : "") +
        (option.meta ? '<div class="opt-meta">' + ui.esc(option.meta) + '</div>' : "") +
        '</div>';
    }).join("");
    if (!options) options = '<div class="small muted">No options configured yet.</div>';

    return '<div class="card" style="margin-bottom:14px">' +
      '<div class="card-head"><div><span class="tag brand plain">Contest ' + String(index + 1).padStart(2, "0") +
      ' · ' + ui.esc(contest.kind) + '</span><h2 style="margin-top:8px">' + ui.esc(contest.title) + '</h2></div></div>' +
      (contest.instruction ? '<p class="small muted">' + ui.esc(contest.instruction) + '</p>' : "") +
      '<div>' + options + '</div></div>';
  }

  function candidateCard(candidate) {
    return '<div class="card">' +
      '<div class="row" style="align-items:flex-start;gap:12px">' +
      '<span class="cand-num">' + candidate.number + '</span>' +
      '<div><div style="font-weight:650;font-size:15px">' + ui.esc(candidate.name) + '</div>' +
      '<div class="small muted">' + ui.esc(candidate.college) + ' · ' + ui.esc(candidate.year) + '</div></div></div>' +
      '<p class="small" style="margin:10px 0 6px">' + ui.esc(candidate.slogan) + '</p>' +
      '<p class="small muted" style="margin:0">' + ui.esc(candidate.manifesto) + '</p></div>';
  }

  var note = "";
  if (election.status === "upcoming") {
    note = "Voting opens on " + ui.formatDate(election.startsAt) + ".";
  } else if (election.status === "draft") {
    note = "This election is still a draft. The ballot is not open.";
  } else if (election.status === "closed") {
    note = election.resultsPublished
      ? "Voting closed on " + ui.formatDate(election.endsAt) + ". Results are published."
      : "Voting closed on " + ui.formatDate(election.endsAt) + ". Results are awaiting release.";
  } else if (election.status === "active") {
    note = status.hasVoted
      ? "You voted on " + ui.formatDate(status.castAt) + ". Your receipt is " + status.receipt + "."
      : "Voting is open until " + ui.formatDate(election.endsAt) + ".";
  }

  var html = '<a class="link-back" href="' + back + '">← Back</a>' +
    ui.pageHead(election.title, ui.esc(election.summary), ui.statusTag(election.status) + " " + actions);

  html += '<div class="split"><div>';
  html += '<div class="card" style="margin-bottom:16px"><div class="card-head"><h2>Election information</h2></div>' +
    '<dl class="kv">' +
    '<dt>Type</dt><dd>' + ui.esc(election.type) + '</dd>' +
    '<dt>Constituency</dt><dd>' + ui.esc(election.constituency) + '</dd>' +
    '<dt>Eligibility</dt><dd>' + ui.esc(election.eligibility) + '</dd>' +
    '<dt>Voting period</dt><dd>' + ui.formatDate(election.startsAt) + ' → ' + ui.formatDate(election.endsAt) + '</dd>' +
    '<dt>Eligible voters</dt><dd>' + ui.formatNumber(election.eligibleVoters) + '</dd>' +
    '<dt>Ballots cast</dt><dd>' + ui.formatNumber(election.ballotsCast) + ' (' + election.turnout + '% turnout)</dd>' +
    '<dt>Contests</dt><dd>' + election.contestCount + '</dd>' +
    '<dt>Candidates</dt><dd>' + election.candidateCount + '</dd>' +
    '</dl></div>';

  html += '<div class="section-title"><h2>Contests on the ballot</h2><span class="small">' +
    election.contestCount + ' contest' + (election.contestCount === 1 ? "" : "s") + '</span></div>';
  if (election.contests && election.contests.length) {
    html += election.contests.map(contestCard).join("");
  } else {
    html += ui.emptyState("No contests yet", "This election has not been configured with a ballot.", "");
  }

  if (election.candidates && election.candidates.length) {
    html += '<div class="section-title"><h2>Candidates</h2><span class="small">' +
      election.candidates.length + ' candidates</span></div>' +
      '<div class="grid cols-2">' + election.candidates.map(candidateCard).join("") + '</div>';
  }

  html += '</div><aside>';
  html += '<div class="card" style="margin-bottom:14px"><div class="card-head"><h2>Election status</h2></div>' +
    '<p class="small muted">' + note + '</p>' +
    '<a class="btn ghost block" href="' + back + '">Back to elections</a></div>';

  html += '<div class="card"><div class="card-head"><h2>Integrity</h2></div>' +
    '<div class="integrity-card"><div><div class="small muted">' + ui.esc(election.integrity.label) + '</div>' +
    '<div class="code">' + ui.esc(election.integrity.code) + '</div></div></div>' +
    '<p class="small muted" style="margin:12px 0 0">Your identity is not stored on the ballot. ' +
    'The receipt only proves that you voted.</p></div>';
  html += '</aside></div>';

  page.innerHTML = html;
})();
