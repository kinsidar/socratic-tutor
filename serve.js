#!/usr/bin/env node
/*
  Socratic Tutor launcher.

  Serves index.html (kept next to this file) on this computer only, and passes the page's
  requests on to the model you connect: Ollama, LM Studio, or any service that speaks the
  OpenAI chat format. Going through the launcher means the browser's cross-site rules do
  not block the page from reaching a model server on this machine.

  Run:      node serve.js
  Options:  --port 4747       use another port
            --no-open         do not open the browser
            --subscriptions   let the page use a subscription through its command-line app
                              (Claude Code, Codex, Antigravity). Off unless you ask for it.

  Needs Node 18 or later. No packages to install.

  Topics are saved by the browser for the page's address, so keep the same port: a
  different port looks like a different site and starts with an empty shelf. The page's
  "Export topics" button writes them to a file you can import elsewhere.

  What the launcher will and will not do:
  - It listens on 127.0.0.1 and ::1 only, so other machines cannot reach it.
  - It forwards a request only when it comes from the page it served, and only to the
    four paths a model service needs: chat and model list, in the Ollama and OpenAI forms.
  - In the default mode it keeps no lessons. An API key typed into the page is stored by the browser and travels
    through the launcher to the address you entered, and nowhere else.

  Subscriptions (--subscriptions):
  - If you pay for Claude, ChatGPT or Antigravity and are signed in to its command-line app
    on this computer, the page can ask that app to write the tutor's replies. Each reply
    counts against your subscription's allowance, like any other use of the app.
  - The launcher starts the app itself, with a fixed set of options: one prompt in, text
    out, in an empty temporary folder, with the app's tools switched off (Claude Code) or
    sandboxed (Codex, Antigravity). The page chooses only which app, which model name, and
    the tutoring prompt. It cannot pass options or run anything else.
  - API-key variables are taken out of the app's environment, so a reply is never billed to
    an API account by accident: the app uses the subscription it is signed in with, or fails.
  - Antigravity saves every prompt as a conversation; the launcher deletes the one it made
    after each reply. Its prompt travels as a command-line argument, which other programs
    running under your account can see while the reply is being written.
  - macOS and Linux only.
*/
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");

const args = process.argv.slice(2);
function flag(name) { return args.indexOf(name) >= 0; }
function option(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

if (flag("--help") || flag("-h")) {
  console.log("Usage: node serve.js [--port 4747] [--no-open] [--subscriptions] [--shared]");
  process.exit(0);
}

const PORT = Number(option("--port", process.env.PORT || 4747));
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error("The port must be a number from 1 to 65535.");
  process.exit(1);
}

const PAGE = path.join(__dirname, "index.html");
const MAX_BODY = 4 * 1024 * 1024;       // a request to the model: rules, state and recent turns
const CONNECT_MS = 10000;               // how long to wait for the model server to pick up
const HOSTS = new Set(["localhost:" + PORT, "127.0.0.1:" + PORT, "[::1]:" + PORT]);
const ROUTES = {
  GET: ["/models", "/api/tags"],
  POST: ["/chat/completions", "/api/chat"]
};
const BRIDGE = flag("--subscriptions") || flag("--bridge");

// Private single-user hosting. Tailscale Serve authenticates the peer and strips
// incoming identity headers. This process must continue to listen on loopback only.
const SHARED = flag("--shared");
let sharedOrigin, sharedUser, sharedDir;
if (SHARED) {
  sharedOrigin = process.env.TUTOR_ORIGIN || "";
  sharedUser = process.env.TUTOR_USER || "";
  sharedDir = process.env.TUTOR_DATA_DIR || "";
  if (!/^https?:\/\/[a-z0-9.-]+\.ts\.net(:[0-9]+)?$/.test(sharedOrigin) ||
      !sharedUser || !path.isAbsolute(sharedDir) || !BRIDGE) {
    throw Error("--shared needs --subscriptions, TUTOR_ORIGIN (a Tailscale URL), TUTOR_USER and an absolute TUTOR_DATA_DIR");
  }
  fs.mkdirSync(sharedDir, { recursive: true, mode: 0o700 });
}

function send(res, status, type, body, extra) {
  const headers = Object.assign({
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  }, extra || {});
  res.writeHead(status, headers);
  res.end(body);
}
function refuse(res, status, why, extra) {
  send(res, status, "application/json; charset=utf-8", JSON.stringify({ error: why }), extra);
}

/* Only the page this launcher served may use the forwarder. */
function fromOurPage(req) {
  const origin = req.headers.origin;
  if (origin && origin !== "http://" + req.headers.host) return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  return true;
}

function forward(req, res) {
  let target;
  try { target = new URL(String(req.headers["x-tutor-target"] || "")); } catch (e) { return refuse(res, 400, "The request named no model address."); }
  if (target.protocol !== "http:" && target.protocol !== "https:") return refuse(res, 400, "The model address must start with http:// or https://.");
  if (target.username || target.password) return refuse(res, 400, "The model address must not contain a user name or password.");
  const allowed = ROUTES[req.method] || [];
  const pathname = target.pathname.replace(/\/+$/, "");
  if (!allowed.some(function (suffix) { return pathname.endsWith(suffix); })) return refuse(res, 403, "The launcher forwards only chat and model-list requests.");

  const chunks = [];
  let size = 0, done = false;
  req.on("data", function (chunk) {
    size += chunk.length;
    if (size > MAX_BODY) {
      if (!done) { done = true; refuse(res, 413, "The request is too large."); }
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("error", function () { done = true; });
  req.on("end", function () {
    if (done) return;
    done = true;
    const body = Buffer.concat(chunks);
    const headers = { Accept: req.headers.accept || "*/*" };
    if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];
    if (req.headers.authorization) headers.Authorization = req.headers.authorization;
    if (req.method === "POST") headers["Content-Length"] = body.length;

    const lib = target.protocol === "https:" ? https : http;
    // autoSelectFamily: "localhost" may resolve to ::1 first while the model server listens on 127.0.0.1 only.
    const up = lib.request(target, { method: req.method, headers: headers, autoSelectFamily: true });
    let answered = false;
    const timer = setTimeout(function () { up.destroy(new Error("connect timeout")); }, CONNECT_MS);
    up.on("socket", function (socket) {
      if (!socket.connecting) return clearTimeout(timer);
      socket.once(target.protocol === "https:" ? "secureConnect" : "connect", function () { clearTimeout(timer); });
    });
    up.on("response", function (reply) {
      answered = true;
      clearTimeout(timer);
      res.writeHead(reply.statusCode || 502, {
        "Content-Type": reply.headers["content-type"] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no"
      });
      reply.pipe(res);
      reply.on("error", function () { res.destroy(); });
    });
    up.on("error", function () {
      clearTimeout(timer);
      if (answered || res.headersSent) return res.destroy();
      refuse(res, 502, "Nothing answered at that address.", { "X-Tutor-Error": "unreachable" });
    });
    res.on("close", function () { if (!res.writableEnded) up.destroy(); });   // the learner pressed Stop, or closed the page
    up.end(req.method === "POST" ? body : undefined);
  });
}

/* ---------- Subscriptions: replies written by a command-line app the user is signed in to ---------- */

const HOME = os.homedir();
const REPLY_MS = 180000;                // the longest one reply may take
const MAX_PROMPT = 400000;              // characters
const MAX_RUNNING = 2;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,79}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"];
const LEAD = "You are the language model behind a tutoring app. The message holds the app's full instructions and the conversation so far. " +
  "Follow those instructions exactly and reply with only what they ask for. Do not use tools, run commands or read files.";
let workDir = null, running = 0;

/* One entry per app: where to find it, how to start it for one reply, and how to read what it prints.
   "run" returns fixed arguments; the only things that vary are the model name (checked against MODEL_NAME) and the prompt. */
const CLIS = {
  claude: {
    name: "Claude Code", command: "claude",
    places: [".local/bin/claude", ".claude/local/claude"].map(function (p) { return path.join(HOME, p); }).concat(["/opt/homebrew/bin/claude", "/usr/local/bin/claude"]),
    models: ["haiku", "sonnet", "opus", "fable"],
    run: function (model, prompt) {
      // No tools, no MCP servers, no hooks or project settings, nothing saved to the session list.
      const a = ["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--tools", "", "--strict-mcp-config",
        "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", LEAD];
      return { args: model ? a.concat(["--model", model]) : a, stdin: prompt };
    },
    read: function (o, out) {
      if (o.type === "stream_event" && o.event && o.event.type === "content_block_delta" && o.event.delta && o.event.delta.type === "text_delta") out.text(o.event.delta.text);
      else if (o.type === "result") { if (o.is_error) out.fail(String(o.result || o.subtype || "")); else out.whole(String(o.result || "")); }
    }
  },
  codex: {
    name: "Codex", command: "codex",
    places: ["/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex", "/Applications/Codex.app/Contents/Resources/codex", "/opt/homebrew/bin/codex", "/usr/local/bin/codex"],
    models: codexModel,                  // Codex has no list to ask for: offer the model its own settings name
    run: function (model, prompt, dir) {
      // Read-only sandbox, nothing saved, the user's own config and rules left out, approval requests refused (exec does that itself).
      const a = ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--color", "never", "--json", "-C", dir];
      return { args: (model ? a.concat(["-m", model]) : a).concat(["-"]), stdin: LEAD + "\n\n" + prompt };
    },
    read: function (o, out) {
      if (o.type === "item.completed" && o.item && o.item.type === "agent_message" && typeof o.item.text === "string") {
        if (!o.item.phase || o.item.phase === "final_answer") out.text((out.sent() ? "\n\n" : "") + o.item.text);
      }
      else if (o.type === "error" || o.type === "turn.failed") out.fail(String(o.message || (o.error && o.error.message) || o.type));
    }
  },
  agy: {
    name: "Antigravity", command: "agy",
    places: [path.join(HOME, ".local/bin/agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"],
    models: null,                        // asked of the app itself: "agy models"
    run: function (model, prompt) {
      // agy takes the prompt only as the value of --print. Attached with "=", it cannot be read as another option.
      const a = ["--print=" + LEAD + "\n\n" + prompt, "--output-format", "stream-json", "--sandbox", "--disable-slash-commands", "--print-timeout", Math.round(REPLY_MS / 1000 - 10) + "s"];
      return { args: model ? a.concat(["--model", model]) : a, stdin: null };
    },
    read: function (o, out) {
      if (o.event === "init") out.note("conversation", o.conversation_id);
      else if (o.event === "step_update" && o.step_update && o.step_update.step_type === "agent_response" && typeof o.step_update.text_delta === "string") out.text(o.step_update.text_delta);
      else if (o.event === "result" && o.result) { if (o.result.status !== "SUCCESS") out.fail(String(o.result.error || o.result.status || "")); else out.whole(String(o.result.response || "")); }
    },
    after: function (bin, notes) {
      // agy keeps every prompt as a saved conversation. Remove the one this reply made, and only that one.
      if (!UUID.test(String(notes.conversation || ""))) return;
      try {
        const c = spawn(bin, ["conversations", "clean", "--yes", notes.conversation], { stdio: "ignore", env: cleanEnv(), cwd: workDir });
        c.on("error", function () {});
      } catch (e) { /* the conversation stays in agy's list */ }
    }
  }
};

/* The model named at the top of Codex's settings file, if there is one. Nothing else in the file is read or used. */
function codexModel() {
  let text = "";
  try { text = fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(HOME, ".codex"), "config.toml"), "utf8").slice(0, 100000); } catch (e) { return []; }
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i])) break;          // the first table: top-level settings end here
    const m = /^\s*model\s*=\s*["']([^"']+)["']/.exec(lines[i]);
    if (m) return MODEL_NAME.test(m[1]) ? [m[1]] : [];
  }
  return [];
}
function runnable(file) {
  try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch (e) { return false; }
}
function locate(cli) {
  const dirs = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (let i = 0; i < dirs.length; i++) { const f = path.join(dirs[i], cli.command); if (runnable(f)) return f; }
  for (let i = 0; i < cli.places.length; i++) if (runnable(cli.places[i])) return cli.places[i];
  return null;
}
function cleanEnv() {
  const env = Object.assign({}, process.env);
  SECRET_ENV.forEach(function (k) { delete env[k]; });
  return env;
}
function found() {
  const out = {};
  Object.keys(CLIS).forEach(function (id) { out[id] = !!locate(CLIS[id]); });
  return out;
}
/* Turns whatever the app printed when it failed into one of the page's error codes. */
function classify(text) {
  if (/not (logged|signed) in|log ?in required|(run|use)\b[^.\n]{0,40}\blogin\b|please (sign|log) in|unauthori[sz]ed|authentication|invalid (api key|credentials)|\b401\b|token (has )?expired/i.test(text)) return "cli_auth";
  if (/usage limit|rate.?limit|quota|limit reached|\b429\b|too many requests|out of (credits|usage)|overloaded/i.test(text)) return "cli_limit";
  return "cli_failed";
}
/* Only the tutor page itself, as the browser reports it, may use a subscription. */
function fromOurPageStrict(req) {
  if (req.headers.origin) return req.headers.origin === "http://" + req.headers.host;
  return req.headers["sec-fetch-site"] === "same-origin";
}
function readJson(req, res, then) {
  const chunks = [];
  let size = 0, done = false;
  req.on("data", function (chunk) {
    size += chunk.length;
    if (size > MAX_BODY) { if (!done) { done = true; refuse(res, 413, "The request is too large."); } req.destroy(); return; }
    chunks.push(chunk);
  });
  req.on("error", function () { done = true; });
  req.on("end", function () {
    if (done) return;
    done = true;
    let v = null;
    try { v = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { /* refused below */ }
    if (!v || typeof v !== "object") return refuse(res, 400, "Bad request.");
    then(v);
  });
}

/* One reply: start the app, pass the prompt, and send what it writes back to the page as lines of JSON:
   {"delta": "text"} as text arrives, then {"done": true} or {"error": "code", "detail": "..."}. */
function reply(req, res) {
  readJson(req, res, function (ask) {
    const id = String(ask.cli || "");
    if (SHARED && (id !== "codex" || ask.model)) return refuse(res, 403, "Use the model configured on the Mac.");
    if (!Object.prototype.hasOwnProperty.call(CLIS, id)) return refuse(res, 400, "Unknown app.");
    const cli = CLIS[id], model = String(ask.model == null ? "" : ask.model).trim();
    if (model && !MODEL_NAME.test(model)) return refuse(res, 400, "That model name has characters the launcher does not pass on.", { "X-Tutor-Error": "cli_model" });
    const prompt = String(ask.prompt == null ? "" : ask.prompt).replace(/\u0000/g, "");
    if (!prompt.trim() || prompt.length > MAX_PROMPT) return refuse(res, prompt.trim() ? 413 : 400, "The prompt is empty or too long.");
    const bin = locate(cli);
    if (!bin) return refuse(res, 404, cli.name + " is not installed on this computer.", { "X-Tutor-Error": "cli_missing" });
    if (running >= MAX_RUNNING) return refuse(res, 429, "Another reply is still being written.", { "X-Tutor-Error": "cli_busy" });

    const plan = cli.run(model, prompt, workDir);
    let child;
    try { child = spawn(bin, plan.args, { cwd: workDir, env: cleanEnv(), stdio: [plan.stdin == null ? "ignore" : "pipe", "pipe", "pipe"] }); }
    catch (e) { return refuse(res, 500, "The app could not be started.", { "X-Tutor-Error": "cli_failed" }); }
    running++;

    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Accel-Buffering": "no" });
    const notes = {};
    let sent = 0, failure = null, buffer = "", errText = "", finished = false, stopped = false;
    function line(obj) { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + "\n"); }
    const out = {
      text: function (t) { if (typeof t === "string" && t) { sent += t.length; line({ delta: t }); } },
      whole: function (t) { if (!sent && t) out.text(t); },      // an app that did not stream: its finished reply in one piece
      fail: function (why) { if (!failure) failure = String(why || "").slice(0, 600); },
      sent: function () { return sent; },
      note: function (k, v) { notes[k] = v; }
    };
    function stop() {
      if (stopped) return;
      stopped = true;
      try { child.kill("SIGTERM"); } catch (e) {}
      setTimeout(function () { try { child.kill("SIGKILL"); } catch (e) {} }, 2000).unref();
    }
    function finish(code, detail) {
      if (finished) return;
      finished = true;
      running--;
      clearTimeout(timer);
      if (code) line({ error: code, detail: String(detail || "").replace(/\s+/g, " ").trim().slice(0, 300) });
      else line({ done: true });
      if (!res.writableEnded) res.end();
      if (cli.after) cli.after(bin, notes);
    }
    const timer = setTimeout(function () { stop(); finish("cli_timeout", ""); }, REPLY_MS);
    function take(text) {
      text = text.trim();
      if (!text) return;
      let o = null;
      try { o = JSON.parse(text); } catch (e) { if (errText.length < 4000) errText += text + "\n"; return; }
      if (o && typeof o === "object") { try { cli.read(o, out); } catch (e) { /* an event in a shape this launcher does not know */ } }
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", function (chunk) {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) { take(buffer.slice(0, at)); buffer = buffer.slice(at + 1); }
      if (buffer.length > 2000000) buffer = "";
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", function (chunk) { if (errText.length < 4000) errText += chunk; });
    child.on("error", function (e) { finish(e && e.code === "ENOENT" ? "cli_missing" : "cli_failed", e && e.message); });
    child.on("close", function (code) {
      take(buffer);
      if (stopped) return finish("cli_stopped", "");
      if (failure != null || (code !== 0 && !sent)) { const why = (failure || "") + "\n" + errText; return finish(classify(why), failure || errText); }
      if (!sent) return finish(classify(errText), errText || "The app wrote nothing.");
      finish(null);
    });
    res.on("close", function () { if (!finished) stop(); });        // the learner pressed Stop, or closed the page
    if (plan.stdin != null) {
      child.stdin.on("error", function () {});
      child.stdin.end(plan.stdin);
    }
  });
}

/* The model names an app offers. Claude Code takes short fixed names, Codex names one in its settings, Antigravity is asked. */
function models(id, res) {
  if (!Object.prototype.hasOwnProperty.call(CLIS, id)) return refuse(res, 400, "Unknown app.");
  const cli = CLIS[id], bin = locate(cli);
  if (!bin) return refuse(res, 404, cli.name + " is not installed on this computer.", { "X-Tutor-Error": "cli_missing" });
  const known = typeof cli.models === "function" ? cli.models() : cli.models;
  if (known) return send(res, 200, "application/json; charset=utf-8", JSON.stringify({ models: known }));
  let text = "", done = false;
  function end(list) { if (done) return; done = true; clearTimeout(timer); send(res, 200, "application/json; charset=utf-8", JSON.stringify({ models: list })); }
  let child;
  try { child = spawn(bin, ["models"], { cwd: workDir, env: cleanEnv(), stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return end([]); }
  const timer = setTimeout(function () { try { child.kill("SIGKILL"); } catch (e) {} end([]); }, 15000);
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", function (chunk) { if (text.length < 100000) text += chunk; });
  child.on("error", function () { end([]); });
  child.on("close", function () {
    end(text.split("\n").map(function (l) { return l.split("\t")[0].trim(); }).filter(function (n) { return MODEL_NAME.test(n); }).slice(0, 200));
  });
}

// Keep comparison and atomic replacement in one synchronous operation. Each lesson
// is small. A stale edit becomes a separate lesson so neither device loses a turn.
function sharedTopics(req, res) {
  function json(data) { send(res, 200, "application/json", JSON.stringify(data)); }
  function record(file) { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null; }
  function store(file, topic) {
    const version = crypto.randomUUID();
    const tmp = file + "." + version + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ version, topic }), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file);
    return version;
  }
  if (req.method === "GET") {
    try {
      const rows = fs.readdirSync(sharedDir).filter(n => /^topic-[A-Za-z0-9_-]+\.json$/.test(n))
        .map(n => record(path.join(sharedDir, n))).filter(r => r && r.topic);
      return json(rows);
    } catch (e) { return refuse(res, 500, "Could not read the lessons."); }
  }
  if (req.method !== "POST") return refuse(res, 405, "Method not allowed.");
  readJson(req, res, function (change) {
    const { id, previous, topic } = change;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{3,60}$/.test(id) ||
      !(previous === null || typeof previous === "string") ||
      !(topic === null || (topic && topic.id === id && typeof topic.topic === "string" &&
        Array.isArray(topic.log) && topic.log.length && Buffer.byteLength(JSON.stringify(topic)) <= 250000))) {
      return refuse(res, 400, "Invalid lesson.");
    }
    try {
      const file = path.join(sharedDir, "topic-" + id + ".json");
      const old = record(file);
      if (old && JSON.stringify(old.topic) === JSON.stringify(topic)) return json(old);
      if ((old ? old.version : null) !== previous) {
        if (!topic) return refuse(res, 409, "The lesson changed on another device. Refresh before deleting it.");
        const digest = crypto.createHash("sha256").update(JSON.stringify(change)).digest("hex").slice(0, 32);
        const fork = { ...topic, id: "copy-" + digest, topic: topic.topic.slice(0, 115) + " (recovered copy)" };
        const copyFile = path.join(sharedDir, "topic-" + fork.id + ".json");
        const copy = record(copyFile);
        if (copy && !copy.topic) return refuse(res, 409, "This recovered lesson was deleted.");
        return json({ ...(copy || { version: store(copyFile, fork), topic: fork }), original: old });
      }
      return json({ version: store(file, topic), topic });
    } catch (e) { return refuse(res, 500, "Could not save the lesson."); }
  });
}

function handle(req, res) {
  // A page on another site could point a look-alike name at this machine. The Host check stops that.
  const host = String(req.headers.host || "").toLowerCase();
  if (SHARED) {
    if (req.headers["tailscale-user-login"] !== sharedUser ||
        !(host === new URL(sharedOrigin).host || HOSTS.has(host))) return refuse(res, 403, "Private tutor.");
  } else if (!HOSTS.has(host)) return refuse(res, 403, "Open the tutor at http://localhost:" + PORT + ".");
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch (e) { return refuse(res, 400, "Bad request."); }
  const route = url.pathname;

  if (SHARED && route.startsWith("/__tutor/")) {
    if (req.headers["x-tutor-client"] !== "shared" ||
        (req.headers.origin && req.headers.origin !== sharedOrigin) ||
        (req.method !== "GET" && req.headers.origin !== sharedOrigin) ||
        (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) {
      return refuse(res, 403, "Use the private tutor page.");
    }
    if (route === "/__tutor/topics") return sharedTopics(req, res);
    if (route === "/__tutor/cli" && req.method === "POST") return reply(req, res);
    return refuse(res, 404, "Not available in shared mode.");
  }
  if (route === "/__tutor/proxy") {
    if (req.method !== "GET" && req.method !== "POST") return refuse(res, 405, "Method not allowed.");
    if (!fromOurPage(req)) return refuse(res, 403, "Only the tutor page may use the launcher.");
    return forward(req, res);
  }
  if (route === "/__tutor/cli" || route === "/__tutor/cli/models") {
    const reads = route === "/__tutor/cli/models";
    if (req.method !== (reads ? "GET" : "POST")) return refuse(res, 405, "Method not allowed.");
    if (!fromOurPageStrict(req)) return refuse(res, 403, "Only the tutor page may use the launcher.");
    if (!BRIDGE) return refuse(res, 403, "Subscriptions are switched off. Start the launcher with --subscriptions.", { "X-Tutor-Error": "bridge_off" });
    return reads ? models(String(url.searchParams.get("cli") || ""), res) : reply(req, res);
  }
  if (req.method !== "GET" && req.method !== "HEAD") return refuse(res, 405, "Method not allowed.");
  if (route === "/__tutor/info") return send(res, 200, "application/json; charset=utf-8", JSON.stringify({ launcher: true, app: "socratic-tutor", v: 2, subscriptions: BRIDGE ? found() : false }));
  // Fixed install assets share the page's Host, identity and method checks.
  if (route === "/manifest.webmanifest" || /^\/icons\/tutor-(180|192|512)\.png$/.test(route)) {
    const type = route.endsWith(".png") ? "image/png" : "application/manifest+json";
    return fs.readFile(path.join(__dirname, route.slice(1)), (err, data) => {
      if (err) return refuse(res, 404, "Install asset unavailable.");
      send(res, 200, type, req.method === "HEAD" ? "" : data);
    });
  }
  if (route === "/favicon.ico") return send(res, 204, "image/x-icon", "");
  if (route === "/" || route === "/index.html") {
    return fs.readFile(PAGE, function (err, data) {
      if (err) return send(res, 500, "text/plain; charset=utf-8", "index.html is missing. Keep it in the same folder as serve.js.");
      const links = '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/tutor-180.png">';
      const head = "<head>" + links + (SHARED ? '<meta name="tutor-storage" content="shared">' : "");
      send(res, 200, "text/html; charset=utf-8", req.method === "HEAD" ? "" : data.toString("utf8").replace("<head>", head), SHARED ? { "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY" } : { "Referrer-Policy": "no-referrer" });
    });
  }
  refuse(res, 404, "Not found.");
}

function openBrowser(url) {
  const cmd = process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : ["xdg-open", [url]];
  try {
    const child = spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true });
    child.on("error", function () {});
    child.unref();
  } catch (e) { /* the address is printed below */ }
}

if (!fs.existsSync(PAGE)) {
  console.error("index.html is missing. Keep it in the same folder as serve.js.");
  process.exit(1);
}

if (BRIDGE) {
  if (process.platform === "win32") {
    console.error("--subscriptions works on macOS and Linux only.");
    process.exit(1);
  }
  // The apps run in an empty folder of their own, removed when the launcher stops.
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "socratic-tutor-"));
  process.on("exit", function () { try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (e) {} });
  ["SIGINT", "SIGTERM", "SIGHUP"].forEach(function (sig) { process.on(sig, function () { process.exit(0); }); });
}

const address = "http://localhost:" + PORT;
const main = http.createServer(handle);
main.on("error", function (err) {
  if (err.code === "EADDRINUSE") {
    console.error("Port " + PORT + " is already in use.");
    console.error("If the tutor is already running, open " + address + ".");
    console.error("Otherwise choose another port: node serve.js --port " + (PORT + 1));
  } else console.error("The launcher could not start: " + err.message);
  process.exit(1);
});
main.listen(PORT, "127.0.0.1", function () {
  // Browsers may try the IPv6 loopback first for "localhost". Listen there too when the machine has it.
  const six = http.createServer(handle);
  six.on("error", function () {});
  six.listen(PORT, "::1");
  console.log("Socratic Tutor is running at " + address);
  if (BRIDGE) {
    const have = found();
    console.log("Subscriptions are on: " + Object.keys(CLIS).map(function (id) { return CLIS[id].name + (have[id] ? " found" : " not found"); }).join(", ") + ".");
  }
  console.log("Press Ctrl+C to stop.");
  if (!flag("--no-open")) openBrowser(SHARED ? sharedOrigin : address);
});
