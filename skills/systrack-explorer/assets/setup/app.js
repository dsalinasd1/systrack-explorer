"use strict";

(() => {
  const byId = (id) => document.getElementById(id);
  const panels = ["loading-panel", "connection-form", "progress-panel", "success-panel", "error-panel"];
  const fields = [byId("base-url"), byId("tenant-id"), byId("api-key")];
  const hash = new URLSearchParams(window.location.hash.slice(1));
  let setupToken = hash.get("setup") || "";
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  let mode = "live";
  let currentState = "loading";
  let pollTimer;
  let retryAction = "edit";
  let requestInFlight = false;

  function announce(message) {
    byId("announcer").textContent = message;
  }

  function showPanel(id, state) {
    for (const panel of panels) byId(panel).hidden = panel !== id;
    currentState = state;
  }

  function clearKey() {
    byId("api-key").value = "";
    byId("api-key").type = "password";
    byId("reveal-key").textContent = "Show";
    byId("reveal-key").setAttribute("aria-pressed", "false");
    byId("reveal-key").setAttribute("aria-label", "Show API key");
  }

  function setMode(nextMode) {
    mode = nextMode === "synthetic" ? "synthetic" : "live";
    const synthetic = mode === "synthetic";
    byId("credential-fields").hidden = synthetic;
    byId("credential-fields").disabled = synthetic;
    byId("demo-notice").hidden = !synthetic;
    byId("mode-label").textContent = synthetic ? "Synthetic demo" : "Secure connection";
    byId("intro-copy").textContent = synthetic ? "Try the flow with example data. No credentials needed." : "Your tenant. Your data. Ready for Codex.";
    byId("connect-label").textContent = synthetic ? "Run synthetic demo" : "Connect & discover";
    byId("session-note").textContent = synthetic ? "This demo makes no live requests and does not connect a real tenant." : "Your key stays in this running session. Re-enter it after a restart. It is never saved in browser storage.";
  }

  function resetValidation() {
    for (const field of fields) {
      field.removeAttribute("aria-invalid");
      byId(`${field.id}-error`).textContent = "";
      byId(`${field.id}-error`).hidden = true;
    }
  }

  function fieldError(id, message) {
    byId(id).setAttribute("aria-invalid", "true");
    byId(`${id}-error`).textContent = message;
    byId(`${id}-error`).hidden = false;
  }

  function livePayload() {
    resetValidation();
    const baseUrl = byId("base-url").value.trim();
    const tenantId = byId("tenant-id").value.trim();
    let origin;
    try {
      const url = new URL(baseUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) throw new Error("invalid origin");
      origin = url.origin;
    } catch {
      fieldError("base-url", "Enter an HTTPS origin without a path, query, or sign-in details.");
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      fieldError("tenant-id", "Enter the tenant UUID in the format shown above.");
    }
    if (!byId("api-key").value.trim()) fieldError("api-key", "Enter your Read-Only API key.");
    const invalidField = fields.find((field) => field.getAttribute("aria-invalid") === "true");
    if (invalidField) {
      announce("Check the highlighted connection details.");
      invalidField.focus();
      return null;
    }
    return { baseUrl: origin, tenantId, apiKey: byId("api-key").value };
  }

  async function request(path, payload) {
    const response = await fetch(path, {
      method: payload === undefined ? "GET" : "POST",
      headers: { "X-Setup-Token": setupToken, ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error"
    });
    if (response.status === 401 || response.status === 403) {
      const error = new Error("This setup link is missing or expired. Return to Codex for a new connection link.");
      error.kind = "session";
      throw error;
    }
    let status;
    try { status = await response.json(); } catch { throw new Error("The setup service returned an unreadable status."); }
    if (!response.ok && !status?.state) {
      const error = new Error(typeof status?.error?.message === "string" ? status.error.message.slice(0, 400) : "The setup service could not complete the request.");
      error.kind = [400, 413].includes(response.status) ? "validation" : "status";
      throw error;
    }
    if (!status || !["awaiting", "connecting", "connected", "error"].includes(status.state)) throw new Error("The setup service returned an unexpected status.");
    return status;
  }

  function showProgress() {
    const changed = currentState !== "connecting";
    clearTimeout(pollTimer);
    byId("progress-title").textContent = mode === "synthetic" ? "Preparing the synthetic demo" : "Getting to know your tenant";
    byId("progress-copy").textContent = mode === "synthetic" ? "Explorer is building example discovery results. No real tenant is being contacted." : "Keep this page open while Explorer checks your connection and reads available metadata.";
    showPanel("progress-panel", "connecting");
    if (changed) {
      announce(mode === "synthetic" ? "Synthetic demo is running. No live requests are made." : "Connecting to SysTrack and discovering available metadata.");
      byId("progress-title").focus();
    }
  }

  function detail(name, value) {
    const present = typeof value === "string" && value.length > 0;
    byId(`result-${name}-row`).hidden = !present;
    byId(`result-${name}`).textContent = present ? value : "";
  }

  function showSuccess(status) {
    clearTimeout(pollTimer);
    clearKey();
    const synthetic = mode === "synthetic";
    const partial = status.result?.complete === false;
    byId("success-label").textContent = synthetic ? "Synthetic results" : "Live connection";
    byId("success-title").textContent = synthetic ? "Your demo is ready" : partial ? "Connected with discovery gaps" : "SysTrack is connected";
    byId("success-copy").textContent = synthetic ? (partial ? "Example discovery finished with gaps. These results do not verify a live tenant or API key." : "Example discovery is complete. These results do not verify a live tenant or API key.") : partial ? "Tenant identity is verified, but some discovery reads did not finish. Codex can explain the available results and remaining gaps." : "Discovery is complete. Codex can explain the available data and any access gaps.";
    byId("return-copy").textContent = synthetic ? "Ask Codex to explain the synthetic results. You can close this page." : partial ? "Ask Codex to review the discovery gaps before relying on the results. You can close this page." : "Your discovery results are ready in this session. You can close this page.";
    detail("origin", status.baseUrl);
    detail("tenant", status.tenantId);
    detail("profile", status.profile);
    showPanel("success-panel", "connected");
    announce(synthetic ? "Synthetic demo finished. No live connection was established." : partial ? "SysTrack is connected with discovery gaps. Return to Codex to review the results." : "SysTrack is connected. Return to Codex and ask your question.");
    byId("success-title").focus();
  }

  function showError(message, action = "edit") {
    clearTimeout(pollTimer);
    clearKey();
    retryAction = action;
    byId("error-title").textContent = action === "session" ? "Open a new setup link" : action === "status" ? "Let's check the connection" : "Discovery couldn't finish";
    byId("error-copy").textContent = message;
    byId("retry-button").hidden = action === "session";
    byId("retry-button").textContent = action === "status" ? "Check status" : mode === "synthetic" ? "Try the demo again" : "Edit connection details";
    byId("error-note").textContent = action === "status" ? "The discovery request may still be running. Check its status before trying again." : mode === "synthetic" || action === "session" ? "No credentials are stored in this page." : "Re-enter your API key when you try again. It has been cleared from the form.";
    showPanel("error-panel", "error");
    announce(message);
    byId("error-title").focus();
  }

  function applyStatus(status) {
    setMode(status.mode);
    if (status.state === "connecting") {
      showProgress();
      pollTimer = setTimeout(checkStatus, 1200);
    } else if (status.state === "connected") {
      showSuccess(status);
    } else if (status.state === "error") {
      const message = typeof status.error?.message === "string" ? status.error.message.slice(0, 400) : "Check the API URL, tenant ID, key, and allowed network access, then try again.";
      showError(message);
    } else {
      clearTimeout(pollTimer);
      showPanel("connection-form", "awaiting");
      announce(mode === "synthetic" ? "Synthetic demo ready. No credentials are needed." : "Connection form ready.");
    }
  }

  async function checkStatus() {
    clearTimeout(pollTimer);
    try {
      applyStatus(await request("/api/status"));
    } catch (error) {
      showError(error.kind === "session" ? error.message : "We couldn't read the connection status. Check that this setup session is still running, then try again.", error.kind === "session" ? "session" : "status");
    }
  }

  byId("reveal-key").addEventListener("click", () => {
    const visible = byId("api-key").type === "password";
    byId("api-key").type = visible ? "text" : "password";
    byId("reveal-key").textContent = visible ? "Hide" : "Show";
    byId("reveal-key").setAttribute("aria-pressed", String(visible));
    byId("reveal-key").setAttribute("aria-label", visible ? "Hide API key" : "Show API key");
  });

  async function submitConnection(event) {
    event.preventDefault();
    if (requestInFlight || currentState !== "awaiting") return;
    let payload = mode === "synthetic" ? {} : livePayload();
    if (!payload) return;
    clearKey();
    requestInFlight = true;
    byId("connect-button").disabled = true;
    showProgress();
    try {
      const pending = request("/api/connect", payload);
      payload = null;
      applyStatus(await pending);
    } catch (error) {
      const knownError = error.kind === "session" || error.kind === "validation";
      showError(knownError ? error.message : "We couldn't confirm the connection result. Check its status before submitting again.", error.kind === "session" ? "session" : error.kind === "validation" ? "edit" : "status");
    } finally {
      payload = null;
      requestInFlight = false;
      byId("connect-button").disabled = false;
    }
  }

  byId("connection-form").addEventListener("submit", submitConnection);

  byId("retry-button").addEventListener("click", () => {
    if (retryAction === "status") {
      showPanel("loading-panel", "loading");
      announce("Checking the connection status.");
      void checkStatus();
    } else {
      resetValidation();
      showPanel("connection-form", "awaiting");
      announce(mode === "synthetic" ? "The demo is ready to try again." : "Edit your connection details and re-enter your API key.");
      (mode === "synthetic" ? byId("connect-button") : byId("api-key")).focus();
    }
  });

  window.addEventListener("pagehide", () => {
    clearKey();
    clearTimeout(pollTimer);
    setupToken = "";
  });

  if (!setupToken) {
    showError("This setup link is missing its session token. Return to Codex and open a new connection link.", "session");
  } else {
    void checkStatus();
  }
})();
