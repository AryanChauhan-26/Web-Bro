"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const os = require("node:os");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const ActivityLog = require("./activity-log");
const Credits = require("./credits");
const LocalAI = require("./local-ai");
const NvidiaAI = require("./nvidia-ai");

const ROOT = __dirname;

function loadLocalEnv() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  lines.forEach(function (line) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) return;
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith("\"") && value.endsWith("\"")) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    process.env[match[1]] = value;
  });
}

loadLocalEnv();

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const MAX_BODY_BYTES = 1_500_000;
const MAX_AUTH_BODY_BYTES = 16_384;
const MAX_TEXT_CHARACTERS = 250_000;
const SESSION_COOKIE = "webbro_session";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_BYTES = 64;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 256;
const AUTH_FILE = process.env.WEBBRO_AUTH_FILE || path.join(os.homedir(), ".webbro", "auth.json");
const SESSION_FILE = process.env.WEBBRO_SESSION_FILE || AUTH_FILE + ".sessions.json";
const ACTIVITY_DIR = process.env.WEBBRO_ACTIVITY_DIR || path.join(__dirname, "data");
const scrypt = promisify(crypto.scrypt);
const sessions = new Map();
const loginAttempts = new Map();
const AI_PROVIDER = process.env.AI_PROVIDER || (process.env.NVIDIA_API_KEY ? "nvidia" : "ollama");
if (!["nvidia", "ollama"].includes(AI_PROVIDER)) {
  throw new Error("AI_PROVIDER must be either \"nvidia\" or \"ollama\".");
}
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || "";
const DEFAULT_MODEL = AI_PROVIDER === "nvidia"
  ? (process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b")
  : "qwen2.5-coder:7b";
const MODELS = {
  thinker: process.env[AI_PROVIDER === "nvidia" ? "NVIDIA_THINKER_MODEL" : "OLLAMA_THINKER_MODEL"] || (AI_PROVIDER === "nvidia" ? process.env.NVIDIA_MODEL : null) || DEFAULT_MODEL,
  designer: process.env[AI_PROVIDER === "nvidia" ? "NVIDIA_DESIGNER_MODEL" : "OLLAMA_DESIGNER_MODEL"] || (AI_PROVIDER === "nvidia" ? process.env.NVIDIA_MODEL : null) || DEFAULT_MODEL,
  coder: process.env[AI_PROVIDER === "nvidia" ? "NVIDIA_CODER_MODEL" : "OLLAMA_CODER_MODEL"] || (AI_PROVIDER === "nvidia" ? process.env.NVIDIA_MODEL : null) || DEFAULT_MODEL
};
const AI = AI_PROVIDER === "nvidia" ? NvidiaAI : LocalAI;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8"
};
const ALLOWED_HOSTS = new Set([HOST + ":" + PORT, "localhost:" + PORT]);
const ALLOWED_ORIGINS = new Set(["http://" + HOST + ":" + PORT, "http://localhost:" + PORT]);
let accounts = [];
let setupInProgress = false;

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

function checkLocalRequest(request, response) {
  if (!ALLOWED_HOSTS.has(request.headers.host)) {
    sendJson(response, 403, { error: "This local AI service only accepts requests for its loopback address." });
    return false;
  }
  const origin = request.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(response, 403, { error: "Cross-origin requests to the local AI service are not allowed." });
    return false;
  }
  if (request.headers["sec-fetch-site"] === "cross-site") {
    sendJson(response, 403, { error: "Cross-origin requests to the local AI service are not allowed." });
    return false;
  }
  return true;
}

function readJson(request) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    let tooLarge = false;
    const limit = request.url.startsWith("/api/auth/") ? MAX_AUTH_BODY_BYTES : MAX_BODY_BYTES;
    const chunks = [];
    request.on("data", function (chunk) {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    request.on("end", function () {
      if (tooLarge) {
        reject(Object.assign(new Error("The request is too large. Shorten the request and try again."), { status: 413 }));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (_) {
        reject(Object.assign(new Error("The local AI service received invalid JSON."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function isValidAccountRecord(record) {
  return Boolean(
    record &&
    typeof record.email === "string" &&
    (record.id === undefined || (typeof record.id === "string" && /^[a-f0-9-]{36}$/.test(record.id))) &&
    (record.name === undefined || (typeof record.name === "string" && record.name.length <= 100)) &&
    typeof record.salt === "string" &&
    /^[a-f0-9]{64}$/.test(record.salt) &&
    typeof record.passwordHash === "string" &&
    /^[a-f0-9]{128}$/.test(record.passwordHash) &&
    (record.freeCredits === undefined || (Number.isInteger(record.freeCredits) && record.freeCredits >= 0)) &&
    (record.lastFreeCreditDate === undefined ||
      record.lastFreeCreditDate === null ||
      /^\d{4}-\d{2}-\d{2}$/.test(record.lastFreeCreditDate))
  );
}

function readAccount() {
  try {
    const stored = JSON.parse(fs.readFileSync(AUTH_FILE, "utf8"));
    let loaded = [];
    if (stored && Array.isArray(stored.accounts)) {
      if (!stored.accounts.every(isValidAccountRecord)) {
        throw new Error("The saved local account list has an invalid format.");
      }
      loaded = stored.accounts.map(function (entry) {
        return {
          id: entry.id || crypto.randomUUID(),
          name: entry.name || "",
          email: entry.email,
          salt: entry.salt,
          passwordHash: entry.passwordHash,
          freeCredits: Number.isInteger(entry.freeCredits) && entry.freeCredits >= 0 ? entry.freeCredits : 0,
          lastFreeCreditDate: typeof entry.lastFreeCreditDate === "string" ? entry.lastFreeCreditDate : null
        };
      });
    } else if (isValidAccountRecord(stored)) {
      loaded = [{
        id: stored.id || crypto.randomUUID(),
        name: stored.name || "",
        email: stored.email,
        salt: stored.salt,
        passwordHash: stored.passwordHash
      }];
    } else {
      throw new Error("The saved local account has an invalid format.");
    }
    accounts = loaded;
    fs.chmodSync(AUTH_FILE, 0o600);
    persistAccounts();
  } catch (error) {
    if (error.code === "ENOENT") {
      accounts = [];
      return;
    }
    throw new Error("Could not read the Web Bro local account: " + error.message);
  }
}

async function writeAccount(name, email, password) {
  const directory = path.dirname(AUTH_FILE);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const salt = crypto.randomBytes(32);
  const passwordHash = await scrypt(password, salt, PASSWORD_HASH_BYTES, { N: 16384, r: 8, p: 1 });
  const savedAccount = {
    id: crypto.randomUUID(),
    name: name,
    email: email,
    salt: salt.toString("hex"),
    passwordHash: passwordHash.toString("hex"),
    createdAt: new Date().toISOString(),
    freeCredits: 0,
    lastFreeCreditDate: null
  };
  const nextAccounts = accounts.concat(savedAccount);
  const temporaryPath = AUTH_FILE + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify({ accounts: nextAccounts }), { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(temporaryPath, AUTH_FILE);
    fs.chmodSync(AUTH_FILE, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (_) {}
    throw new Error("Could not save the local Web Bro account: " + error.message);
  }
  accounts = nextAccounts;
  return savedAccount;
}

async function updateAccountPassword(account, password) {
  const salt = crypto.randomBytes(32);
  const passwordHash = await scrypt(password, salt, PASSWORD_HASH_BYTES, { N: 16384, r: 8, p: 1 });
  const index = accounts.findIndex(function (entry) { return entry.id === account.id; });
  if (index < 0) throw new Error("The account could not be found.");
  const updated = Object.assign({}, accounts[index], {
    salt: salt.toString("hex"),
    passwordHash: passwordHash.toString("hex")
  });
  const nextAccounts = accounts.slice();
  nextAccounts[index] = updated;
  const directory = path.dirname(AUTH_FILE);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const temporaryPath = AUTH_FILE + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify({ accounts: nextAccounts }), { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(temporaryPath, AUTH_FILE);
    fs.chmodSync(AUTH_FILE, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (_) {}
    throw error;
  }
  accounts = nextAccounts;
}

function getCookies(request) {
  const cookies = {};
  String(request.headers.cookie || "").split(";").forEach(function (part) {
    const separator = part.indexOf("=");
    if (separator <= 0) return;
    cookies[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  });
  return cookies;
}

function sessionFor(request) {
  const token = getCookies(request)[SESSION_COOKIE];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const session = sessions.get(tokenHash);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(tokenHash);
    persistSessions();
    return null;
  }
  const account = accounts.find(function (entry) { return entry.id === session.accountId; });
  if (!account) {
    sessions.delete(tokenHash);
    persistSessions();
    return null;
  }
  return {
    tokenHash: tokenHash,
    accountId: account.id,
    name: account.name || "",
    email: account.email,
    expiresAt: session.expiresAt
  };
}

function isValidStoredSession(record) {
  return Boolean(
    record &&
    typeof record.tokenHash === "string" &&
    /^[a-f0-9]{64}$/.test(record.tokenHash) &&
    typeof record.accountId === "string" &&
    /^[a-f0-9-]{36}$/.test(record.accountId) &&
    Number.isFinite(record.expiresAt) &&
    record.expiresAt > 0
  );
}

function persistSessions() {
  const directory = path.dirname(SESSION_FILE);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const values = Array.from(sessions.values()).filter(function (session) {
    return session.expiresAt > Date.now();
  });
  const temporaryPath = SESSION_FILE + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify({ sessions: values }), { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(temporaryPath, SESSION_FILE);
    fs.chmodSync(SESSION_FILE, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (_) {}
    throw error;
  }
}

function readSessions() {
  try {
    const stored = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
    if (!stored || !Array.isArray(stored.sessions) || !stored.sessions.every(isValidStoredSession)) {
      throw new Error("The saved Web Bro session list has an invalid format.");
    }
    const validAccounts = new Set(accounts.map(function (account) { return account.id; }));
    stored.sessions.forEach(function (session) {
      if (session.expiresAt > Date.now() && validAccounts.has(session.accountId)) {
        sessions.set(session.tokenHash, {
          tokenHash: session.tokenHash,
          accountId: session.accountId,
          expiresAt: session.expiresAt
        });
      }
    });
    persistSessions();
  } catch (error) {
    if (error.code === "ENOENT") {
      persistSessions();
      return;
    }
    throw new Error("Could not read the saved Web Bro sessions: " + error.message);
  }
}

function setSessionCookie(response, token) {
  response.setHeader(
    "Set-Cookie",
    SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + Math.floor(SESSION_MAX_AGE_MS / 1000)
  );
}

function clearSessionCookie(response) {
  response.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
}

function authOriginAllowed(request, response) {
  const expectedOrigin = "http://" + request.headers.host;
  if (
    request.headers.origin !== expectedOrigin ||
    request.headers["sec-fetch-site"] === "cross-site" ||
    !String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")
  ) {
    sendJson(response, 403, { error: "This account request must come from the Web Bro sign-in page." });
    return false;
  }
  return true;
}

function attemptState(request) {
  const key = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  let state = loginAttempts.get(key);
  if (!state || now - state.startedAt > 15 * 60 * 1000 || (state.lockedUntil && state.lockedUntil <= now)) {
    state = { startedAt: now, failures: 0, lockedUntil: 0 };
    loginAttempts.set(key, state);
  }
  return { key: key, state: state };
}

function tooManyAttempts(request, response) {
  const attempt = attemptState(request);
  if (attempt.state.lockedUntil > Date.now()) {
    const seconds = Math.ceil((attempt.state.lockedUntil - Date.now()) / 1000);
    sendJson(response, 429, { error: "Too many sign-in attempts. Try again in " + seconds + " seconds." });
    return true;
  }
  return false;
}

function recordFailedAttempt(request) {
  const attempt = attemptState(request);
  attempt.state.failures += 1;
  if (attempt.state.failures >= 8) attempt.state.lockedUntil = Date.now() + 15 * 60 * 1000;
}

function clearFailedAttempts(request) {
  loginAttempts.delete(request.socket.remoteAddress || "unknown");
}

function validateCredentials(body, needsConfirmation) {
  if (!body || typeof body !== "object" || typeof body.email !== "string" || typeof body.password !== "string") {
    throw Object.assign(new Error("Enter your email address and password."), { status: 400 });
  }
  const email = body.email.trim().toLowerCase();
  const name = needsConfirmation && typeof body.name === "string" ? body.name.trim() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error("Enter a valid email address."), { status: 400 });
  }
  if (needsConfirmation && (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name))) {
    throw Object.assign(new Error("Enter a name between 1 and 100 characters."), { status: 400 });
  }
  if (body.password.length < PASSWORD_MIN_LENGTH || body.password.length > PASSWORD_MAX_LENGTH) {
    throw Object.assign(new Error("Passwords must be between 12 and 256 characters."), { status: 400 });
  }
  if (needsConfirmation && body.confirmPassword !== body.password) {
    throw Object.assign(new Error("Those passwords do not match."), { status: 400 });
  }
  return { name: name, email: email, password: body.password };
}

function establishSession(response, account) {
  try {
    ActivityLog.record(ACTIVITY_DIR, {
      event: "login",
      timestamp: new Date().toISOString(),
      name: account.name || "",
      email: account.email
    });
  } catch (error) {
    console.error("Could not save Web Bro sign-in activity:", error.message);
    sendJson(response, 500, { error: "Could not save the sign-in record to data/activity.xlsx." });
    return false;
  }
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  sessions.set(tokenHash, {
    tokenHash: tokenHash,
    accountId: account.id,
    expiresAt: Date.now() + SESSION_MAX_AGE_MS
  });
  try {
    persistSessions();
  } catch (error) {
    sessions.delete(tokenHash);
    console.error("Could not save the Web Bro session:", error.message);
    sendJson(response, 500, { error: "Could not save the automatic sign-in session." });
    return false;
  }
  setSessionCookie(response, token);
  sendJson(response, 200, { authenticated: true, id: account.id, name: account.name || "", email: account.email });
  return true;
}

async function handleAuthSetup(request, response) {
  if (!authOriginAllowed(request, response)) return;
  let credentials;
  try {
    credentials = validateCredentials(await readJson(request), true);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message || "The account details are invalid." });
    return;
  }
  if (setupInProgress) {
    sendJson(response, 409, { error: "Account creation is already in progress. Try again in a moment." });
    return;
  }
  setupInProgress = true;
  try {
    const account = await writeAccount(credentials.name, credentials.email, credentials.password);
    establishSession(response, account);
  } catch (error) {
    console.error("Could not create the local account:", error.message);
    sendJson(response, 500, { error: "Could not create the local account. Check that Web Bro can write to your user account folder." });
  } finally {
    setupInProgress = false;
  }
}

async function handleAuthLogin(request, response) {
  if (!authOriginAllowed(request, response)) return;
  if (tooManyAttempts(request, response)) return;
  let credentials;
  try {
    const body = await readJson(request);
    if (!body || typeof body.email !== "string" || typeof body.password !== "string") {
      throw Object.assign(new Error("Enter your email address and password."), { status: 400 });
    }
    credentials = {
      email: body.email.trim().toLowerCase(),
      password: body.password
    };
    if (credentials.email.length > 254 || credentials.password.length > PASSWORD_MAX_LENGTH) {
      throw Object.assign(new Error("The email address or password is too long."), { status: 400 });
    }
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message || "The sign-in details are invalid." });
    return;
  }
  const candidates = accounts.filter(function (entry) { return entry.email === credentials.email; });
  let matchedAccount = null;
  let passwordMatches = false;
  for (const candidate of candidates) {
    const actual = await scrypt(
      credentials.password,
      Buffer.from(candidate.salt, "hex"),
      PASSWORD_HASH_BYTES,
      { N: 16384, r: 8, p: 1 }
    );
    const candidateMatches = crypto.timingSafeEqual(
      Buffer.from(candidate.passwordHash, "hex"),
      actual
    );
    if (candidateMatches && !matchedAccount) matchedAccount = candidate;
    passwordMatches = passwordMatches || candidateMatches;
  }
  if (!passwordMatches) {
    await scrypt(credentials.password, Buffer.alloc(32, 0x5a), PASSWORD_HASH_BYTES, { N: 16384, r: 8, p: 1 });
    recordFailedAttempt(request);
    sendJson(response, 401, { error: "That email and password combination was not recognized." });
    return;
  }
  clearFailedAttempts(request);
  establishSession(response, matchedAccount);
}

async function handlePasswordReset(request, response) {
  if (!authOriginAllowed(request, response)) return;
  if (tooManyAttempts(request, response)) return;
  let credentials;
  try {
    credentials = validateCredentials(await readJson(request), true);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message || "The password reset details are invalid." });
    return;
  }
  const candidates = accounts.filter(function (entry) {
    return entry.email === credentials.email && entry.name === credentials.name;
  });
  if (candidates.length !== 1) {
    recordFailedAttempt(request);
    sendJson(response, 401, { error: "The email and account name did not match a unique account." });
    return;
  }
  try {
    await updateAccountPassword(candidates[0], credentials.password);
    let changed = false;
    sessions.forEach(function (session, tokenHash) {
      if (session.accountId === candidates[0].id) {
        sessions.delete(tokenHash);
        changed = true;
      }
    });
    if (changed) persistSessions();
  } catch (error) {
    console.error("Could not reset the local account password:", error.message);
    sendJson(response, 500, { error: "Could not save the new password." });
    return;
  }
  clearFailedAttempts(request);
  sendJson(response, 200, { reset: true });
}

function handleAuthStatus(request, response) {
  const session = sessionFor(request);
  sendJson(response, 200, {
    authenticated: Boolean(session),
    name: session ? session.name : "",
    email: session ? session.email : "",
    id: session ? session.accountId : "",
    setupRequired: accounts.length === 0
  });
}

function handleAuthLogout(request, response) {
  if (!authOriginAllowed(request, response)) return;
  const session = sessionFor(request);
  if (session) {
    try {
      ActivityLog.record(ACTIVITY_DIR, {
        event: "logout",
        timestamp: new Date().toISOString(),
        name: session.name,
        email: session.email
      });
    } catch (error) {
      console.error("Could not save Web Bro sign-out activity:", error.message);
      sendJson(response, 500, { error: "Could not save the sign-out record to data/activity.xlsx." });
      return;
    }
  }
  if (session) {
    sessions.delete(session.tokenHash);
    try {
      persistSessions();
    } catch (error) {
      console.error("Could not remove the saved Web Bro session:", error.message);
      sendJson(response, 500, { error: "Could not clear the automatic sign-in session." });
      return;
    }
  }
  clearSessionCookie(response);
  sendJson(response, 200, { authenticated: false });
}

function persistAccounts() {
  const directory = path.dirname(AUTH_FILE);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const temporaryPath = AUTH_FILE + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify({ accounts }), { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(temporaryPath, AUTH_FILE);
    fs.chmodSync(AUTH_FILE, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (_) {}
    throw error;
  }
}

function handleCreditStatus(request, response) {
  const session = sessionFor(request);
  if (!session) {
    sendJson(response, 401, { error: "Your Web Bro session has expired. Sign in again to continue." });
    return;
  }
  const account = accounts.find(function (entry) { return entry.id === session.accountId; });
  if (!account) {
    sendJson(response, 404, { error: "The Web Bro account could not be found." });
    return;
  }
  sendJson(response, 200, {
    balance: Number.isInteger(account.freeCredits) && account.freeCredits >= 0 ? account.freeCredits : 0,
    dailyFreeCredits: Credits.DAILY_FREE_CREDITS,
    claimedToday: account.lastFreeCreditDate === Credits.utcDateKey(new Date())
  });
}

function handleDailyCreditClaim(request, response) {
  const session = sessionFor(request);
  if (!session) {
    sendJson(response, 401, { error: "Your Web Bro session has expired. Sign in again to continue." });
    return;
  }
  const account = accounts.find(function (entry) { return entry.id === session.accountId; });
  if (!account) {
    sendJson(response, 404, { error: "The Web Bro account could not be found." });
    return;
  }
  const result = Credits.claimDailyFreeCredits(account, new Date());
  account.freeCredits = result.balance;
  if (result.claimed) account.lastFreeCreditDate = result.nextClaimDate;
  try {
    persistAccounts();
  } catch (error) {
    sendJson(response, 500, { error: "Could not save the free credit balance." });
    return;
  }
  sendJson(response, 200, {
    balance: result.balance,
    claimed: result.claimed,
    dailyFreeCredits: Credits.DAILY_FREE_CREDITS
  });
}

function validateChat(body) {
  if (!body || typeof body !== "object" || !["thinker", "designer", "coder"].includes(body.role)) {
    throw Object.assign(new Error("The request must specify a valid Web Bro agent role."), { status: 400 });
  }
  if (typeof body.system !== "string" || body.system.length > MAX_TEXT_CHARACTERS) {
    throw Object.assign(new Error("The system prompt is missing or too long."), { status: 400 });
  }
  if (body.model !== undefined && !AI.isValidModelName(body.model)) {
    throw Object.assign(new Error("The requested " + (AI_PROVIDER === "nvidia" ? "NVIDIA" : "Ollama") + " model name is invalid."), { status: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 40) {
    throw Object.assign(new Error("The request must include between 1 and 40 conversation messages."), { status: 400 });
  }
  let totalCharacters = body.system.length;
  const messages = body.messages.map(function (message) {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
      throw Object.assign(new Error("A conversation message has an invalid role or content."), { status: 400 });
    }
    totalCharacters += message.content.length;
    if (totalCharacters > MAX_TEXT_CHARACTERS) {
      throw Object.assign(new Error("The conversation is too long to send. Shorten the request and try again."), { status: 413 });
    }
    return {
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }]
    };
  });
  return {
    role: body.role,
    model: body.model || MODELS[body.role],
    system: body.system,
    messages: messages,
    test: body.test === true
  };
}

function handleAIConfig(request, response) {
  if (!sessionFor(request)) {
    sendJson(response, 401, { error: "Your Web Bro session has expired. Sign in again to continue." });
    return;
  }
  sendJson(response, 200, {
    provider: AI_PROVIDER,
    providerName: AI_PROVIDER === "nvidia" ? "NVIDIA AI" : "Ollama (local model)",
    defaults: MODELS
  });
}

async function handleChat(request, response) {
  let input;
  try {
    input = validateChat(await readJson(request));
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message || "The local AI request was invalid." });
    return;
  }

  try {
    const content = AI_PROVIDER === "nvidia"
      ? await NvidiaAI.generate(input, undefined, NVIDIA_API_KEY)
      : await LocalAI.generate(input);
    sendJson(response, 200, { content: content, model: input.model });
  } catch (error) {
    sendJson(response, error.status || 502, { error: error.message || "The local AI request failed." });
  }
}

function serveFile(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch (_) {
    sendJson(response, 400, { error: "The requested file path is invalid." });
    return;
  }
  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT, relativePath);
  if (!filePath.startsWith(ROOT + path.sep) || relativePath.split("/").some(function (part) { return part.startsWith("."); })) {
    sendJson(response, 404, { error: "File not found." });
    return;
  }
  fs.stat(filePath, function (statError, stats) {
    if (statError || !stats.isFile()) {
      sendJson(response, 404, { error: "File not found." });
      return;
    }
    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stats.size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; frame-src 'self' blob:; connect-src 'self'"
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    fs.createReadStream(filePath).pipe(response);
  });
}

const server = http.createServer(function (request, response) {
  if (!checkLocalRequest(request, response)) return;
  let pathname;
  try {
    pathname = new URL(request.url, "http://" + HOST + ":" + PORT).pathname;
  } catch (_) {
    sendJson(response, 400, { error: "The request URL is invalid." });
    return;
  }

  if (pathname === "/api/auth/status") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Use GET to check local account status." });
      return;
    }
    handleAuthStatus(request, response);
    return;
  }
  if (pathname === "/api/auth/setup" || pathname === "/api/auth/login" || pathname === "/api/auth/logout" || pathname === "/api/auth/reset-password") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST for this account action." });
      return;
    }
    if (pathname === "/api/auth/setup") {
      handleAuthSetup(request, response);
    } else if (pathname === "/api/auth/login") {
      handleAuthLogin(request, response);
    } else if (pathname === "/api/auth/reset-password") {
      handlePasswordReset(request, response);
    } else {
      handleAuthLogout(request, response);
    }
    return;
  }
  if (pathname.startsWith("/api/auth/")) {
    sendJson(response, 404, { error: "Account endpoint not found." });
    return;
  }
  if (pathname === "/api/credits/status") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Use GET to check free credits." });
      return;
    }
    handleCreditStatus(request, response);
    return;
  }
  if (pathname === "/api/credits/claim-daily") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST to claim the daily free credits." });
      return;
    }
    handleDailyCreditClaim(request, response);
    return;
  }
  if (pathname === "/") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Use GET to open the Web Bro landing page." });
      return;
    }
    serveFile(request, response, "/index.html");
    return;
  }
  if (pathname === "/login" || pathname === "/login.html") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Use GET to open the sign-in page." });
      return;
    }
    if (sessionFor(request)) {
      response.writeHead(302, { Location: "/studio/", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    serveFile(request, response, "/login.html");
    return;
  }
  if (pathname === "/studio" || pathname === "/studio.html") {
    if (!sessionFor(request)) {
      response.writeHead(302, { Location: "/login", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    response.writeHead(302, { Location: "/studio/", "Cache-Control": "no-store" });
    response.end();
    return;
  }
  if (pathname === "/studio/" || pathname === "/studio/index.html") {
    if (!sessionFor(request)) {
      response.writeHead(302, { Location: "/login", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Use GET to open the Web Bro studio." });
      return;
    }
    serveFile(request, response, "/studio/index.html");
    return;
  }
  if (pathname === "/startup-kit" || pathname === "/startup-kit/") {
    if (!sessionFor(request)) {
      response.writeHead(302, { Location: "/login", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    response.writeHead(302, { Location: "/studio/startup-kit.html", "Cache-Control": "no-store" });
    response.end();
    return;
  }
  const startupKitPages = new Set([
    "/studio/startup-kit.html",
    "/studio/startup-options.html",
    "/studio/startup-roadmap.html",
    "/studio/startup-tools.html"
  ]);
  if (startupKitPages.has(pathname)) {
    if (!sessionFor(request)) {
      response.writeHead(302, { Location: "/login", "Cache-Control": "no-store" });
      response.end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Use GET to open the Web Bro Startup Kit." });
      return;
    }
    serveFile(request, response, pathname);
    return;
  }
  if (pathname === "/api/chat") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST for AI requests." });
      return;
    }
    if (!sessionFor(request)) {
      sendJson(response, 401, { error: "Your Web Bro session has expired. Sign in again to continue." });
      return;
    }
    handleChat(request, response);
    return;
  }
  if (pathname === "/api/ai/config") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Use GET for AI configuration." });
      return;
    }
    handleAIConfig(request, response);
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API endpoint not found." });
    return;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    sendJson(response, 405, { error: "This local file server only supports GET and HEAD requests." });
    return;
  }
  serveFile(request, response, pathname);
});

server.on("error", function (error) {
  if (error.code === "EADDRINUSE") {
    console.error("Port " + PORT + " is already in use. Close the other Web Bro server, then try again.");
  } else {
    console.error("Could not start the Web Bro local service:", error.message);
  }
  process.exitCode = 1;
});

try {
  readAccount();
  readSessions();
  ActivityLog.initialize(ACTIVITY_DIR);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

if (process.exitCode !== 1) {
  server.listen(PORT, HOST, function () {
    console.log("Web Bro is ready at http://" + HOST + ":" + PORT);
    console.log(accounts.length > 0
      ? "Sign in to your local Web Bro account to open the studio."
      : "Open Web Bro to create the first local account, then sign in to the studio.");
    console.log("Keep this window open while you use the website. Press Ctrl+C to stop the service.");
    if (process.platform === "darwin" && process.env.WEBBRO_NO_OPEN !== "1") {
      const browser = spawn("open", ["http://" + HOST + ":" + PORT], { stdio: "ignore" });
      browser.on("error", function () {
        console.log("Open http://" + HOST + ":" + PORT + " in your browser.");
      });
    }
  });
}
