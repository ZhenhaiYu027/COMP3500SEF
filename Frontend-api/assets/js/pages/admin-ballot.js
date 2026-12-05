(function () {
  "use strict";

  var user = EMVS.requireAdmin();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("admin-elections");
  var page = document.getElementById("page");
  var params = new URLSearchParams(window.location.search);
  var selectedId = params.get("id");

  function escape(value) { return ui.esc(value == null ? "" : String(value)); }

  function optionsFor(contest) {
    return (contest.options || []).map(function (option) {
      return '<li><b>' + escape(option.label) + '</b>' +
        (option.description ? ' <span class="small muted">' + escape(option.description) + '</span>' : '') +
        (option.meta ? ' <span class="tag plain">' + escape(option.meta) + '</span>' : '') +
        '</li>';
    }).join("");
  }

  function candidateForm(contest) {
    return '<form data-candidate-form="' + escape(contest.id) + '" class="card" style="margin-top:10px">' +
      '<div class="card-head"><div><h3>Add candidate to ' + escape(contest.title) + '</h3>' +
      '<p class="small muted">Candidate is stored separately and automatically appears as a ballot option.</p></div></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>Number</label><input type="number" name="candidateNo" min="1" placeholder="1"></div>' +
      '<div class="field"><label>Full name</label><input type="text" name="fullName" required placeholder="e.g. Emily Chen"></div>' +
      '<div class="field"><label>College</label><input type="text" name="college" placeholder="School of Computer Science"></div>' +
      '<div class="field"><label>Year</label><input type="text" name="year" placeholder="Year 3"></div>' +
      '<div class="field" style="grid-column:1/-1"><label>Slogan</label><input type="text" name="slogan" placeholder="One-line campaign slogan"></div>' +
      '<div class="field" style="grid-column:1/-1"><label>Manifesto</label><textarea name="manifesto" rows="2" placeholder="Short statement"></textarea></div>' +
      '</div>' +
      '<button class="btn sm" type="submit">Add candidate</button>' +
      '</form>';
  }

  function optionForm(contest) {
    return '<form data-option-form="' + escape(contest.id) + '" class="card" style="margin-top:10px">' +
      '<div class="card-head"><div><h3>Add option to ' + escape(contest.title) + '</h3>' +
      '<p class="small muted">For a referendum add options such as For / Against.</p></div></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>Label</label><input type="text" name="label" required placeholder="For / Against"></div>' +
      '<div class="field"><label>Meta</label><input type="text" name="meta" placeholder="For"></div>' +
      '<div class="field" style="grid-column:1/-1"><label>Description</label><input type="text" name="description" placeholder="What this option means"></div>' +
      '</div>' +
      '<button class="btn sm" type="submit">Add option</button>' +
      '</form>';
  }

  function contestCard(election, contest, index, locked) {
    var options = optionsFor(contest);
    var form = "";
    if (!locked) form = contest.kind === "single" ? candidateForm(contest) : optionForm(contest);
    return '<section class="card" style="margin-bottom:14px">' +
      '<div class="card-head"><div><span class="tag brand plain">Contest ' + String(index + 1).padStart(2, "0") +
      ' · ' + escape(contest.kind) + '</span><h2 style="margin-top:8px">' + escape(contest.title) + '</h2>' +
      (contest.instruction ? '<p class="small muted">' + escape(contest.instruction) + '</p>' : '') +
      '</div></div>' +
      (options ? '<ul class="plain-list">' + options + '</ul>' : '<div class="note">No options yet.</div>') +
      form +
      '</section>';
  }

  function render() {
    var elections;
    try {
      elections = EMVS.api.getElections();
    } catch (err) {
      page.innerHTML = ui.errorState("Could not load elections", ui.esc(err.message), '<a class="btn" href="admin-elections.html">Back</a>');
      return;
    }
    if (!elections.length) {
      page.innerHTML = '<a class="link-back" href="admin-elections.html">← Back to elections</a>' +
        ui.emptyState("No elections yet", "Create a draft election first.", '<a class="btn" href="admin-elections.html">New election</a>');
      return;
    }

    var selected = null;
    for (var i = 0; i < elections.length; i += 1) {
      if (String(elections[i].id) === String(selectedId)) { selected = elections[i]; break; }
    }
    if (!selected) selected = elections[0];
    selectedId = selected.id;
    var locked = selected.status !== "draft" && selected.status !== "upcoming";

    var select = '<div class="field" style="max-width:520px"><label for="election-select">Election</label>' +
      '<select class="select" id="election-select">' + elections.map(function (election) {
        return '<option value="' + escape(election.id) + '"' +
          (String(election.id) === String(selected.id) ? ' selected' : '') + '>' +
          escape(election.title) + ' · ' + escape(election.status) + '</option>';
      }).join("") + '</select></div>';

    var html = '<a class="link-back" href="admin-elections.html">← Back to elections</a>' +
      ui.pageHead("Ballot setup", "Add contests, candidates and referendum options before opening voting.",
        ui.statusTag(selected.status)) +
      '<div class="note" style="margin-bottom:16px">' +
      'Draft → Add contests/candidates → Schedule → Open voting. Opening voting locks the ballot and makes it available to voters.' +
      '</div>' +
      select +
      (locked
        ? '<div class="callout" style="margin:16px 0"><div><b>Ballot locked.</b> This election is ' + escape(selected.status) +
          '; existing contests and options cannot be changed.</div></div>'
        : '') +
      '<div style="margin-top:20px">' +
      ((selected.contests || []).length
        ? selected.contests.map(function (contest, index) {
            return contestCard(selected, contest, index, locked);
          }).join("")
        : ui.emptyState("No contests yet", "Add at least one contest. A candidate election needs candidates; a referendum needs options.", "")) +
      '</div>';

    if (!locked) {
      html += '<form id="add-contest-form" class="card" style="margin-top:18px">' +
        '<div class="card-head"><div><h2>Add contest</h2><p class="small muted">A single-seat contest uses candidates; a referendum uses options.</p></div></div>' +
        '<div class="form-grid">' +
        '<div class="field"><label>Title</label><input name="title" type="text" required placeholder="e.g. Student Council President"></div>' +
        '<div class="field"><label>Type</label><select name="kind">' +
        '<option value="single">Single candidate contest</option><option value="yesno">Referendum (options)</option></select></div>' +
        '<div class="field" style="grid-column:1/-1"><label>Instruction</label><input name="instruction" type="text" placeholder="Choose one option. The candidate with the most votes wins."></div>' +
        '</div><button class="btn" type="submit">Add contest</button></form>';
    }

    page.innerHTML = html;
    var selectElement = document.getElementById("election-select");
    if (selectElement) {
      selectElement.addEventListener("change", function () {
        window.location.href = "admin-ballot.html?id=" + encodeURIComponent(selectElement.value);
      });
    }

    function formValues(form) {
      var values = {};
      Array.prototype.forEach.call(form.querySelectorAll("input, textarea, select"), function (input) {
        if (input.name) values[input.name] = input.value;
      });
      return values;
    }

    page.querySelectorAll("[data-candidate-form]").forEach(function (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var values = formValues(form);
        try {
          EMVS.api.addCandidate(form.getAttribute("data-candidate-form"), values);
          EMVS.flash("Candidate added.", "success");
          render();
        } catch (err) {
          EMVS.flash(err.message, "error");
          ui.renderFlash();
        }
      });
    });

    page.querySelectorAll("[data-option-form]").forEach(function (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var values = formValues(form);
        try {
          EMVS.api.addOption(form.getAttribute("data-option-form"), values);
          EMVS.flash("Option added.", "success");
          render();
        } catch (err) {
          EMVS.flash(err.message, "error");
          ui.renderFlash();
        }
      });
    });

    var addContest = document.getElementById("add-contest-form");
    if (addContest) {
      addContest.addEventListener("submit", function (event) {
        event.preventDefault();
        var values = formValues(addContest);
        try {
          EMVS.api.addContest(selected.id, values);
          EMVS.flash("Contest added.", "success");
          render();
        } catch (err) {
          EMVS.flash(err.message, "error");
          ui.renderFlash();
        }
      });
    }

    ui.renderFlash();
  }

  render();
})();
