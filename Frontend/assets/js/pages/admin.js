(function () {
  "use strict";

  var user = EMVS.requireAdmin();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("admin");

  var page = document.getElementById("page");
  var overview = EMVS.api.getAdminOverview();
  var stats = overview.stats;
  var elections = overview.elections;

  var publishable = elections.filter(function (election) {
    return election.status === "closed" && election.results && !election.resultsPublished;
  });

  var html = ui.pageHead("Overview", "Voting, turnout, and system health at a glance.",
    '<a class="btn ghost" href="admin-audit.html">Audit log</a> ' +
    '<a class="btn" href="admin-elections.html#new">New election</a>');

  html += '<div class="grid cols-4" style="margin-bottom:16px">' +
    ui.statCard("Active elections", stats.activeElections, "Voting window open") +
    ui.statCard("Registered voters", ui.formatNumber(stats.registeredVoters), "Eligible roll") +
    ui.statCard("Ballots cast", ui.formatNumber(stats.ballotsCast), "Current election") +
    ui.statCard("Turnout", stats.turnout + "%", "Ballots ÷ eligible") +
    '</div>';

  if (publishable.length) {
    html += '<div class="callout" style="margin-bottom:16px"><div><h3>Results ready to publish</h3>' +
      '<p>' + ui.esc(publishable[0].title) + ' has finished counting and awaits release.</p></div>' +
      '<a class="btn" href="admin-elections.html">Publish now</a></div>';
  }

  html += '<div class="admin-grid"><div class="card">' +
    '<div class="card-head"><h2>Turnout trend</h2><span class="small muted">Cumulative by hour</span></div>' +
    ui.turnoutChart(overview.turnoutSeries) + '</div>' +
    '<div class="card"><div class="card-head"><h2>System</h2><span class="tag open">Healthy</span></div>' +
    '<dl class="kv">' +
    '<dt>Integrity</dt><dd>' + ui.esc(overview.system.integrity) + '</dd>' +
    '<dt>Last backup</dt><dd>' + ui.formatDate(overview.system.lastBackup) + '</dd>' +
    '<dt>Total ballots</dt><dd>' + ui.formatNumber(overview.system.totalBallots) + '</dd>' +
    '<dt>Uptime</dt><dd>' + ui.esc(overview.system.uptime) + '</dd>' +
    '</dl>' +
    '<div class="note" style="margin-top:14px">The audit trail is append-only. ' +
    'Ballot submissions are recorded without a voter identity.</div></div></div>';

  html += '<div class="admin-grid" style="margin-top:16px"><div class="card flush">' +
    '<div class="card-pad" style="padding-bottom:0"><div class="card-head"><h2>Elections</h2>' +
    '<a class="btn ghost sm" href="admin-elections.html">Manage all</a></div></div>' +
    '<div class="table-wrap"><table class="tbl"><thead><tr>' +
    '<th>Election</th><th>Status</th><th>Voting period</th><th>Ballots</th><th>Turnout</th><th></th>' +
    '</tr></thead><tbody>' +
    elections.map(function (election) {
      return '<tr><td><b>' + ui.esc(election.title) + '</b><div class="small muted">' +
        ui.esc(election.type) + '</div></td>' +
        '<td>' + ui.statusTag(election.status) + '</td>' +
        '<td class="muted small">' + ui.formatDay(election.startsAt) + ' → ' + ui.formatDay(election.endsAt) + '</td>' +
        '<td>' + ui.formatNumber(election.ballotsCast) + '</td>' +
        '<td>' + election.turnout + '%</td>' +
        '<td style="text-align:right"><a class="btn ghost sm" href="election.html?id=' +
        encodeURIComponent(election.id) + '">View</a></td></tr>';
    }).join("") +
    '</tbody></table></div></div>' +
    '<div class="card"><div class="card-head"><h2>Recent activity</h2>' +
    '<a class="small" href="admin-audit.html">View all</a></div><div class="activity">' +
    overview.activity.map(function (item) {
      return '<div class="activity-item"><span class="activity-dot ' + ui.esc(item.type) + '"></span>' +
        '<span>' + ui.esc(item.text) + '</span><span class="t">' + ui.formatTime(item.time) + '</span></div>';
    }).join("") +
    '</div></div></div>';

  page.innerHTML = html;
})();
