(function () {
  "use strict";

  var user = EMVS.requireAdmin();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("admin-audit");

  var page = document.getElementById("page");
  var category = "all";
  var query = "";

  function render() {
    var data = EMVS.api.getAuditLogs({ category: category, query: query });
    var options = '<option value="all">All categories</option>' + data.categories.map(function (item) {
      return '<option value="' + ui.esc(item) + '"' + (category === item ? " selected" : "") + '>' + ui.esc(item) + '</option>';
    }).join("");

    var rows = data.items.map(function (item) {
      return '<tr><td class="muted small nowrap">' + ui.formatDate(item.time) + '</td>' +
        '<td><b>' + ui.esc(item.actor) + '</b><div class="small muted">' + ui.esc(item.actorRole) + '</div></td>' +
        '<td><span class="tag plain">' + ui.esc(item.category) + '</span></td>' +
        '<td>' + ui.esc(item.action) + '</td>' +
        '<td class="muted">' + ui.esc(item.target) + '</td>' +
        '<td>' + ui.esc(item.result) + '</td>' +
        '<td class="mono small">' + ui.esc(item.ip) + '</td></tr>';
    }).join("");

    var html = ui.pageHead("Audit log", "Every configuration, voting, data, security, and system event.",
      '<span class="tag brand plain">' + data.total + ' entries</span>');

    html += '<div class="card" style="margin-bottom:16px"><div class="row">' +
      '<div class="field" style="margin:0;min-width:200px"><label for="audit-category">Category</label>' +
      '<select id="audit-category">' + options + '</select></div>' +
      '<div class="field" style="margin:0;flex:1;min-width:220px"><label for="audit-query">Search</label>' +
      '<input id="audit-query" type="text" placeholder="Actor, action, target, or IP" value="' + ui.esc(query) + '"></div>' +
      '</div></div>';

    html += '<div class="card flush table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Time</th><th>Actor</th><th>Category</th><th>Action</th><th>Target</th><th>Result</th><th>IP</th>' +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="7"><div class="empty">No matching log entries.</div></td></tr>') +
      '</tbody></table></div>';

    html += '<p class="small muted" style="margin-top:12px">Audit entries are append-only. ' +
      'Ballot submissions are recorded without a voter identity, so the log cannot be used to reconstruct a ballot.</p>';

    page.innerHTML = html;

    var select = document.getElementById("audit-category");
    var input = document.getElementById("audit-query");
    select.addEventListener("change", function () {
      category = select.value;
      render();
    });
    var timer = null;
    input.addEventListener("input", function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        query = input.value;
        render();
        var next = document.getElementById("audit-query");
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }, 200);
    });
  }

  render();
})();
