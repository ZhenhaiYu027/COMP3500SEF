/* Shared UI helpers: chrome, cards, chart, dialogs. */
(function () {
  "use strict";

  var FLASH_KEY = "emvs.flash";
  var STATUS_LABEL = {
    draft: "Draft",
    upcoming: "Starting soon",
    active: "Voting open",
    closed: "Voting closed"
  };

  function esc(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function formatDate(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function formatDay(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }

  function formatTime(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString("en-GB");
  }

  function daysLeft(value) {
    var diff = new Date(value).getTime() - Date.now();
    if (isNaN(diff)) return 0;
    return Math.max(0, Math.ceil(diff / 86400000));
  }

  function initials(name) {
    var parts = String(name || "?").trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function statusLabel(status) {
    return STATUS_LABEL[status] || status;
  }

  function statusTag(status) {
    return '<span class="tag ' + esc(status) + '">' + esc(statusLabel(status)) + '</span>';
  }

  function pageHead(title, subtitle, actions) {
    return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' +
      (subtitle ? '<p class="sub">' + subtitle + '</p>' : "") + '</div>' +
      (actions ? '<div class="row" style="justify-content:flex-end">' + actions + '</div>' : "") +
      '</div>';
  }

  function navLink(active, key, href, label) {
    return '<a href="' + href + '" class="' + (active === key ? "active" : "") + '">' + label + '</a>';
  }

  function header(active) {
    var user = EMVS.user();
    var admin = user && user.role === "admin";
    var home = admin ? "admin.html" : "home.html";
    var links;

    if (admin) {
      links = [
        navLink(active, "admin", "admin.html", "Overview"),
        navLink(active, "admin-elections", "admin-elections.html", "Elections"),
        navLink(active, "admin-audit", "admin-audit.html", "Audit log")
      ];
    } else {
      links = [
        navLink(active, "home", "home.html", "My elections"),
        navLink(active, "elections", "elections.html", "Elections"),
        navLink(active, "results", "results.html", "Results")
      ];
    }

    var logo =
      '<span class="brand-mark">' +
        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" ' +
        'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="3" y="11" width="18" height="10" rx="2"/>' +
        '<path d="M7 11V7a5 5 0 0 1 10 0v4"/><path d="M12 15v2"/></svg>' +
      '</span>';

    var right = "";
    if (user) {
      right = '<span class="user-chip"><span class="avatar">' + esc(initials(user.name)) + '</span>' +
        '<span>' + esc(user.name) + '</span></span>' +
        '<button class="btn ghost sm" type="button" data-logout>Log out</button>';
    }

    return '<header class="topbar"><div class="topbar-inner">' +
      '<a class="brand" href="' + home + '">' + logo + 'EMVS</a>' +
      '<nav class="nav-links">' + links.join("") + '</nav>' +
      '<div class="nav-right">' + right + '</div>' +
      '</div></header>';
  }

  function footer() {
    var year = new Date().getFullYear();
    return '<footer class="site-footer"><div class="inner">' +
      '<span>EMVS · Election Management &amp; Voting System · ' + year + '</span>' +
      '<span>Course demo · Simulated data · <a href="#" data-reset>Reset demo</a></span>' +
      '</div></footer>';
  }

  function renderFlash() {
    var host = document.getElementById("flash");
    if (!host) return;
    var raw = null;
    try { raw = sessionStorage.getItem(FLASH_KEY); } catch (err) { raw = null; }
    if (!raw) return;
    try {
      var data = JSON.parse(raw);
      host.innerHTML = '<div class="flash ' + esc(data.type || "info") + '">' + esc(data.message) + '</div>';
    } catch (err) {
      host.innerHTML = "";
    }
    try { sessionStorage.removeItem(FLASH_KEY); } catch (err) { /* demo */ }
  }

  function mount(active) {
    var headerHost = document.getElementById("site-header");
    if (headerHost) headerHost.innerHTML = header(active);
    var footerHost = document.getElementById("site-footer");
    if (footerHost) footerHost.innerHTML = footer();

    var logoutButton = document.querySelector("[data-logout]");
    if (logoutButton) {
      logoutButton.addEventListener("click", function () {
        EMVS.logout();
        window.location.href = "login.html";
      });
    }
    var resetLink = document.querySelector("[data-reset]");
    if (resetLink) {
      resetLink.addEventListener("click", function (event) {
        event.preventDefault();
        confirmDialog({
          title: "Reset demo data?",
          message: "This clears votes, registrations, and elections stored in this browser.",
          confirmText: "Reset demo"
        }).then(function (confirmed) {
          if (confirmed) EMVS.resetDemo();
        });
      });
    }
    renderFlash();
  }

  function electionCard(election) {
    var voted = EMVS.api.getVotingStatus(election.id).hasVoted;
    var actions = "";

    if (election.status === "active") {
      actions = voted
        ? '<a class="btn ghost sm" href="success.html?id=' + encodeURIComponent(election.id) + '">View receipt</a>'
        : '<a class="btn sm" href="ballot.html?id=' + encodeURIComponent(election.id) + '">Vote now</a>';
    }
    actions += '<a class="btn ghost sm" href="election.html?id=' + encodeURIComponent(election.id) + '">Details</a>';
    if (election.resultsPublished) {
      actions += '<a class="btn ghost sm" href="result.html?id=' + encodeURIComponent(election.id) + '">Results</a>';
    }

    return '<article class="ecard">' +
      '<div class="spread"><a class="title" href="election.html?id=' + encodeURIComponent(election.id) + '">' +
        esc(election.title) + '</a>' + statusTag(election.status) + '</div>' +
      '<div class="small muted">' + esc(election.summary) + '</div>' +
      '<div class="meta"><span>' + esc(election.type) + '</span><span>' + esc(election.constituency) + '</span>' +
        '<span>' + esc(formatDay(election.endsAt)) + '</span></div>' +
      '<div class="meta"><span>' + formatNumber(election.ballotsCast) + ' ballots</span>' +
        '<span>' + election.turnout + '% turnout</span>' +
        '<span>' + election.contestCount + ' contests</span></div>' +
      '<div class="foot">' + actions + '</div>' +
      '</article>';
  }

  function statCard(label, value, sub) {
    return '<div class="stat"><div class="k">' + esc(label) + '</div>' +
      '<div class="v">' + esc(value) + '</div>' +
      (sub ? '<div class="small muted">' + sub + '</div>' : "") + '</div>';
  }

  function emptyState(title, text, action) {
    return '<div class="card"><div class="empty">' +
      '<div class="big">' + esc(title) + '</div>' +
      '<div class="small">' + text + '</div>' +
      (action ? '<div style="margin-top:14px">' + action + '</div>' : "") +
      '</div></div>';
  }

  function errorState(title, text, action) {
    return '<div class="card"><div class="empty">' +
      '<div class="big">' + esc(title) + '</div>' +
      '<div class="small">' + text + '</div>' +
      (action ? '<div style="margin-top:14px">' + action + '</div>' : "") +
      '</div></div>';
  }

  function turnoutChart(series) {
    if (!series || !series.length) return '<div class="empty"><div class="big">No turnout data yet</div></div>';

    var width = 640;
    var height = 220;
    var left = 38;
    var right = 16;
    var top = 16;
    var bottom = 30;
    var plotW = width - left - right;
    var plotH = height - top - bottom;
    var maxValue = 0;
    series.forEach(function (point) { maxValue = Math.max(maxValue, point.value); });
    maxValue = Math.max(10, Math.ceil(maxValue / 10) * 10);

    function x(index) {
      return left + (series.length === 1 ? plotW / 2 : (plotW * index) / (series.length - 1));
    }
    function y(value) {
      return top + plotH - (value / maxValue) * plotH;
    }

    var parts = [];
    parts.push('<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Cumulative turnout by hour">');

    for (var g = 0; g <= 4; g += 1) {
      var value = (maxValue / 4) * g;
      var gy = y(value);
      parts.push('<line class="chart-grid" x1="' + left + '" y1="' + gy + '" x2="' + (width - right) + '" y2="' + gy + '"/>');
      parts.push('<text class="chart-axis" x="' + (left - 8) + '" y="' + (gy + 3) + '" text-anchor="end">' + Math.round(value) + '%</text>');
    }

    var linePoints = series.map(function (point, index) {
      return x(index).toFixed(1) + "," + y(point.value).toFixed(1);
    }).join(" ");
    var areaPoints = left + "," + y(0) + " " + linePoints + " " + x(series.length - 1) + "," + y(0);

    parts.push('<polygon class="chart-area" points="' + areaPoints + '"/>');
    parts.push('<polyline class="chart-line" points="' + linePoints + '"/>');

    series.forEach(function (point, index) {
      if (series.length <= 8 || index % 2 === 0 || index === series.length - 1) {
        parts.push('<text class="chart-axis" x="' + x(index) + '" y="' + (height - 8) + '" text-anchor="middle">' + esc(point.time) + '</text>');
      }
      parts.push('<circle class="chart-dot" cx="' + x(index) + '" cy="' + y(point.value) + '" r="3.2"/>');
    });

    parts.push('</svg>');
    parts.push('<div class="chart-note"><span>Cumulative turnout by hour</span><span>Latest: <b>' +
      series[series.length - 1].value + '%</b></span></div>');
    return '<div class="chart-wrap">' + parts.join("") + '</div>';
  }

  function resultBars(contest) {
    var options = (contest.options || []).slice().sort(function (a, b) { return b.votes - a.votes; });
    var rows = options.map(function (option, index) {
      var winner = option.winner;
      var width = Math.max(0, Math.min(100, Number(option.percentage) || 0));
      return '<div class="bar-row' + (winner ? " top" : "") + '">' +
        '<div class="rank' + (index === 0 ? " first" : "") + '">' + (index + 1) + '</div>' +
        '<div><div class="bar-head"><span class="bar-name">' + esc(option.label) +
          (winner ? '<span class="winner-badge">Winner</span>' : "") + '</span>' +
          '<span class="bar-count"><b>' + formatNumber(option.votes) + '</b> · ' + option.percentage + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + width + '%"></div></div></div>' +
        '</div>';
    }).join("");

    return '<div class="result-contest">' +
      '<div class="result-title"><h2>' + esc(contest.title) + '</h2>' +
      '<span class="meta">' + formatNumber(contest.totalVotes) + ' valid votes · ' +
      formatNumber(contest.blankVotes) + ' abstentions</span></div>' +
      rows + '</div>';
  }

  function confirmDialog(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var dialog = document.createElement("dialog");
      dialog.innerHTML = '<div class="dialog-head"><h2>' + esc(options.title || "Please confirm") + '</h2>' +
        (options.subtitle ? '<p>' + esc(options.subtitle) + '</p>' : "") + '</div>' +
        '<div class="dialog-body"><div class="note">' + esc(options.message || "") + '</div></div>' +
        '<div class="dialog-foot"><button class="btn ghost" type="button" data-cancel>Cancel</button>' +
        '<button class="btn" type="button" data-confirm>' + esc(options.confirmText || "Confirm") + '</button></div>';
      document.body.appendChild(dialog);

      function finish(value) {
        if (dialog.open) dialog.close();
        if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
        resolve(value);
      }

      dialog.querySelector("[data-cancel]").addEventListener("click", function () { finish(false); });
      dialog.querySelector("[data-confirm]").addEventListener("click", function () { finish(true); });
      dialog.addEventListener("cancel", function (event) { event.preventDefault(); finish(false); });
      dialog.showModal();
    });
  }


  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  var WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var activePickerClose = null;

  function pad2(value) {
    return (value < 10 ? "0" : "") + value;
  }

  function parseDateTimeValue(value) {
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

  function formatDateTimeValue(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" +
      pad2(date.getDate()) + " " + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  function sameDay(left, right) {
    return left.getFullYear() === right.getFullYear() &&
      left.getMonth() === right.getMonth() &&
      left.getDate() === right.getDate();
  }

  function defaultPickerDate() {
    var date = new Date();
    date.setHours(8, 0, 0, 0);
    return date;
  }

  function attachDateTimePicker(input) {
    if (!input || input.__dtpAttached) return;
    input.__dtpAttached = true;
    input.readOnly = true;
    input.classList.add("dtp-input");
    input.title = "Choose date and time";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("aria-haspopup", "dialog");
    input.setAttribute("aria-expanded", "false");

    var popup = null;
    var selected = null;
    var viewYear = 0;
    var viewMonth = 0;
    var originalValue = "";

    function updateInput() {
      input.value = selected ? formatDateTimeValue(selected) : "";
    }

    function position() {
      if (!popup) return;
      var rect = input.getBoundingClientRect();
      var host = input.closest("dialog");
      var bounds = host ? host.getBoundingClientRect() : {
        left: 8, top: 8, right: window.innerWidth - 8, bottom: window.innerHeight - 8
      };
      var width = Math.min(300, bounds.right - bounds.left - 16);
      var height = popup.offsetHeight || 340;
      var left = Math.min(Math.max(bounds.left + 8, rect.left), bounds.right - width - 8);
      var top = rect.bottom + 8;
      if (top + height > bounds.bottom - 8) {
        top = Math.max(bounds.top + 8, rect.top - height - 8);
      }
      popup.style.width = width + "px";
      popup.style.left = left + "px";
      popup.style.top = top + "px";
    }

    function render() {
      var first = new Date(viewYear, viewMonth, 1);
      var gridStart = new Date(viewYear, viewMonth, 1 - first.getDay());
      var today = new Date();
      var cells = [];

      for (var i = 0; i < 42; i += 1) {
        var day = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        var classes = "dtp-day";
        if (day.getMonth() !== viewMonth) classes += " muted";
        if (sameDay(day, today)) classes += " today";
        if (selected && sameDay(day, selected)) classes += " selected";
        var dayValue = day.getFullYear() + "-" + pad2(day.getMonth() + 1) + "-" + pad2(day.getDate());
        cells.push('<button type="button" class="' + classes + '" data-day="' + dayValue + '">' +
          day.getDate() + '</button>');
      }

      var hourOptions = "";
      for (var h = 0; h < 24; h += 1) {
        var hh = pad2(h);
        hourOptions += '<option value="' + hh + '"' +
          (selected && selected.getHours() === h ? " selected" : "") + '>' + hh + '</option>';
      }
      var minuteOptions = "";
      for (var m = 0; m < 60; m += 1) {
        var mm = pad2(m);
        minuteOptions += '<option value="' + mm + '"' +
          (selected && selected.getMinutes() === m ? " selected" : "") + '>' + mm + '</option>';
      }

      popup.innerHTML =
        '<div class="dtp-head">' +
          '<button type="button" class="dtp-nav" data-nav="-1" aria-label="Previous month">&lsaquo;</button>' +
          '<span class="dtp-title">' + MONTH_NAMES[viewMonth] + " " + viewYear + '</span>' +
          '<button type="button" class="dtp-nav" data-nav="1" aria-label="Next month">&rsaquo;</button>' +
        '</div>' +
        '<div class="dtp-week">' + WEEKDAY_NAMES.map(function (name) {
          return "<span>" + name + "</span>";
        }).join("") + '</div>' +
        '<div class="dtp-grid">' + cells.join("") + '</div>' +
        '<div class="dtp-time"><span>Time</span>' +
          '<select data-hour aria-label="Hour">' + hourOptions + '</select>' +
          '<span class="sep">:</span>' +
          '<select data-minute aria-label="Minute">' + minuteOptions + '</select>' +
          '<span>24-hour</span></div>' +
        '<div class="dtp-actions"><div class="left">' +
          '<button type="button" class="dtp-btn link" data-today>Today</button>' +
          '<button type="button" class="dtp-btn link" data-clear>Clear</button>' +
        '</div><div class="right">' +
          '<button type="button" class="dtp-btn" data-cancel>Cancel</button>' +
          '<button type="button" class="dtp-btn primary" data-done>Done</button>' +
        '</div></div>';

      popup.querySelectorAll("[data-nav]").forEach(function (button) {
        button.addEventListener("click", function () {
          viewMonth += Number(button.getAttribute("data-nav"));
          if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
          if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
          render();
        });
      });

      popup.querySelectorAll("[data-day]").forEach(function (button) {
        button.addEventListener("click", function () {
          var parts = button.getAttribute("data-day").split("-");
          selected = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]),
            selected ? selected.getHours() : 8, selected ? selected.getMinutes() : 0);
          viewYear = selected.getFullYear();
          viewMonth = selected.getMonth();
          updateInput();
          render();
        });
      });

      popup.querySelector("[data-hour]").addEventListener("change", function (event) {
        if (!selected) return;
        selected.setHours(Number(event.target.value));
        updateInput();
      });
      popup.querySelector("[data-minute]").addEventListener("change", function (event) {
        if (!selected) return;
        selected.setMinutes(Number(event.target.value));
        updateInput();
      });
      popup.querySelector("[data-today]").addEventListener("click", function () {
        var todayDate = new Date();
        selected = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate(),
          selected ? selected.getHours() : 8, selected ? selected.getMinutes() : 0);
        viewYear = selected.getFullYear();
        viewMonth = selected.getMonth();
        updateInput();
        render();
      });
      popup.querySelector("[data-clear]").addEventListener("click", function () {
        selected = null;
        input.value = "";
        closePicker();
      });
      popup.querySelector("[data-cancel]").addEventListener("click", function () {
        input.value = originalValue;
        closePicker();
      });
      popup.querySelector("[data-done]").addEventListener("click", function () {
        if (selected) updateInput();
        closePicker();
      });
      position();
    }

    function onOutside(event) {
      if (!popup) return;
      if (popup.contains(event.target) || input.contains(event.target)) return;
      closePicker();
    }

    function onKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePicker();
      }
    }

    function closePicker() {
      if (!popup) return;
      document.removeEventListener("mousedown", onOutside, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      if (popup.parentNode) popup.parentNode.removeChild(popup);
      popup = null;
      input.setAttribute("aria-expanded", "false");
      if (activePickerClose === closePicker) activePickerClose = null;
    }

    function openPicker() {
      if (popup) return;
      if (activePickerClose) activePickerClose();
      activePickerClose = closePicker;
      originalValue = input.value;
      selected = parseDateTimeValue(input.value) || defaultPickerDate();
      viewYear = selected.getFullYear();
      viewMonth = selected.getMonth();

      popup = document.createElement("div");
      popup.className = "dtp-popup";
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-label", "Choose date and time");
      var host = input.closest("dialog") || document.body;
      host.appendChild(popup);
      input.setAttribute("aria-expanded", "true");
      render();

      document.addEventListener("mousedown", onOutside, true);
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("resize", position);
      window.addEventListener("scroll", position, true);
    }

    input.addEventListener("click", openPicker);
    input.addEventListener("focus", openPicker);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
        event.preventDefault();
        openPicker();
      }
    });

    var dialog = input.closest("dialog");
    if (dialog) dialog.addEventListener("close", closePicker);
  }

  window.EMVS.ui = {
    esc: esc,
    formatDate: formatDate,
    formatDay: formatDay,
    formatTime: formatTime,
    formatNumber: formatNumber,
    daysLeft: daysLeft,
    initials: initials,
    statusLabel: statusLabel,
    statusTag: statusTag,
    pageHead: pageHead,
    mount: mount,
    renderFlash: renderFlash,
    electionCard: electionCard,
    statCard: statCard,
    emptyState: emptyState,
    errorState: errorState,
    turnoutChart: turnoutChart,
    resultBars: resultBars,
    confirmDialog: confirmDialog,
    attachDateTimePicker: attachDateTimePicker
  };
})();
