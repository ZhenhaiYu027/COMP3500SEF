(function () {
  "use strict";

  var errorHost = document.getElementById("login-error");
  var tabs = document.getElementById("auth-tabs");
  var voterForm = document.getElementById("voter-form");
  var adminForm = document.getElementById("admin-form");
  var mfaPanel = document.getElementById("mfa-panel");
  var mfaForm = document.getElementById("mfa-form");
  var mfaCode = document.getElementById("mfa-code");
  var mfaTarget = document.getElementById("mfa-target");
  var mfaBack = document.getElementById("mfa-back");
  var pending = null;

  try {
    var rawFlash = sessionStorage.getItem("emvs.flash");
    if (rawFlash) {
      var flashData = JSON.parse(rawFlash);
      errorHost.innerHTML = '<div class="flash ' + EMVS.ui.esc(flashData.type || "info") + '">' +
        EMVS.ui.esc(flashData.message) + '</div>';
      sessionStorage.removeItem("emvs.flash");
    }
  } catch (err) { /* demo */ }

  function showError(message) {
    errorHost.innerHTML = '<div class="flash error">' + EMVS.ui.esc(message) + '</div>';
  }

  function clearError() {
    errorHost.innerHTML = "";
  }

  function nextUrl(fallback) {
    var value = new URLSearchParams(window.location.search).get("next");
    if (!value) return fallback;
    if (!/^[a-z0-9-]+\.html(\?.*)?$/i.test(value)) return fallback;
    if (/^(login|register)\.html/i.test(value)) return fallback;
    return value;
  }

  function setTab(role) {
    var brand = document.querySelector(".auth-tabs");
    if (!brand) return;
    brand.querySelectorAll("button").forEach(function (button) {
      var on = button.getAttribute("data-tab") === role;
      button.classList.toggle("active", on);
      button.setAttribute("aria-selected", on ? "true" : "false");
    });
    voterForm.hidden = role !== "voter";
    adminForm.hidden = role !== "admin";
    mfaPanel.classList.remove("show");
    pending = null;
    clearError();
  }

  if (EMVS.user()) {
    window.location.replace(EMVS.user().role === "admin" ? "admin.html" : "home.html");
    return;
  }

  tabs.addEventListener("click", function (event) {
    var button = event.target.closest("[data-tab]");
    if (!button) return;
    setTab(button.getAttribute("data-tab"));
  });

  voterForm.addEventListener("submit", function (event) {
    event.preventDefault();
    clearError();
    var identifier = document.getElementById("voter-id").value.trim();
    var password = document.getElementById("voter-password").value;
    if (!identifier || !password) {
      showError("Enter your student ID and password.");
      return;
    }
    var submit = voterForm.querySelector("button[type=submit]");
    submit.disabled = true;
    submit.textContent = "Signing in…";
    try {
      EMVS.api.loginVoter(identifier, password);
      window.location.href = nextUrl("home.html");
    } catch (err) {
      showError(err.message || "Could not sign in.");
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  });

  adminForm.addEventListener("submit", function (event) {
    event.preventDefault();
    clearError();
    var identifier = document.getElementById("admin-id").value.trim();
    var password = document.getElementById("admin-password").value;
    if (!identifier || !password) {
      showError("Enter the officer account and password.");
      return;
    }
    try {
      pending = EMVS.api.beginAdminLogin(identifier, password);
      mfaTarget.textContent = pending.maskedTarget;
      voterForm.hidden = true;
      adminForm.hidden = true;
      tabs.style.display = "none";
      mfaPanel.classList.add("show");
      mfaCode.value = "";
      mfaCode.focus();
    } catch (err) {
      showError(err.message || "Could not sign in.");
    }
  });

  mfaForm.addEventListener("submit", function (event) {
    event.preventDefault();
    clearError();
    if (!pending) {
      showError("Your verification session expired. Please sign in again.");
      return;
    }
    if (String(mfaCode.value).trim().length !== 6) {
      showError("Enter the 6-digit verification code.");
      return;
    }
    try {
      EMVS.api.verifyAdminMfa(pending.challengeId, mfaCode.value);
      var target = nextUrl("admin.html");
      window.location.href = /^admin/i.test(target) ? target : "admin.html";
    } catch (err) {
      showError(err.message || "Incorrect verification code.");
      mfaCode.value = "";
      mfaCode.focus();
    }
  });

  mfaBack.addEventListener("click", function () {
    pending = null;
    mfaPanel.classList.remove("show");
    tabs.style.display = "";
    setTab("admin");
  });

  document.querySelectorAll("[data-demo]").forEach(function (button) {
    button.addEventListener("click", function () {
      var role = button.getAttribute("data-demo");
      clearError();
      if (role === "voter") {
        setTab("voter");
        document.getElementById("voter-id").value = EMVS_CONFIG.demo.voter.identifier;
        document.getElementById("voter-password").value = EMVS_CONFIG.demo.voter.password;
        document.getElementById("voter-password").focus();
      } else {
        setTab("admin");
        document.getElementById("admin-id").value = EMVS_CONFIG.demo.admin.identifier;
        document.getElementById("admin-password").value = EMVS_CONFIG.demo.admin.password;
        document.getElementById("admin-password").focus();
      }
    });
  });
})();
