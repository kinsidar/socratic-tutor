// Run with npm run test:ui -- <Chromium executable>. Uses a temporary browser profile and no server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");

async function exercise(page, mock) {
  const frame = document.querySelector("iframe");
  const pause = () => new Promise(resolve => setTimeout(resolve, 20));
  let doc;
  const q = selector => doc.querySelector(selector);
  function check(ok, message) { if (!ok) throw Error(message); }
  async function until(test, message) {
    for (let i = 0; i < 100; i++) { if (test()) return; await pause(); }
    throw Error(message);
  }
  async function load(script) {
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = page.replace("<head>", () => "<head><script>" + script + "<" + "/script>");
    await loaded;
    doc = frame.contentDocument;
    await until(() => q("#shelf-sub").textContent !== "Loading your topics…" && q("#start").textContent.indexOf("Connecting") < 0, "Tutor failed to start");
  }
  function choose(id, value) {
    q(id).value = value;
    q(id).dispatchEvent(new Event("change"));
  }
  function openTopic(name) {
    const button = Array.from(doc.querySelectorAll(".topic")).find(b => b.querySelector(".t-name").textContent === name);
    check(button, "Missing saved topic " + name);
    button.click();
  }

  // A local model list served from memory. The test document also blocks network connections.
  await load('window.fetch = async () => new Response(JSON.stringify({models:[{name:"practice"}]}))');
  check(q("#conn-details").hidden && q("#conn-save").hidden, "First visit should start with the connection choice");
  choose("#conn-route", "subscription");
  check(q("#conn-service").options.length === 3 && q("#conn-base-field").hidden, "Subscription choices");
  choose("#conn-route", "service");
  check(!q("#conn-key-field").hidden, "API key field");
  q("#conn-key").value = "example";
  choose("#conn-service", "openai");
  check(!q("#conn-key").value, "A key should stay with its provider");
  choose("#conn-route", "local");
  check(q("#conn-key-field").hidden && q("#conn-service").options.length === 2, "Local choices");

  q("#conn-save").click();
  await until(() => q("#connect").hidden, "Connect to the single local model");
  await load("");
  check(!q("#start").disabled && q("#conn-line").innerText.includes("practice"), "Reconnect with saved settings");
  q("#conn-line button").click();
  check(q("#conn-route").value === "local" && q("#conn-service").value === "ollama" && q("#conn-model").value === "practice", "Edit a saved connection");

  await load(mock);
  q("#topic").value = "SQL";
  q("#background").value = "Beginner";
  q("#target5").click();
  q("#material-open").click();
  q("#material").value = "Window functions keep the rows.";
  q("#start").click();
  q("#stop").click(); // The mock ignores cancellation and delivers its reply anyway.
  await until(() => q("#thread-in .notice button"), "Cancelled opening should offer recovery");
  Array.from(q("#thread-in").querySelectorAll("button")).find(b => b.textContent === "Edit topic setup").click();
  check(q("#topic").value === "SQL" && q("#material").value.includes("keep the rows"), "Edit cancelled setup");
  await load(mock);
  check(q("#target5").checked && q("#background").value === "Beginner" && !q("#material-box").hidden, "Recover setup after reloading");
  q("#start").click();
  await until(() => !q("#answer").disabled && q(".map .row"), "First question");
  const thread = q("#thread");
  const conversationHeight = thread.clientHeight;
  const scroll = thread.scrollTop;
  const toggle = q("#map-toggle");
  toggle.focus();
  toggle.click();
  check(toggle.getAttribute("aria-expanded") === "true" && !q(".talk").getClientRects().length, "Phone map gets its own view");
  toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
  check(doc.activeElement === toggle && toggle.getAttribute("aria-expanded") === "false", "Return focus to map button");
  check(thread.clientHeight === conversationHeight && thread.scrollTop === scroll, "Restore conversation position");
  frame.width = 667; frame.height = 375;
  await until(() => frame.contentWindow.innerHeight === 375, "Landscape viewport");
  check(thread.clientHeight >= 100 && q("#send").getBoundingClientRect().bottom <= 375, "Question and send button fit in landscape");
  frame.width = 375; frame.height = 667;
  q("#answer").value = "An unsent SQL answer";
  q("#all-topics").click();
  check(!q("#topic").value && !q("#material").value, "Successful opening clears setup");
  check(q("#resume-topic").innerText === "Continue SQL" && q("#resume-topic").getBoundingClientRect().bottom < 667, "Continue visible on phone");
  q("#topic").value = "French";
  q("#start").click();
  await until(() => !q("#answer").disabled, "Second topic");
  check(!q("#answer").value, "New subject starts with an empty answer");
  q("#all-topics").click();
  await load(mock);
  openTopic("SQL");
  check(q("#answer").value === "An unsent SQL answer", "Return to the saved draft after reloading");
  q("#send").click();
  await until(() => !q("#answer").disabled, "Answer submission");
  q("#all-topics").click();
  openTopic("SQL");
  check(!q("#answer").value, "Submitted draft cleared");

  // An older saved topic with a level-4 goal, ready for spaced review.
  const storage = frame.contentWindow.localStorage;
  const topics = JSON.parse(storage.getItem("socratic-tutor.topics.v1"));
  const saved = Object.values(topics).find(t => t.topic === "SQL");
  saved.target = 4; saved.phase = "complete"; saved.updatedAt = Date.now() + 1000;
  saved.subskills.forEach(s => { s.level = 4; s.lastAt = Date.now() - 12 * 86400000; });
  storage.setItem("socratic-tutor.topics.v1", JSON.stringify(topics));
  await load(mock);
  check(/^Review [1-9][0-9]* due$/.test(q("#resume-due").textContent), "Resume shows due reviews");
  q("#resume-topic").click();
  check(q("#map-head .total").textContent === saved.subskills.length + " of " + saved.subskills.length + " skills at goal", "Completed topic shows the chosen goal");
  frame.width = 1280;
  await until(() => q("#map-body").getClientRects().length && q(".talk").getClientRects().length, "Desktop retains both panes");

  // Two fresh page instances share only an in-memory stand-in for the Mac.
  page = page.replace("<head>", '<head><meta name="tutor-storage" content="shared">');
  let rows = [], offline = false, failSave = false, calls = 0;
  window.hostRequest = async (route, opts) => {
    check(opts.headers["X-Tutor-Client"] === "shared", "Shared client identifies its requests");
    if (route === "/__tutor/cli") {
      calls++;
      check(JSON.parse(opts.body).cli === "codex", "Use the Mac model");
      const state = { subskills: [{id:"s1",name:"Partitions"}], focus:"s1" };
      const delta = "What is a partition?\n<<<STATE>>>\n" + JSON.stringify(state);
      return new Response(JSON.stringify({ delta }) + "\n" + JSON.stringify({done:true}) + "\n");
    }
    check(route === "/__tutor/topics", "Only expected shared routes");
    if (offline || (opts.body && failSave)) throw Error("Mac offline");
    if (!opts.body) return Response.json(rows);
    const change = JSON.parse(opts.body);
    const row = {version:"turn-" + calls, topic: change.topic};
    rows = [row];
    return Response.json(row);
  };
  const host = "window.fetch = parent.hostRequest;";
  await load(host);
  check(q("#connect").hidden && !q("#start").disabled, "Mac supplies the connection");
  q("#topic").value = "Shared lesson"; q("#start").click();
  await until(() => rows.length && q("#save").textContent.includes("Saved on your Mac"), "First device saves on Mac");
  await load(host);
  q("#resume-topic").click();
  check(q("#thread-in").innerText.includes("What is a partition?"), "Second page resumes the same question");
  const win = frame.contentWindow;
  const oldReply = q("#thread-in .msg.tutor");
  offline = true;
  win.dispatchEvent(new Event("focus"));
  await until(() => q("#talk-notice").textContent.includes("reach your Mac"), "Offline notice in lesson");
  check(!q("#answer").disabled && q("#send").disabled, "Can draft while offline");
  check(oldReply === q("#thread-in .msg.tutor"), "Poll preserves reply DOM");
  q("#answer").value = "My draft"; q("#answer").dispatchEvent(new Event("input"));
  check(win.localStorage.getItem("socratic-tutor.draft.answer." + rows[0].topic.id) === "My draft", "Draft saved during input");
  offline = false; win.dispatchEvent(new Event("online"));
  await until(() => !q("#send").disabled, "Automatically reconnect with a draft");
  rows[0].version = "elsewhere";
  rows[0].topic.log.push({r:"a", t:"A different question?"});
  q("#send").click();
  await until(() => q("#talk-notice").textContent.includes("moved on another device"), "Stale draft requires rereading");
  check(calls === 1 && q("#answer").value === "My draft" && q("#thread-in").innerText.includes("A different question?"), "Stale send keeps draft without spending a reply");
  failSave = true; q("#send").click();
  await until(() => q("#save").textContent.includes("Not saved"), "Save failure kept locally");
  check(!q("#answer").disabled, "Failed save permits typing");
  const lastReply = q("#thread-in").lastElementChild;
  failSave = false; win.dispatchEvent(new Event("online"));
  await until(() => q("#save").textContent.includes("Saved on your Mac"), "Automatic save retry");
  check(q("#thread-in").lastElementChild === lastReply && calls === 2, "Save retry keeps the thread and does not call the model");
  for (const [width,height] of [[375,667],[390,844]]) {
    frame.width = width; frame.height = height;
    await until(() => win.innerWidth === width, "Phone viewport resized");
    for (const theme of ["light","dark"]) {
      doc.documentElement.dataset.theme = theme;
      check(doc.documentElement.scrollWidth <= width, "No horizontal overflow in " + theme);
      check(q("#send").getBoundingClientRect().height >= 44 && q("#map-toggle").getBoundingClientRect().height >= 44, "Phone tap targets");
      check(parseFloat(win.getComputedStyle(q("#material")).fontSize) >= 16, "Phone material font");
      check(!q(".under").getClientRects().length, "Shared model footer hidden");
    }
  }
  const nativeMatch = win.matchMedia.bind(win);
  win.matchMedia = query => query === "(pointer: coarse)" ? {matches:true} : nativeMatch(query);
  q("#answer").value = "Two lines";
  check(q("#answer").dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",cancelable:true})), "Touch Return is a newline");
  q("#answer").value = "";
  q("#answer").blur();
  rows = [];
  frame.contentWindow.dispatchEvent(new Event("focus"));
  await until(() => !q("#home").hidden && q("#resume").hidden, "Remote deletion refreshes the open lesson");

}

function run() {
  const browser = process.argv[2] || process.env.CHROME_BIN;
  assert(browser, "Pass a Chromium executable or set CHROME_BIN");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-ui-"));
  try {
    const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8").replace(/<link\b[^>]*>/g, "");
    const mock = fs.readFileSync(path.join(__dirname, "../tools/claude_mock.js"), "utf8");
    const literal = value => JSON.stringify(value).replace(/</g, "\\u003c");
    const harness = `<!doctype html><meta http-equiv="Content-Security-Policy" content="connect-src 'none'; font-src 'none'">
      <iframe width="375" height="667"></iframe><output id="result">Pending</output>
      <script>(${exercise})(${literal(page)}, ${literal(mock)}).then(
        () => result.textContent = "Passed", e => result.textContent = e.stack || String(e));</script>`;
    const file = path.join(dir, "test.html");
    fs.writeFileSync(file, harness);
    const result = spawnSync(browser, ["--headless", "--disable-background-networking", "--disable-component-update",
      "--no-first-run", "--user-data-dir=" + path.join(dir, "profile"), "--virtual-time-budget=15000",
      "--dump-dom", pathToFileURL(file).href], { encoding: "utf8", timeout: 45000, maxBuffer: 4e6 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    const output = /<output id="result">([\s\S]*?)<\/output>/.exec(result.stdout);
    assert.equal(output && output[1], "Passed", output ? output[1] : "Missing browser output");
    console.log("All offline UI checks passed.");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
run();
