(function () {
  "use strict";

  var user = EMVS.requireVoter();
  if (!user) return;
  var ui = EMVS.ui;
  ui.mount("elections");
  var page = document.getElementById("page");
  var current = "all";

  function render() {
    var elections = EMVS.api.getElections().filter(function (election) { return election.status !== "draft"; });
    var counts = { all: elections.length, active: 0, upcoming: 0, closed: 0 };
    elections.forEach(function (election) {
      if (counts[election.status] !== undefined) counts[election.status] += 1;
    });

    var list = current === "all" ? elections : elections.filter(function (election) {
      return election.status === current;
    });

    var chips = [
      ["all", "All", counts.all],
      ["active", "Voting open", counts.active],
      ["upcoming", "Starting soon", counts.upcoming],
      ["closed", "Closed", counts.closed]
    ].map(function (item) {
      return '<button type="button" class="chip' + (current === item[0] ? " active" : "") +
        '" data-filter="' + item[0] + '">' + item[1] + ' <span class="small">(' + item[2] + ')</span></button>';
    }).join("");

    var html = ui.pageHead("Elections", "Every election you are eligible to see, with its current stage.",
      '<a class="btn ghost" href="results.html">Results</a>');
    html += '<div class="chips">' + chips + '</div>';

    if (list.length) {
      html += '<div class="grid cols-3">' + list.map(function (election) {
        return ui.electionCard(election);
      }).join("") + '</div>';
    } else {
      html += ui.emptyState("Nothing in this filter", "Try another status or view all elections.",
        '<button class="btn ghost" type="button" data-filter="all">Show all</button>');
    }

    page.innerHTML = html;

    page.querySelectorAll("[data-filter]").forEach(function (button) {
      button.addEventListener("click", function () {
        current = button.getAttribute("data-filter");
        render();
      });
    });
  }

  render();
})();
