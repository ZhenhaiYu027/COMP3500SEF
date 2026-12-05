(function () {
  "use strict";

  var user = EMVS.requireUser();
  if (!user) return;
  var ui = EMVS.ui;
  var admin = user.role === "admin";
  ui.mount(admin ? "admin-elections" : "results");

  var page = document.getElementById("page");
  var id = new URLSearchParams(window.location.search).get("id");
  var election = id ? EMVS.api.getElection(id) : null;
  var back = admin ? "admin-elections.html" : "results.html";

  if (!election) {
    page.innerHTML = '<a class="link-back" href="' + back + '">← Back</a>' +
      ui.errorState("Election not found", "The link may be broken, or this election has been removed.",
        '<a class="btn" href="' + back + '">Back</a>');
    return;
  }

  var payload;
  try {
    payload = EMVS.api.getResults(election.id, { preview: admin });
  } catch (err) {
    var action = '<a class="btn" href="election.html?id=' + encodeURIComponent(election.id) + '">Election details</a>';
    page.innerHTML = '<a class="link-back" href="' + back + '">← Back</a>' +
      ui.errorState("Results are not available", ui.esc(err.message), action);
    return;
  }

  var results = payload.results;
  var stats = results.stats;
  var banner = "";
  if (!election.resultsPublished) {
    banner = '<div class="callout" style="margin-bottom:16px"><div><h3>Preview only</h3>' +
      '<p>These results are not published. Voters cannot see them until the election officer publishes the count.</p></div>' +
      '<a class="btn" href="admin-elections.html">Manage elections</a></div>';
  }

  var html = '<a class="link-back" href="' + back + '">← Back</a>' +
    ui.pageHead(election.title, (election.resultsPublished
      ? "Published " + ui.formatDate(payload.publishedAt)
      : "Count preview — not published") + " · " + ui.esc(election.type),
      ui.statusTag(election.status));

  html += banner;
  html += '<div class="grid cols-4" style="margin-bottom:18px">' +
    ui.statCard("Eligible voters", ui.formatNumber(stats.eligibleVoters), "Turnout denominator") +
    ui.statCard("Ballots cast", ui.formatNumber(stats.ballotsCast), "Anonymous ballots") +
    ui.statCard("Turnout", stats.turnout + "%", "Ballots ÷ eligible") +
    ui.statCard("Valid ballots", ui.formatNumber(stats.validVotes), ui.formatNumber(stats.blankVotes) + " blank") +
    '</div>';

  html += '<div class="card">' +
    '<div class="card-head"><h2>Contest results</h2><span class="small muted">' +
    results.contests.length + ' contests</span></div>' +
    results.contests.map(function (contest) { return ui.resultBars(contest); }).join("") +
    '</div>';

  html += '<div class="card" style="margin-top:16px"><div class="card-head"><h2>Integrity</h2></div>' +
    '<div class="integrity-card"><div><div class="small muted">Result fingerprint</div>' +
    '<div class="code">' + ui.esc(results.integrityCode) + '</div></div></div>' +
    '<p class="small muted" style="margin:12px 0 0">Winners are marked only when there is a single highest score. ' +
    'A tie is shown without a winner.</p></div>';

  page.innerHTML = html;
})();
