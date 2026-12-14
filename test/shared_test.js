// Exercise the optional private launcher using a temporary lesson directory and stand-in identity.
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const port = 4819, origin = "http://tutor.example.ts.net:8473";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-shared-"));
const child = spawn(process.execPath, ["serve.js", "--shared", "--subscriptions", "--no-open", "--port", String(port)], {
  cwd: path.join(__dirname, ".."), env: { ...process.env, TUTOR_DATA_DIR: dir, TUTOR_USER: "learner", TUTOR_ORIGIN: origin },
  stdio: ["ignore", "pipe", "inherit"]
});
const api = "/__tutor/topics";
const headers = { host: new URL(origin).host, origin, "X-Tutor-Client": "shared", "Tailscale-User-Login": "learner" };
function request(route, change, overrides = {}) {
  return new Promise((resolve, reject) => {
    const req = require("node:http").request({ hostname: "127.0.0.1", port, path: route,
      method: change ? "POST" : "GET", headers: { ...headers, ...overrides } }, res => {
      let body = "";
      res.setEncoding("utf8"); res.on("data", part => { body += part; });
      res.on("end", () => resolve({ status: res.statusCode, text: () => body, json: () => JSON.parse(body) }));
    });
    req.on("error", reject); req.end(change ? JSON.stringify(change) : undefined);
  });
}
async function run() {
  await Promise.race([once(child.stdout, "data"), once(child, "exit").then(() => { throw Error("Launcher failed"); })]);
  assert.equal((await request("/", null, { "Tailscale-User-Login": "" })).status, 403);
  assert.equal((await request(api, null, { host: "elsewhere.invalid" })).status, 403);
  assert.equal((await request(api, null, { "X-Tutor-Client": "" })).status, 403);
  assert.equal((await request(api, {}, { origin: "https://elsewhere.invalid" })).status, 403);
  assert.equal((await request("/__tutor/proxy")).status, 404);
  assert.equal((await request("/__tutor/cli", { cli: "other" })).status, 403);
  assert.match(await (await request("/")).text(), /name="tutor-storage" content="shared"/);
  const manifest = await request("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  for (const route of ["/icons/tutor-180.png", ...manifest.json().icons.map(icon => icon.src)]) {
    assert.equal((await request(route)).status, 200);
    assert.equal((await request(route, null, {"Tailscale-User-Login":""})).status, 403);
    assert.equal((await request(route, {})).status, 405);
  }
  assert.equal((await request("/icons/tutor-123.png")).status, 404);
  const topic = { id: "topic1", topic: "French", log: [{r:"u", t:"Practice please"}] };
  const change = {id: topic.id, previous: null, topic};
  const first = await (await request(api, change)).json();
  assert.ok(first.version);
  assert.deepEqual(await (await request(api)).json(), [first]);
  assert.deepEqual(await (await request(api, change)).json(), first);
  const edit = { ...change, previous: first.version, topic: { ...topic, topic: "Edited on Mac" } };
  const second = await (await request(api, edit)).json();
  const stale = { ...edit, topic: { ...topic, topic: "Edited on phone" } };
  const copy = await (await request(api, stale)).json();
  assert.match(copy.topic.topic, /Edited on phone.*recovered/);
  assert.deepEqual(copy.original, second);
  assert.equal((await (await request(api, stale)).json()).topic.id, copy.topic.id);
  assert.equal((await request(api, { ...edit, topic: null })).status, 409);
  assert.equal((await request(api, { ...edit, previous: second.version, topic: null })).status, 200);
  assert.equal((await (await request(api)).json()).length, 1);
  console.log("Private hosting and shared lesson checks passed.");
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => {
  child.kill(); fs.rmSync(dir, { recursive: true, force: true });
});
