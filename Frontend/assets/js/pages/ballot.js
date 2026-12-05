(function () {
  "use strict";

  var user = EMVS.requireVoter();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("elections");

  var page = document.getElementById("page");
  var id = new URLSearchParams(window.location.search).get("id");
  var ballot;

  if (!id) {
    page.innerHTML = ui.errorState("No election selected", "Open an election from the list and choose “Vote now”.",
      '<a class="btn" href="elections.html">Browse elections</a>');
    return;
  }

  try {
    ballot = EMVS.api.getBallot(id);
  } catch (err) {
    var action = '<a class="btn" href="election.html?id=' + encodeURIComponent(id) + '">Election details</a>';
    if (err.code === "ALREADY_VOTED") {
      action = '<a class="btn" href="success.html?id=' + encodeURIComponent(id) + '">View your receipt</a>';
    }
    page.innerHTML = '<a class="link-back" href="elections.html">← Back to elections</a>' +
      ui.errorState("This ballot is not available", ui.esc(err.message), action);
    return;
  }

  var answers = {};

  function optionRow(contest, option, abstain) {
    var value = abstain ? "__abstain" : option.id;
    return '<label class="option' + (abstain ? " abstain" : "") + '">' +
      '<input type="radio" name="contest-' + ui.esc(contest.id) + '" value="' + ui.esc(value) +
      '" data-contest="' + ui.esc(contest.id) + '">' +
      '<span class="radio"></span>' +
      '<span><span class="opt-title">' + ui.esc(abstain ? "Abstain from this contest" : option.label) + '</span>' +
      (abstain
        ? '<span class="opt-desc">No selection. Counted as an abstention, not a vote for any option.</span>'
        : (option.description ? '<span class="opt-desc">' + ui.esc(option.description) + '</span>' : "") +
          (option.meta ? '<span class="opt-meta">' + ui.esc(option.meta) + '</span>' : "")) +
      '</span></label>';
  }

  function contestSection(contest, index) {
    var options = contest.options.map(function (option) {
      return optionRow(contest, option, false);
    }).join("");
    options += optionRow(contest, null, true);

    return '<section class="card contest-block" data-block="' + ui.esc(contest.id) + '">' +
      '<div class="contest-title-row"><span class="contest-no">' + String(index + 1).padStart(2, "0") + '</span>' +
      '<div><h2>' + ui.esc(contest.title) + '</h2>' +
      '<div class="instruction">' + ui.esc(contest.instruction) + '</div></div></div>' +
      '<div class="option-list">' + options + '</div></section>';
  }

  function summaryRows() {
    return ballot.contests.map(function (contest) {
      var value = answers[contest.id];
      var text = "Not selected";
      var missing = true;
      if (value === null) { text = "Abstained"; missing = false; }
      else if (value !== undefined) {
        var option = contest.options.filter(function (item) { return item.id === value; })[0];
        if (option) { text = option.label; missing = false; }
      }
      return '<div class="summary-row"><span class="k">' + ui.esc(contest.title) + '</span>' +
        '<span class="val' + (missing ? " missing" : "") + '">' + ui.esc(text) + '</span></div>';
    }).join("");
  }

  var html = '<a class="link-back" href="election.html?id=' + encodeURIComponent(ballot.electionId) + '">← Back to election</a>' +
    ui.pageHead("Mark your ballot", ui.esc(ballot.title) + ' · Closes ' + ui.formatDate(ballot.endsAt),
      '<span class="small muted">Ballot ' + ui.esc(ballot.ballotVersion) + '</span>');

  html += '<div class="steps card" style="padding:14px 18px;margin-bottom:18px">' +
    '<div class="s on"><b></b>Mark ballot</div><div class="s"><b></b>Review</div><div class="s"><b></b>Done</div></div>';

  html += '<div class="ballot-layout"><div>' +
    ballot.contests.map(contestSection).join("") +
    '<div class="note">Your ballot is stored separately from your identity. ' +
    'You can abstain on any contest; the ballot is still valid.</div></div>';

  html += '<aside><div class="card summary-card">' +
    '<div class="card-head"><h2>Your choices</h2><span class="summary-progress"><span class="count" id="summary-count">0 / ' +
    ballot.contests.length + '</span></span></div>' +
    '<div class="summary-list" id="summary-list">' + summaryRows() + '</div>' +
    '<div style="margin-top:14px;display:grid;gap:8px">' +
    '<button class="btn block" type="button" id="submit-ballot" disabled>Review &amp; submit</button>' +
    '<button class="btn ghost block" type="button" id="abstain-all">Abstain from all contests</button>' +
    '</div>' +
    '<p class="small muted" style="margin:12px 0 0">Once submitted, the ballot cannot be changed. ' +
    'The receipt contains no selections.</p></div></aside></div>';

  page.innerHTML = html;

  var summaryList = document.getElementById("summary-list");
  var summaryCount = document.getElementById("summary-count");
  var submitButton = document.getElementById("submit-ballot");

  function updateSummary() {
    summaryList.innerHTML = summaryRows();
    var done = Object.keys(answers).length;
    summaryCount.textContent = done + " / " + ballot.contests.length;
    submitButton.disabled = done !== ballot.contests.length;
  }

  page.querySelectorAll("input[type=radio]").forEach(function (input) {
    input.addEventListener("change", function () {
      var contestId = input.getAttribute("data-contest");
      answers[contestId] = input.value === "__abstain" ? null : input.value;
      var block = input.closest("[data-block]");
      block.querySelectorAll(".option").forEach(function (label) {
        label.classList.toggle("is-selected", label.contains(input));
      });
      updateSummary();
    });
  });

  document.getElementById("abstain-all").addEventListener("click", function () {
    ballot.contests.forEach(function (contest) {
      var block = page.querySelector('[data-block="' + contest.id + '"]');
      var input = block.querySelector('input[value="__abstain"]');
      input.checked = true;
      answers[contest.id] = null;
      block.querySelectorAll(".option").forEach(function (label) {
        label.classList.toggle("is-selected", label.contains(input));
      });
    });
    updateSummary();
  });

  submitButton.addEventListener("click", function () {
    if (Object.keys(answers).length !== ballot.contests.length) return;
    ui.confirmDialog({
      title: "Submit your ballot?",
      subtitle: ballot.title,
      message: "Once submitted, your ballot cannot be changed. You will receive a receipt that proves you voted, without revealing your choices.",
      confirmText: "Submit ballot"
    }).then(function (confirmed) {
      if (!confirmed) return;
      submitButton.disabled = true;
      submitButton.textContent = "Submitting…";
      try {
        var receipt = EMVS.api.castBallot(ballot.electionId, answers, EMVS.randomKey());
        EMVS.redirect("success.html?id=" + encodeURIComponent(ballot.electionId),
          "Your ballot has been recorded. Receipt " + receipt.receipt + ".", "success");
      } catch (err) {
        submitButton.disabled = false;
        submitButton.textContent = "Review & submit";
        var flash = document.getElementById("flash");
        flash.innerHTML = '<div class="flash error">' + ui.esc(err.message) + '</div>';
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });
})();
