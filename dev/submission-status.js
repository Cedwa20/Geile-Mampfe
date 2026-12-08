(() => {
  "use strict";
  const endpoint = "https://script.google.com/macros/s/AKfycby6rMNvcIMyu3LJW40huN5567uDa_-DdUQ5lUJkx6j5ttyE5q8KRc8u6AHTDKfjOUg2Mg/exec";
  const key = "geile-mampfe-dev-submission-session-v1";
  const byId = id => document.getElementById(id);
  const bell = byId("submissionsBell");
  const login = byId("submissionLogin");
  const panel = byId("submissionSession");
  const message = byId("submissionMessage");
  const folder = byId("submissionsFolder");
  let session = null;
  let storage = null;
  let pending = false;
  let expiryTimer;

  function storedSession(store) {
    try {
      const value = JSON.parse(store.getItem(key));
      if (value && /^[0-9a-f-]{72}$/i.test(value.token) && Number.isFinite(value.expiresAt) &&
          value.expiresAt > Date.now() && Number.isSafeInteger(value.count) && value.count >= 0) {
        return value;
      }
      store.removeItem(key);
    } catch {}
    return null;
  }

  function storeSession() {
    try {
      if (storage && session) storage.setItem(key, JSON.stringify(session));
    } catch {}
  }

  function render(note = "") {
    if (bell) {
      bell.hidden = !session?.count;
      if (session?.count) {
        byId("submissionsCount").textContent = session.count;
        bell.setAttribute("aria-label", session.count + " ausstehende Rezepteinreichungen");
      }
    }
    if (login) {
      login.hidden = Boolean(session);
      panel.hidden = !session;
      if (session?.folderUrl && /^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]+$/.test(session.folderUrl)) {
        folder.href = session.folderUrl;
      } else {
        folder.removeAttribute("href");
      }
      message.textContent = session
        ? session.count + " ausstehend" + (note ? " · " + note : "")
        : note;
    }
  }

  function setSession(next, store) {
    clearTimeout(expiryTimer);
    session = next;
    storage = store;
    if (next) expiryTimer = setTimeout(() => clearSession("Sitzung abgelaufen. Bitte erneut anmelden."), next.expiresAt - Date.now());
    render();
  }

  function clearSession(note) {
    try {
      if (storage && storedSession(storage)?.token === session?.token) storage.removeItem(key);
    } catch {}
    setSession(null, null);
    render(note);
  }

  async function request(action, payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        body: new URLSearchParams({action, ...payload}),
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result?.success !== true) throw new Error(result?.error);
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }

  function applyStatus(target, result) {
    if (!Number.isSafeInteger(result.pendingCount) || result.pendingCount < 0 ||
        !/^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]+$/.test(result.folderUrl)) throw new Error();
    target.count = result.pendingCount;
    target.folderUrl = result.folderUrl;
  }

  async function refresh() {
    const current = session;
    if (!current || pending) return;
    if (current.expiresAt <= Date.now()) {
      clearSession("Sitzung abgelaufen. Bitte erneut anmelden.");
      return;
    }
    pending = true;
    try {
      const result = await request("submissionSessionStatus", {sessionToken: current.token});
      if (current !== session) return;
      applyStatus(current, result);
      storeSession();
      render();
    } catch (error) {
      if (current !== session) return;
      if (error.message === "access_denied") clearSession("Sitzung abgelaufen. Bitte erneut anmelden.");
      else render("Aktualisierung fehlgeschlagen.");
    } finally {
      pending = false;
    }
  }

  function restore() {
    const local = storedSession(localStorage);
    const temporary = local ? null : storedSession(sessionStorage);
    setSession(local || temporary, local ? localStorage : temporary ? sessionStorage : null);
  }

  if (login) {
    login.addEventListener("submit", async event => {
      event.preventDefault();
      const codeInput = byId("submissionCode");
      const code = codeInput.value;
      if (!code || pending) return;
      const remember = byId("submissionRemember").checked;
      codeInput.value = "";
      pending = true;
      render("Einreichungen werden geprüft …");
      try {
        const result = await request("submissionLogin", {adminCode: code});
        if (!/^[0-9a-f-]{72}$/i.test(result.sessionToken) ||
            !Number.isFinite(result.expiresAt) || result.expiresAt <= Date.now() ||
            result.expiresAt > Date.now() + 8 * 86400000) throw new Error();
        const next = {token: result.sessionToken, expiresAt: result.expiresAt};
        applyStatus(next, result);
        setSession(next, remember ? localStorage : sessionStorage);
        storeSession();
      } catch (error) {
        render(error.message === "access_denied"
          ? "Zugriff verweigert. Prüfe deinen Admin-Code."
          : "Einreichungen konnten gerade nicht geprüft werden.");
      } finally {
        pending = false;
      }
    });
    byId("submissionRefresh").addEventListener("click", refresh);
    byId("submissionLogout").addEventListener("click", async () => {
      const current = session;
      clearSession();
      if (!current) return;
      try {
        await request("submissionLogout", {sessionToken: current.token});
      } catch (error) {
        if (!session && error.message !== "access_denied") {
          render("Auf diesem Gerät abgemeldet. Der Server konnte die Sitzung gerade nicht beenden.");
        }
      }
    });
  }

  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) restore();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      restore();
      refresh();
    }
  });
  restore();
  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 300000);
})();
