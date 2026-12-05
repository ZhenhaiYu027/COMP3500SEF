(function () {
  "use strict";

  var user = EMVS.requireAdmin();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("admin-elections");

  var page = document.getElementById("page");

  function actionFor(election) {
    if (election.status === "draft") {
      return '<button class="btn ghost sm" data-action="upcoming" data-id="' + ui.esc(election.id) + '">Schedule</button>';
    }
    if (election.status === "upcoming") {
      var disabled = !election.contests || !election.contests.length;
      return '<button class="btn sm" data-action="active" data-id="' + ui.esc(election.id) + '"' +
        (disabled ? ' disabled title="Add at least one contest first"' : "") + '>Open voting</button>';
    }
    if (election.status === "active") {
      return '<button class="btn sm" data-action="closed" data-id="' + ui.esc(election.id) + '">Close voting</button>';
    }
    if (election.status === "closed" && election.results && !election.resultsPublished) {
      return '<button class="btn sm" data-action="publish" data-id="' + ui.esc(election.id) + '">Publish results</button>';
    }
    if (election.resultsPublished) {
      return '<a class="btn ghost sm" href="result.html?id=' + encodeURIComponent(election.id) + '">View results</a>';
    }
    return "";
  }

  function render() {
    var elections = EMVS.api.getElections();
    var rows = elections.map(function (election) {
      return '<tr><td><b>' + ui.esc(election.title) + '</b><div class="small muted">' +
        ui.esc(election.type) + ' · ' + ui.esc(election.constituency) + '</div></td>' +
        '<td>' + ui.statusTag(election.status) + '</td>' +
        '<td class="muted small">' + ui.formatDay(election.startsAt) + ' → ' + ui.formatDay(election.endsAt) + '</td>' +
        '<td class="muted">' + election.contestCount + ' / ' + election.candidateCount + '</td>' +
        '<td>' + ui.formatNumber(election.ballotsCast) + '</td>' +
        '<td>' + election.turnout + '%</td>' +
        '<td><span class="tag plain">' + (election.resultsPublished ? "Published" :
          (election.results ? "Counted" : "No results")) + '</span></td>' +
        '<td><div class="table-actions">' + actionFor(election) +
        ' <a class="btn ghost sm" href="election.html?id=' + encodeURIComponent(election.id) + '">Details</a>' +
        '</div></td></tr>';
    }).join("");

    var html = ui.pageHead("Manage elections", "Schedule, open, close, and publish results.",
      '<a class="btn ghost" href="admin-ballot.html">Ballot setup</a> <a class="btn" href="#" id="new-election">New election</a>');

    html += '<div class="note" style="margin-bottom:16px">Opening voting locks the ballot configuration. ' +
      'Closing voting creates the count snapshot; publishing makes it visible to voters.</div>';

    html += '<div class="card flush table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Election</th><th>Status</th><th>Voting period</th><th>Contests / candidates</th>' +
      '<th>Ballots</th><th>Turnout</th><th>Results</th><th style="text-align:right">Actions</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';

    html += '<dialog id="create-dialog"><form id="create-form" novalidate>' +
      '<div class="dialog-head"><h2>New election</h2><p>Creates a draft. Contests and candidates are configured separately.</p></div>' +
      '<div class="dialog-body"><div class="form-grid">' +
      '<div class="field" style="grid-column:1/-1"><label for="new-title">Title</label>' +
      '<input id="new-title" type="text" placeholder="e.g. 2026 Autumn By-Election" required></div>' +
      '<div class="field"><label for="new-type">Type</label><select id="new-type">' +
      '<option>Student Council</option><option>Referendum</option><option>By-election</option><option>Other</option>' +
      '</select></div>' +
      '<div class="field"><label for="new-eligible">Eligible voters</label>' +
      '<input id="new-eligible" type="text" inputmode="numeric" value="0"></div>' +
      '<div class="field"><label for="new-start">Voting starts</label>' +
      '<input id="new-start" type="text" placeholder="YYYY-MM-DD HH:MM" autocomplete="off">' +
      '<div class="hint">Local time, 24-hour (e.g. 2026-11-01 08:00)</div></div>' +
      '<div class="field"><label for="new-end">Voting ends</label>' +
      '<input id="new-end" type="text" placeholder="YYYY-MM-DD HH:MM" autocomplete="off">' +
      '<div class="hint">Local time, 24-hour (e.g. 2026-11-03 20:00)</div></div>' +
      '<div class="field" style="grid-column:1/-1"><label for="new-constituency">Constituency</label>' +
      '<input id="new-constituency" type="text" value="All students"></div>' +
      '<div class="field" style="grid-column:1/-1"><label for="new-eligibility">Eligibility</label>' +
      '<input id="new-eligibility" type="text" value="All current students"></div>' +
      '<div class="field" style="grid-column:1/-1"><label for="new-summary">Summary</label>' +
      '<textarea id="new-summary" rows="3" placeholder="What is this election about?"></textarea></div>' +
      '</div></div>' +
      '<div class="dialog-foot"><button class="btn ghost" type="button" data-close>Cancel</button>' +
      '<button class="btn" type="submit">Create draft</button></div>' +
      '</form></dialog>';

    page.innerHTML = html;

    if (ui.attachDateTimePicker) {
      ui.attachDateTimePicker(document.getElementById("new-start"));
      ui.attachDateTimePicker(document.getElementById("new-end"));
    }

    document.getElementById("new-election").addEventListener("click", function (event) {
      event.preventDefault();
      openCreate();
    });

    page.querySelectorAll("[data-action]").forEach(function (button) {
      button.addEventListener("click", function () {
        handleAction(button.getAttribute("data-action"), button.getAttribute("data-id"));
      });
    });

    var dialog = document.getElementById("create-dialog");
    dialog.querySelector("[data-close]").addEventListener("click", function () { dialog.close(); });
    document.getElementById("create-form").addEventListener("submit", submitCreate);

    if (window.location.hash === "#new") openCreate();
    ui.renderFlash();
  }

  function openCreate() {
    var dialog = document.getElementById("create-dialog");
    var start = new Date(Date.now() + 86400000);
    start.setHours(8, 0, 0, 0);
    var end = new Date(start.getTime() + 2 * 86400000);
    end.setHours(20, 0, 0, 0);
    document.getElementById("new-start").value = toLocalInput(start);
    document.getElementById("new-end").value = toLocalInput(end);
    dialog.showModal();
  }

  function toLocalInput(date) {
    var pad = function (value) { return String(value).padStart(2, "0"); };
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
      " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function parseLocalInput(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(value || "").trim());
    if (!match) return null;
    var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]),
      Number(match[4]), Number(match[5]), 0, 0);
    if (date.getFullYear() !== Number(match[1]) ||
        date.getMonth() !== Number(match[2]) - 1 ||
        date.getDate() !== Number(match[3]) ||
        date.getHours() !== Number(match[4]) ||
        date.getMinutes() !== Number(match[5])) {
      return null;
    }
    return date;
  }

  function showFormError(message) {
    var dialog = document.getElementById("create-dialog");
    var note = dialog.querySelector(".note-inline");
    if (!note) {
      note = document.createElement("div");
      note.className = "flash error note-inline";
      note.style.margin = "0 22px 12px";
      dialog.querySelector(".dialog-body").appendChild(note);
    }
    note.textContent = message;
  }

  function submitCreate(event) {
    event.preventDefault();
    var dialog = document.getElementById("create-dialog");
    var start = parseLocalInput(document.getElementById("new-start").value);
    var end = parseLocalInput(document.getElementById("new-end").value);
    if (!start) {
      showFormError("Use YYYY-MM-DD HH:MM for voting starts (24-hour local time).");
      return;
    }
    if (!end) {
      showFormError("Use YYYY-MM-DD HH:MM for voting ends (24-hour local time).");
      return;
    }
    try {
      EMVS.api.createElection({
        title: document.getElementById("new-title").value,
        type: document.getElementById("new-type").value,
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        constituency: document.getElementById("new-constituency").value,
        eligibility: document.getElementById("new-eligibility").value,
        eligibleVoters: document.getElementById("new-eligible").value,
        summary: document.getElementById("new-summary").value
      });
      dialog.close();
      EMVS.flash("Draft election created.", "success");
      render();
    } catch (err) {
      showFormError(err.message);
    }
  }

  function handleAction(action, id) {
    var election = EMVS.api.getElection(id);
    if (!election) return;
    if (action === "publish") {
      ui.confirmDialog({
        title: "Publish results?",
        subtitle: election.title,
        message: "Published results become visible to every voter and cannot be unpublished.",
        confirmText: "Publish results"
      }).then(function (confirmed) {
        if (!confirmed) return;
        try {
          EMVS.api.publishResults(election.id);
          EMVS.flash("Results published.", "success");
          render();
        } catch (err) {
          EMVS.flash(err.message, "error");
          render();
        }
      });
      return;
    }

    var target = action;
    var label = target === "active" ? "Open voting" : (target === "closed" ? "Close voting" : "Schedule election");
    ui.confirmDialog({
      title: label + "?",
      subtitle: election.title,
      message: target === "active"
        ? "Voting will open and the ballot configuration will be locked."
        : (target === "closed"
          ? "Voting will close and a count snapshot will be created. This cannot be undone."
          : "The election will move from draft to scheduled."),
      confirmText: label
    }).then(function (confirmed) {
      if (!confirmed) return;
      try {
        EMVS.api.setStatus(election.id, target);
        EMVS.flash(label + " completed.", "success");
        render();
      } catch (err) {
        EMVS.flash(err.message, "error");
        render();
      }
    });
  }

  render();
})();
