// Checks the launcher's subscription routes with stand-ins for the three apps: what it starts, what it passes on, what it refuses.
// Usage: node test/bridge_test.js   (from the repository folder; macOS or Linux)
const { spawn } = require("child_process"), http = require("http"), path = require("path"), fs = require("fs"), os = require("os"), assert = require("assert");
const root = path.join(__dirname, ".."), ON = 4793, OFF = 4794, BARE = 4795;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-bridge-test-")), bin = path.join(tmp, "bin"), home = path.join(tmp, "home"), log = path.join(tmp, "calls.log");
fs.mkdirSync(bin); fs.mkdirSync(home); fs.writeFileSync(log, "");
for (const cli of ["claude", "codex", "agy"]) {
  fs.writeFileSync(path.join(bin, cli), '#!/bin/sh\nexec "' + process.execPath + '" "' + path.join(__dirname, "fake_cli.js") + '" "' + log + '" ' + cli + ' "$@"\n', { mode: 0o755 });
}
const DUMMY = { ANTHROPIC_API_KEY: "dummy-a", ANTHROPIC_AUTH_TOKEN: "dummy-b", OPENAI_API_KEY: "dummy-c", CODEX_API_KEY: "dummy-d", GEMINI_API_KEY: "dummy-e", GOOGLE_API_KEY: "dummy-f" };
const start = (port, flags, PATH) => spawn(process.execPath, [path.join(root, "serve.js"), "--no-open", "--port", String(port)].concat(flags),
  { stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, DUMMY, { PATH, HOME: home, CODEX_HOME: "" }) });
const on = start(ON, ["--subscriptions"], bin + ":/usr/bin:/bin"), off = start(OFF, [], bin + ":/usr/bin:/bin"), bare = start(BARE, ["--subscriptions"], "/usr/bin:/bin");
let banner = ""; on.stdout.on("data", d => banner += d);
const kids = [on, off, bare];
process.on("exit", () => { kids.forEach(k => k.kill()); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const calls = () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };

function call(o) {
  return new Promise((resolve, reject) => {
    const port = o.port || ON, headers = Object.assign({ Host: "localhost:" + port }, o.headers || {});
    const req = http.request({ host: "127.0.0.1", port, path: o.path, method: o.method || "GET", headers }, res => {
      const chunks = [], times = [];
      let done = false;
      const end = aborted => { if (done) return; done = true; const body = Buffer.concat(chunks).toString();
        resolve({ status: res.statusCode, code: res.headers["x-tutor-error"] || null, type: res.headers["content-type"], body, aborted, span: times.length ? times[times.length - 1] - times[0] : 0,
          lines: body.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return l; } }) }); };
      res.on("data", c => { chunks.push(c); times.push(Date.now()); if (o.onFirst && chunks.length === 1) o.onFirst(req); });
      res.on("end", () => end(false)); res.on("close", () => end(true)); res.on("error", () => end(true));
    });
    req.on("error", e => o.onFirst ? resolve({ aborted: true }) : reject(e));
    req.end(o.body);
  });
}
const mine = port => ({ Origin: "http://localhost:" + (port || ON), "Content-Type": "application/json" });
const ask = (cli, model, prompt, o) => call(Object.assign({ path: "/__tutor/cli", method: "POST", headers: mine(), body: JSON.stringify({ cli, model, prompt }) }, o || {}));
const text = r => r.lines.filter(l => l && typeof l.delta === "string").map(l => l.delta).join("");
const last = r => r.lines[r.lines.length - 1];

(async () => {
  for (const port of [ON, OFF, BARE]) for (let i = 0; i < 50; i++) { try { await call({ port, path: "/__tutor/info" }); break; } catch (e) { await sleep(100); } }
  let r, c;
  // what the page is told
  r = await call({ path: "/__tutor/info" }); assert.deepStrictEqual(JSON.parse(r.body), { launcher: true, app: "socratic-tutor", v: 2, subscriptions: { claude: true, codex: true, agy: true } });
  r = await call({ port: OFF, path: "/__tutor/info" }); assert.strictEqual(JSON.parse(r.body).subscriptions, false);
  assert.ok(/Subscriptions are on: Claude Code found, Codex found, Antigravity found\./.test(banner), banner);

  // off unless asked for
  r = await call({ port: OFF, path: "/__tutor/cli", method: "POST", headers: mine(OFF), body: JSON.stringify({ cli: "claude", model: "", prompt: "hi" }) });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.code, "bridge_off");
  r = await call({ port: OFF, path: "/__tutor/cli/models?cli=claude", headers: { "Sec-Fetch-Site": "same-origin" } }); assert.strictEqual(r.status, 403); assert.strictEqual(r.code, "bridge_off");
  assert.strictEqual(calls().length, 0, "nothing was started while off");

  // only the tutor page itself
  const body = JSON.stringify({ cli: "claude", model: "", prompt: "hi" });
  for (const headers of [{}, { Origin: "http://evil.example" }, { Origin: "null" }, { Origin: "http://localhost:" + (ON + 1) }, { Origin: "https://localhost:" + ON }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" },
    { Origin: "http://evil.example", "Sec-Fetch-Site": "same-origin" }, { Host: "evil.example:" + ON, Origin: "http://evil.example:" + ON }]) {
    r = await call({ path: "/__tutor/cli", method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers), body }); assert.strictEqual(r.status, 403, JSON.stringify(headers)); assert.strictEqual(r.code, null);
    r = await call({ path: "/__tutor/cli/models?cli=agy", headers }); assert.strictEqual(r.status, 403, JSON.stringify(headers));
  }
  r = await call({ path: "/__tutor/cli", headers: mine() }); assert.strictEqual(r.status, 405);
  r = await call({ path: "/__tutor/cli/models?cli=agy", method: "POST", headers: mine(), body: "{}" }); assert.strictEqual(r.status, 405);
  assert.strictEqual(calls().length, 0, "nothing was started for a refused request");

  // requests the launcher does not pass on
  for (const model of ["--dangerously-skip-permissions", "-m", "a b", "x;y", "$(id)", "a\nb", "x".repeat(81), "../up"]) { r = await ask("claude", model, "hi"); assert.strictEqual(r.status, 400, model); assert.strictEqual(r.code, "cli_model"); }
  for (const cli of ["", "bash", "__proto__", "constructor", "toString", "Claude"]) { r = await ask(cli, "", "hi"); assert.strictEqual(r.status, 400, cli); }
  r = await ask("claude", "", ""); assert.strictEqual(r.status, 400);
  r = await ask("claude", "", "   \n "); assert.strictEqual(r.status, 400);
  r = await ask("claude", "", "x".repeat(400001)); assert.strictEqual(r.status, 413);
  r = await call({ path: "/__tutor/cli", method: "POST", headers: mine(), body: "not json" }); assert.strictEqual(r.status, 400);
  r = await call({ path: "/__tutor/cli", method: "POST", headers: mine(), body: '"a string"' }); assert.strictEqual(r.status, 400);
  r = await call({ path: "/__tutor/cli/models?cli=bash", headers: { "Sec-Fetch-Site": "same-origin" } }); assert.strictEqual(r.status, 400);
  assert.strictEqual(calls().length, 0, "nothing was started for a bad request");

  // Claude Code: fixed options, prompt on standard input, streamed text, no API keys, an empty folder of its own
  const nasty = "--dangerously-skip-permissions; $(touch " + path.join(tmp, "pwned") + ") `id` \"quoted\" 'single'\n-p second line";
  r = await ask("claude", "sonnet", nasty);
  assert.strictEqual(r.status, 200); assert.ok(/x-ndjson/.test(r.type)); assert.strictEqual(text(r), "Hello world"); assert.deepStrictEqual(last(r), { done: true });
  assert.ok(r.span >= 120, "text arrives as it is written, not all at the end (" + r.span + " ms)");
  c = calls().pop();
  assert.strictEqual(c.cli, "claude"); assert.strictEqual(c.stdin, nasty); assert.strictEqual(c.model, "sonnet");
  assert.deepStrictEqual(c.argv.slice(0, 13), ["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--setting-sources", "", "--system-prompt"]);
  assert.ok(/^You are the language model behind a tutoring app\./.test(c.argv[13])); assert.deepStrictEqual(c.argv.slice(14), ["--model", "sonnet"]);
  assert.ok(!c.argv.some(a => a.indexOf("dangerously") >= 0), "the prompt never becomes an option");
  assert.ok(!fs.existsSync(path.join(tmp, "pwned")), "nothing in the prompt is run");
  assert.deepStrictEqual(c.env, { ANTHROPIC_API_KEY: null, ANTHROPIC_AUTH_TOKEN: null, OPENAI_API_KEY: null, CODEX_API_KEY: null, GEMINI_API_KEY: null, GOOGLE_API_KEY: null });
  assert.ok(/^socratic-tutor-/.test(path.basename(c.cwd)), c.cwd); assert.deepStrictEqual(c.files, []); assert.ok(c.cwd.indexOf(root) !== 0);
  const workDir = c.cwd;
  r = await ask("claude", "", "hi"); c = calls().pop(); assert.strictEqual(c.argv.length, 14, "no --model when the learner left it empty"); assert.strictEqual(text(r), "Hello world");
  r = await ask("claude", "nostream", "hi"); assert.strictEqual(text(r), "Whole reply"); assert.deepStrictEqual(last(r), { done: true });

  // Codex: read-only sandbox, nothing saved, prompt on standard input after the lead text; only its final answer is passed on
  r = await ask("codex", "", nasty); assert.strictEqual(text(r), "Codex says hi"); assert.deepStrictEqual(last(r), { done: true });
  c = calls().pop();
  assert.deepStrictEqual(c.argv, ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--color", "never", "--json", "-C", c.argv[11], "-"]);
  assert.strictEqual(fs.realpathSync(c.argv[11]), fs.realpathSync(workDir));
  assert.ok(c.stdin.startsWith("You are the language model behind a tutoring app.") && c.stdin.endsWith("\n\n" + nasty)); assert.strictEqual(c.env.OPENAI_API_KEY, null);
  r = await ask("codex", "gpt-x.1", "hi"); c = calls().pop(); assert.deepStrictEqual(c.argv.slice(-3), ["-m", "gpt-x.1", "-"]);

  // Antigravity: the prompt is one argument attached to --print, and the conversation it saved is removed afterwards
  r = await ask("agy", "gemini-x", nasty); assert.strictEqual(text(r), "Agy reply"); assert.deepStrictEqual(last(r), { done: true }); assert.ok(r.span >= 80);
  await sleep(400);
  const both = calls().slice(-2); c = both[0];
  assert.strictEqual(c.argv.length, 9); assert.ok(c.argv[0].startsWith("--print=You are the language model behind a tutoring app.") && c.argv[0].endsWith("\n\n" + nasty));
  assert.deepStrictEqual(c.argv.slice(1), ["--output-format", "stream-json", "--sandbox", "--disable-slash-commands", "--print-timeout", "170s", "--model", "gemini-x"]);
  assert.strictEqual(c.stdin, ""); assert.strictEqual(c.env.GEMINI_API_KEY, null);
  assert.deepStrictEqual(both[1].argv, ["conversations", "clean", "--yes", "11111111-2222-3333-4444-555555555555"]);
  r = await call({ path: "/__tutor/cli/models?cli=agy", headers: { "Sec-Fetch-Site": "same-origin" } }); assert.deepStrictEqual(JSON.parse(r.body), { models: ["gemini-x", "claude-y-high"] });
  r = await call({ path: "/__tutor/cli/models?cli=claude", headers: { "Sec-Fetch-Site": "same-origin" } }); assert.deepStrictEqual(JSON.parse(r.body), { models: ["haiku", "sonnet", "opus", "fable"] });
  // Codex: no settings file, no suggestion; with one, only the model named at its top level, and only if the name is a safe one
  const codexModels = async () => JSON.parse((await call({ path: "/__tutor/cli/models?cli=codex", headers: { "Sec-Fetch-Site": "same-origin" } })).body).models;
  assert.deepStrictEqual(await codexModels(), []);
  fs.mkdirSync(path.join(home, ".codex"));
  fs.writeFileSync(path.join(home, ".codex", "config.toml"), '# settings\nmodel_provider = "x"\nmodel = "gpt-test-1"\n\n[profiles.other]\nmodel = "not-this-one"\n');
  assert.deepStrictEqual(await codexModels(), ["gpt-test-1"]);
  fs.writeFileSync(path.join(home, ".codex", "config.toml"), '[profiles.other]\nmodel = "not-this-one"\n'); assert.deepStrictEqual(await codexModels(), []);
  fs.writeFileSync(path.join(home, ".codex", "config.toml"), 'model = "--oops; rm"\n'); assert.deepStrictEqual(await codexModels(), []);

  // failures reach the page as one of its own codes
  r = await ask("claude", "authfail", "hi"); assert.strictEqual(r.status, 200); assert.strictEqual(last(r).error, "cli_auth"); assert.strictEqual(text(r), "");
  r = await ask("claude", "limit", "hi"); assert.strictEqual(last(r).error, "cli_limit");
  r = await ask("codex", "limit", "hi"); assert.strictEqual(last(r).error, "cli_limit");
  r = await ask("codex", "authfail", "hi"); assert.strictEqual(last(r).error, "cli_auth");
  r = await ask("agy", "crash", "hi"); assert.strictEqual(last(r).error, "cli_failed"); assert.ok(/boom: something broke/.test(last(r).detail));
  r = await ask("claude", "silent", "hi"); assert.strictEqual(last(r).error, "cli_failed");

  // Stop: when the page drops the request, the app is stopped too
  for (const cli of ["claude", "agy"]) {
    r = await ask(cli, "slow", "hi", { onFirst: req => setTimeout(() => req.destroy(), 100) });
    const pid = calls().filter(x => x.model === "slow").pop().pid;
    await sleep(700); assert.ok(!alive(pid), cli + " was stopped (pid " + pid + ")");
  }
  // two replies at once at most, and the count comes back down
  const held = [];
  const slow = [1, 2].map(() => ask("claude", "slow", "hi", { onFirst: req => held.push(req) }));
  for (let i = 0; i < 50 && held.length < 2; i++) await sleep(100);
  assert.strictEqual(held.length, 2);
  r = await ask("claude", "", "hi"); assert.strictEqual(r.status, 429); assert.strictEqual(r.code, "cli_busy");
  held.forEach(req => req.destroy()); await Promise.all(slow); await sleep(700);
  r = await ask("claude", "", "hi"); assert.strictEqual(r.status, 200); assert.strictEqual(text(r), "Hello world");

  // an app that is not installed
  const have = JSON.parse((await call({ port: BARE, path: "/__tutor/info" })).body).subscriptions, gone = Object.keys(have).filter(k => !have[k]);
  for (const cli of gone) {
    r = await call({ port: BARE, path: "/__tutor/cli", method: "POST", headers: mine(BARE), body: JSON.stringify({ cli, model: "", prompt: "hi" }) }); assert.strictEqual(r.status, 404, cli); assert.strictEqual(r.code, "cli_missing");
    r = await call({ port: BARE, path: "/__tutor/cli/models?cli=" + cli, headers: { "Sec-Fetch-Site": "same-origin" } }); assert.strictEqual(r.status, 404, cli);
  }
  console.log("not-installed case checked for: " + (gone.join(", ") || "none (all three are installed in fixed places on this computer)"));

  // the rest of the launcher still works with subscriptions on, and the temporary folder goes when it stops
  r = await call({ path: "/" }); assert.strictEqual(r.status, 200); assert.ok(/<title>Socratic Tutor<\/title>/.test(r.body));
  assert.ok(fs.existsSync(workDir));
  on.kill("SIGTERM"); await sleep(500);
  assert.ok(!fs.existsSync(workDir), "the launcher removed its temporary folder");
  console.log("all bridge checks passed (" + calls().length + " app starts)");
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
