(function () {
  "use strict";

  var user = EMVS.requireUser();
  if (!user) return;
  var ui = EMVS.ui;
  var admin = user.role === "admin";
  ui.mount(admin ? "admin-elections" : "results");

  var page = document.getElementById("page");
  var elections = EMVS.api.getElections().filter(function (election) { return admin || election.status !== "draft"; });
  var rows = elections.map(function (election) {
    var state;
    var action;
    if (election.resultsPublished) {
      state = '<span class="tag open">Published</span>';
      action = '<a class="btn ghost sm" href="result.html?id=' + encodeURIComponent(election.id) + '">View results</a>';
    } else if (election.status === "closed") {
      state = '<span class="tag draft">Awaiting release</span>';
      action = admin
        ? '<a class="btn ghost sm" href="result.html?id=' + encodeURIComponent(election.id) + '">Preview</a>'
        : '<a class="btn ghost sm" href="election.html?id=' + encodeURIComponent(election.id) + '">Details</a>';
    } else if (election.status === "active") {
      state = '<span class="tag active">Voting in progress</span>';
      action = '<a class="btn ghost sm" href="election.html?id=' + encodeURIComponent(election.id) + '">Details</a>';
    } else {
      state = '<span class="tag upcoming">Not started</span>';
      action = '<a class="btn ghost sm" href="election.html?id=' + encodeURIComponent(election.id) + '">Details</a>';
    }

    return '<tr>' +
      '<td><b>' + ui.esc(election.title) + '</b><div class="small muted">' + ui.esc(election.type) + ' · ' +
      ui.esc(election.constituency) + '</div></td>' +
      '<td>' + ui.statusTag(election.status) + '</td>' +
      '<td class="muted">' + ui.formatNumber(election.ballotsCast) + '</td>' +
      '<td class="muted">' + election.turnout + '%</td>' +
      '<td>' + state + '</td>' +
      '<td style="text-align:right">' + action + '</td></tr>';
  }).join("");

  var html = ui.pageHead("Results", "Published results are final. Elections still in progress do not show vote counts.",
    admin ? '<a class="btn ghost" href="admin-elections.html">Manage elections</a>' : "");

  html += '<div class="note" style="margin-bottom:16px">Results are published only after voting closes and the election officer releases the count. ' +
    'A published result includes a SHA-256 integrity code.</div>';

  html += '<div class="card flush table-wrap"><table class="tbl"><thead><tr>' +
    '<th>Election</th><th>Status</th><th>Ballots</th><th>Turnout</th><th>Results</th><th style="text-align:right">Action</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>';

  page.innerHTML = html;
})();
