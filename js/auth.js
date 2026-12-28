(function () {
  "use strict";

  const form = document.getElementById("auth-form");
  const nameInput = document.getElementById("name");
  const nameField = document.getElementById("name-field");
  const email = document.getElementById("email");
  const password = document.getElementById("password");
  const confirmPassword = document.getElementById("confirm-password");
  const confirmField = document.getElementById("confirm-password-field");
  const submit = document.getElementById("auth-submit");
  const submitLabel = document.getElementById("submit-label");
  const title = document.getElementById("auth-title");
  const eyebrow = document.getElementById("auth-eyebrow");
  const intro = document.getElementById("auth-intro");
  const hint = document.getElementById("password-hint");
  const footnote = document.getElementById("auth-footnote");
  const notice = document.getElementById("auth-notice");
  const modes = document.getElementById("auth-mode");
  const accountEmailHint = document.getElementById("account-email-hint");
  const STUDIO_URL = "studio/index.html";
  const LOCAL_ACCOUNT_KEY = "webbro.localAuth.account";
  const LOCAL_ACCOUNTS_KEY = "webbro.localAuth.accounts";
  const LOCAL_SESSION_KEY = "webbro.localAuth.session";
  const LOCAL_ID_KEY = "webbro.localAuth.id";
  let mode = "login";
  let busy = false;
  let useLocalFallback = false;

  document.getElementById("current-year").textContent = String(new Date().getFullYear());

  function showNotice(message, success) {
    notice.textContent = message;
    notice.classList.toggle("is-success", success === true);
    notice.hidden = false;
  }

  function hideNotice() {
    notice.textContent = "";
    notice.hidden = true;
    notice.classList.remove("is-success");
  }

  function setMode(nextMode) {
    mode = nextMode;
    hideNotice();
    const setup = mode === "setup";
    const reset = mode === "reset";
    title.textContent = setup ? "Create your account." : reset ? "Reset your password." : "Let’s make something.";
    eyebrow.textContent = setup || reset ? "YOUR PRIVATE STUDIO" : "WELCOME TO YOUR STUDIO";
    intro.textContent = setup
      ? "Create a local account. The same email can be used for multiple accounts."
      : reset
        ? "Confirm your email and account name, then choose a new password."
        : "Sign in to pick up where your next idea begins.";
    submitLabel.textContent = setup ? "Create account" : reset ? "Reset password" : "Sign in";
    nameField.hidden = !(setup || reset);
    nameInput.required = setup || reset;
    password.autocomplete = setup || reset ? "new-password" : "current-password";
    password.placeholder = setup || reset ? "Create a strong password" : "Enter your password";
    confirmField.hidden = !(setup || reset);
    confirmPassword.required = setup || reset;
    hint.hidden = !(setup || reset);
    accountEmailHint.hidden = !setup;
    footnote.innerHTML = setup || reset
      ? 'Remembered your password? <button type="button" data-switch-mode="login">Sign in</button>'
      : '<button type="button" data-switch-mode="reset">Forgot password?</button><span aria-hidden="true">·</span> New to Web Bro? <button type="button" data-switch-mode="setup">Create another account with this email</button>';
    modes.hidden = reset;
    document.querySelectorAll(".auth-mode-button").forEach(function (button) {
      const active = button.dataset.mode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    confirmPassword.value = "";
    if (!(setup || reset)) nameInput.value = "";
  }

  function setBusy(value) {
    busy = value;
    submit.disabled = value;
    const labels = {
      setup: ["Creating account…", "Create account"],
      reset: ["Resetting password…", "Reset password"],
      login: ["Signing in…", "Sign in"]
    };
    submitLabel.textContent = value ? labels[mode][0] : labels[mode][1];
    if (value) {
      const spinner = document.createElement("span");
      spinner.className = "auth-spinner";
      spinner.setAttribute("aria-label", "Working");
      submit.append(spinner);
    } else {
      const spinner = submit.querySelector(".auth-spinner");
      if (spinner) spinner.remove();
    }
  }

  async function hashSecret(address, secret) {
    const input = address + ":" + secret;
    if (window.crypto && window.crypto.subtle) {
      const data = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    }
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
      hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
    }
    return String(hash);
  }

  function readLocalJson(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeLocalJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function readLocalAccounts() {
    const list = readLocalJson(LOCAL_ACCOUNTS_KEY);
    if (Array.isArray(list)) return list;
    const legacy = readLocalJson(LOCAL_ACCOUNT_KEY);
    return legacy && legacy.email && legacy.passwordHash ? [legacy] : [];
  }

  function accountIdFor(account) {
    if (account && typeof account.id === "string" && account.id) return account.id;
    const id = window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2);
    account.id = id;
    writeLocalJson(LOCAL_ACCOUNTS_KEY, readLocalAccounts().map(function (entry) {
      return entry.email === account.email && entry.passwordHash === account.passwordHash ? account : entry;
    }));
    return id;
  }

  async function getStatus() {
    try {
      const response = await fetch("/api/auth/status", { cache: "no-store" });
      if (response.ok) return response.json();
    } catch (_) {
      // Static / Live Server / file:// mode falls through to local browser auth.
    }
    useLocalFallback = true;
    const accounts = readLocalAccounts();
    const session = readLocalJson(LOCAL_SESSION_KEY);
    return {
      authenticated: Boolean(session && session.authenticated && session.email),
      setupRequired: accounts.length === 0,
      id: session && session.id ? session.id : null,
      email: session && session.email ? session.email : null
    };
  }

  function navigateToStudio(replace) {
    try { sessionStorage.setItem("webbro.justLoggedIn", "1"); } catch (_) {}
    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (replace || reducedMotion) {
      if (replace) {
        window.location.replace(STUDIO_URL);
      } else {
        window.location.assign(STUDIO_URL);
      }
      return;
    }
    document.body.classList.add("is-leaving");
    window.setTimeout(function () {
      window.location.assign(STUDIO_URL);
    }, 320);
  }

  async function initialize() {
    try {
      const status = await getStatus();
      if (status.authenticated) {
        navigateToStudio(true);
        return;
      }
      if (!status.setupRequired) {
        setMode("login");
        modes.hidden = false;
        footnote.hidden = false;
        intro.textContent = "Sign in to your Web Bro studio on this device.";
      } else {
        setMode("setup");
        modes.hidden = false;
        intro.textContent = "Create an account for this local Web Bro studio.";
        footnote.hidden = false;
      }
      email.focus();
    } catch (error) {
      showNotice(error.message, false);
      submit.disabled = true;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    hideNotice();
    const address = email.value.trim().toLowerCase();
    const accountName = nameInput.value.trim();
    const secret = password.value;
    if (!address || !email.validity.valid) {
      showNotice("Enter a valid email address.", false);
      email.focus();
      return;
    }
    if ((mode === "setup" || mode === "reset") && (!accountName || accountName.length > 100 || /[\u0000-\u001f\u007f]/.test(accountName))) {
      showNotice("Enter a name between 1 and 100 characters.", false);
      nameInput.focus();
      return;
    }
    if (secret.length < 12 || secret.length > 256) {
      showNotice("Your password must be between 12 and 256 characters.", false);
      password.focus();
      return;
    }
    if ((mode === "setup" || mode === "reset") && secret !== confirmPassword.value) {
      showNotice("Those passwords don’t match. Please try again.", false);
      confirmPassword.focus();
      return;
    }

    setBusy(true);
    try {
      if (useLocalFallback) {
        const secretHash = await hashSecret(address, secret);
        const accounts = readLocalAccounts();
        let account;
        if (mode === "setup") {
          account = {
            id: window.crypto && typeof window.crypto.randomUUID === "function"
              ? window.crypto.randomUUID()
              : Date.now().toString(36) + Math.random().toString(36).slice(2),
            name: accountName,
            email: address,
            passwordHash: secretHash
          };
          accounts.push(account);
          writeLocalJson(LOCAL_ACCOUNTS_KEY, accounts);
        } else if (mode === "reset") {
          const candidates = accounts.filter(function (entry) {
            return entry.email === address && entry.name === accountName;
          });
          if (candidates.length !== 1) {
            throw new Error("The email and account name did not match a unique account.");
          }
          account = candidates[0];
          account.passwordHash = secretHash;
          writeLocalJson(LOCAL_ACCOUNTS_KEY, accounts);
          localStorage.removeItem(LOCAL_SESSION_KEY);
          showNotice("Password reset. You can sign in with your new password.", true);
          password.value = "";
          confirmPassword.value = "";
          setMode("login");
          setBusy(false);
          return;
        } else {
          account = accounts.find(function (entry) {
            return entry.email === address && entry.passwordHash === secretHash;
          });
          if (!account) {
            throw new Error("That email or password didn’t match an account on this device.");
          }
        }
        writeLocalJson(LOCAL_SESSION_KEY, {
          id: accountIdFor(account),
          name: account && account.name ? account.name : "",
          email: address,
          authenticated: true
        });
        password.value = "";
        confirmPassword.value = "";
        navigateToStudio(false);
        return;
      }
      const endpoint = mode === "setup"
        ? "/api/auth/setup"
        : mode === "reset"
          ? "/api/auth/reset-password"
          : "/api/auth/login";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: address,
          password: secret,
          ...((mode === "setup" || mode === "reset") ? {
            name: accountName,
            confirmPassword: confirmPassword.value
          } : {})
        })
      });
      let data;
      try { data = await response.json(); } catch (_) { data = {}; }
      if (!response.ok) throw new Error(data.error || "Could not sign in. Please try again.");
      if (mode === "reset") {
        password.value = "";
        confirmPassword.value = "";
        showNotice("Password reset. You can sign in with your new password.", true);
        setMode("login");
        setBusy(false);
        return;
      }
      writeLocalJson(LOCAL_SESSION_KEY, {
        id: data.id || "",
        name: data.name || accountName,
        email: address,
        authenticated: true
      });
      try { localStorage.setItem(LOCAL_ID_KEY, data.id || ""); } catch (_) {}
      password.value = "";
      confirmPassword.value = "";
      navigateToStudio(false);
    } catch (error) {
      showNotice(error.message || "Could not contact the Web Bro server. Try again.", false);
      setBusy(false);
    }
  }

  form.addEventListener("submit", handleSubmit);
  footnote.addEventListener("click", function (event) {
    const button = event.target.closest("[data-switch-mode]");
    if (button) setMode(button.dataset.switchMode);
  });
  modes.addEventListener("click", function (event) {
    const button = event.target.closest("[data-mode]");
    if (!button || button.disabled) return;
    setMode(button.dataset.mode);
  });
  document.getElementById("password-toggle").addEventListener("click", function () {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    confirmPassword.type = show ? "text" : "password";
    this.textContent = show ? "Hide" : "Show";
    this.setAttribute("aria-label", show ? "Hide password" : "Show password");
    this.setAttribute("aria-pressed", String(show));
  });
  initialize();
})();
