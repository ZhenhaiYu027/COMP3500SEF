(function () {
  "use strict";

  var user = EMVS.requireVoter();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("home");

  var page = document.getElementById("page");
  var id = new URLSearchParams(window.location.search).get("id");
  var election = id ? EMVS.api.getElection(id) : null;
  var status = id ? EMVS.api.getVotingStatus(id) : { hasVoted: false };

  if (!election || !status.hasVoted) {
    page.innerHTML = '<a class="link-back" href="home.html">← Back to my elections</a>' +
      ui.errorState("No receipt found", "You have not voted in this election, or the receipt was cleared from this browser.",
        '<a class="btn" href="home.html">Back to my elections</a>');
    return;
  }

  var html = '<div class="card" style="text-align:center;padding:36px 30px">' +
    '<div class="check-circle">✓</div>' +
    '<h1 style="margin-bottom:6px">Your vote is recorded</h1>' +
    '<p class="muted">' + ui.esc(election.title) + '</p>' +
    '<div class="receipt" style="margin:22px 0">' + ui.esc(status.receipt) + '</div>' +
    '<div class="grid cols-3" style="text-align:left;margin-top:20px">' +
    '<div class="stat"><div class="k">Voted at</div><div class="v" style="font-size:15px">' + ui.formatDate(status.castAt) + '</div></div>' +
    '<div class="stat"><div class="k">Status</div><div class="v" style="font-size:15px">Accepted</div></div>' +
    '<div class="stat"><div class="k">Ballot version</div><div class="v" style="font-size:15px">' + ui.esc(election.integrity.code) + '</div></div>' +
    '</div>' +
    '<p class="small muted" style="margin:22px 0 0">Keep this receipt. It proves that your ballot was recorded, ' +
    'but it does not contain your selections — your vote stays anonymous.</p>' +
    '<div class="row" style="justify-content:center;margin-top:20px">' +
    '<a class="btn" href="home.html">Back to my elections</a>' +
    '<a class="btn ghost" href="election.html?id=' + encodeURIComponent(election.id) + '">Election details</a>' +
    (election.resultsPublished ? '<a class="btn ghost" href="result.html?id=' + encodeURIComponent(election.id) + '">View results</a>' : "") +
    '</div></div>';

  page.innerHTML = html;
})();
