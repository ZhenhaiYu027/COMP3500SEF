(function () {
  "use strict";

  var user = EMVS.requireVoter();
  if (!user) return;

  var ui = EMVS.ui;
  EMVS.ui.mount("home");
  var page = document.getElementById("page");

  var elections = EMVS.api.getElections().filter(function (election) { return election.status !== "draft"; });
  var receiptElections = [];
  var active = [];
  var others = [];

  elections.forEach(function (election) {
    var status = EMVS.api.getVotingStatus(election.id);
    if (status.hasVoted) receiptElections.push({ election: election, status: status });
    if (election.status === "active" && !status.hasVoted) active.push(election);
    if (election.status !== "active" && !status.hasVoted) others.push(election);
  });

  function hero(election) {
    var left = ui.daysLeft(election.endsAt);
    return '<section class="hero">' +
      '<div class="eyebrow">' + ui.statusTag(election.status) + '<span>' + ui.esc(election.type) + '</span>' +
      '<span>·</span><span>' + ui.esc(election.constituency) + '</span></div>' +
      '<h2>' + ui.esc(election.title) + '</h2>' +
      '<p>' + ui.esc(election.summary) + '</p>' +
      '<div class="meta"><span>Closes ' + ui.formatDate(election.endsAt) + '</span>' +
      '<span>' + (left === 1 ? "1 day left" : left + " days left") + '</span>' +
      '<span>' + ui.formatNumber(election.eligibleVoters) + ' eligible voters</span></div>' +
      '<div class="actions">' +
      '<a class="btn" href="ballot.html?id=' + encodeURIComponent(election.id) + '">Vote now</a>' +
      '<a class="btn ghost" href="election.html?id=' + encodeURIComponent(election.id) + '">Election details</a>' +
      '</div></section>';
  }

  function receiptRows() {
    return receiptElections.map(function (item) {
      var election = item.election;
      var status = item.status;
      return '<tr>' +
        '<td><b>' + ui.esc(election.title) + '</b><div class="small muted">' + ui.esc(election.type) + '</div></td>' +
        '<td class="muted">' + ui.formatDate(status.castAt) + '</td>' +
        '<td><span class="tag brand plain mono">' + ui.esc(status.receipt) + '</span></td>' +
        '<td>' + ui.statusTag(election.status) + '</td>' +
        '<td style="text-align:right;white-space:nowrap">' +
        '<a class="btn ghost sm" href="success.html?id=' + encodeURIComponent(election.id) + '">Receipt</a> ' +
        (election.resultsPublished ? '<a class="btn ghost sm" href="result.html?id=' + encodeURIComponent(election.id) + '">Results</a>' : "") +
        '</td></tr>';
    }).join("");
  }

  var html = ui.pageHead("My elections", "Hello, " + ui.esc(user.name) + ". Your ballot is private; only your voting status is recorded.",
    '<a class="btn ghost" href="elections.html">All elections</a>');

  if (active.length) {
    html += hero(active[0]);
    if (active.length > 1) {
      html += '<div class="section-title"><h2>Other open elections</h2></div><div class="grid cols-3">' +
        active.slice(1).map(function (election) { return ui.electionCard(election); }).join("") + '</div>';
    }
  } else {
    var openButVoted = elections.some(function (election) { return election.status === "active"; });
    html += ui.emptyState(openButVoted ? "You have voted in every open election" : "No open elections right now",
      openButVoted
        ? "Your receipts are below. You can still review election details or past results."
        : "There are no elections accepting votes at the moment. You can review past results or check back later.",
      '<a class="btn ghost" href="results.html">View results</a>');
  }

  html += '<div class="section-title"><h2>Your voting receipts</h2><span class="small">Only proves you voted — it contains no selections</span></div>';
  if (receiptElections.length) {
    html += '<div class="card flush table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Election</th><th>Voted at</th><th>Receipt</th><th>Status</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + receiptRows() + '</tbody></table></div>';
  } else {
    html += '<div class="card"><div class="row" style="justify-content:space-between">' +
      '<div><b>No votes yet</b><div class="small muted">After you vote, the receipt and time will appear here.</div></div>' +
      '<a class="btn ghost sm" href="elections.html">Browse elections</a></div></div>';
  }

  if (others.length) {
    html += '<div class="section-title"><h2>Other elections</h2><span class="small">' + others.length + ' total</span></div>' +
      '<div class="grid cols-3">' + others.map(function (election) { return ui.electionCard(election); }).join("") + '</div>';
  }

  page.innerHTML = html;
})();
