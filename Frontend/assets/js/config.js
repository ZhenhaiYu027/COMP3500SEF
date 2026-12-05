/* EMVS MPA configuration.
 * mode = "mock": all data comes from assets/js/data.js and localStorage.
 * When the Flask API from member 6 is ready, add an "api" adapter in core.js
 * and switch this flag (the page code already talks to EMVS.api.*).
 */
window.EMVS_CONFIG = {
  mode: "mock",
  apiBase: "/api",
  storageKey: "emvs.mpa.v1",
  mfaCode: "246810",
  demo: {
    voter: { identifier: "2023110456", password: "Vote@2026" },
    admin: { identifier: "admin", password: "Admin@2026" }
  }
};
