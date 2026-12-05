(function () {
  "use strict";

  var host = document.getElementById("register-error");
  var form = document.getElementById("register-form");

  if (EMVS.user()) {
    window.location.replace(EMVS.user().role === "admin" ? "admin.html" : "home.html");
    return;
  }

  function showError(message) {
    host.innerHTML = '<div class="flash error">' + EMVS.ui.esc(message) + '</div>';
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    host.innerHTML = "";
    var name = document.getElementById("reg-name").value.trim();
    var studentId = document.getElementById("reg-student").value.trim();
    var email = document.getElementById("reg-email").value.trim();
    var password = document.getElementById("reg-password").value;
    var confirm = document.getElementById("reg-confirm").value;
    if (!name || !studentId || !email || !password) {
      showError("Please complete all fields.");
      return;
    }
    if (password !== confirm) {
      showError("The two passwords do not match.");
      return;
    }
    try {
      EMVS.api.registerVoter({
        name: document.getElementById("reg-name").value,
        studentId: document.getElementById("reg-student").value,
        email: document.getElementById("reg-email").value,
        password: password
      });
      EMVS.redirect("login.html", "Account created. Please sign in.", "success");
    } catch (err) {
      showError(err.message || "Could not create the account.");
    }
  });
})();
