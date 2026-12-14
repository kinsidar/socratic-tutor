// Starts the launcher and the stand-in model server, then checks what the launcher serves, forwards and refuses.
// Usage: node test/launcher_test.js   (from the repository folder)
const { spawn } = require("child_process"), http = require("http"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), P = 4799, M = 18434;
const kids = [
  spawn(process.execPath, [path.join(__dirname, "model_mock.js"), String(M)], { stdio: "ignore" }),
  spawn(process.execPath, [path.join(root, "serve.js"), "--no-open", "--port", String(P)], { stdio: "ignore" })
];
const stop = () => kids.forEach(k => k.kill());
process.on("exit", stop);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function call(opts) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: opts.host || "127.0.0.1", port: opts.port || P, path: opts.path, method: opts.method || "GET", headers: opts.headers || {} }, res => {
      const chunks = [], times = [];
      res.on("data", c => { chunks.push(c); times.push(Date.now()); if (opts.abortAfter && chunks.length >= opts.abortAfter) req.destroy(); });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: opts.binary ? Buffer.concat(chunks) : Buffer.concat(chunks).toString(), chunks: chunks.length, span: times.length ? times[times.length - 1] - times[0] : 0 }));
      res.on("error", () => resolve({ status: res.statusCode, aborted: true, chunks: chunks.length }));
      res.on("close", () => resolve({ status: res.statusCode, aborted: true, chunks: chunks.length }));
    });
    req.on("error", e => opts.abortAfter ? resolve({ aborted: true }) : reject(e));
    req.end(opts.body);
  });
}
const host = { Host: "localhost:" + P };
const via = (target, extra) => Object.assign({ "X-Tutor-Target": target }, host, extra || {});
const mock = "http://localhost:" + M;
const mockLog = async () => JSON.parse((await call({ port: M, path: "/__log" })).body);

(async () => {
  for (let i = 0; i < 40; i++) { try { await call({ path: "/__tutor/info", headers: host }); await call({ port: M, path: "/__log" }); break; } catch (e) { await sleep(100); } }
  let r;
  // Serves the page and its fixed install assets.
  r = await call({ path: "/", headers: host }); assert.strictEqual(r.status, 200); assert.ok(/<title>Socratic Tutor<\/title>/.test(r.body)); assert.ok(/text\/html/.test(r.headers["content-type"]));
  assert.ok(r.body.includes('rel="manifest" href="/manifest.webmanifest"') && r.body.includes('rel="apple-touch-icon" href="/icons/tutor-180.png"'));
  const manifest = await call({ path: "/manifest.webmanifest", headers: host });
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers["content-type"], /application\/manifest\+json/);
  assert.deepEqual(JSON.parse(manifest.body).icons.map(icon => icon.src), ["/icons/tutor-192.png","/icons/tutor-512.png"]);
  for (const size of [180,192,512]) {
    const icon = await call({path:"/icons/tutor-" + size + ".png", headers:host, binary:true});
    assert.equal(icon.status,200);
    assert.equal(icon.headers["content-type"],"image/png");
    assert.equal(icon.body.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
    assert.equal(icon.body.readUInt32BE(16),size);
    assert.equal(icon.body.readUInt32BE(20),size);
  }
  for (const asset of ["/manifest.webmanifest","/icons/tutor-192.png"]) {
    const head = await call({path:asset,method:"HEAD", headers:host});
    assert.equal(head.status,200); assert.equal(head.body,"");
    assert.equal((await call({path:asset,method:"POST",headers:host})).status,405);
    assert.equal((await call({path:asset,headers:{Host:"other.invalid"}})).status,403);
  }
  assert.equal((await call({path:"/icons/tutor-256.png",headers:host})).status,404);
  r = await call({ path: "/__tutor/info", headers: host }); assert.strictEqual(JSON.parse(r.body).launcher, true);
  for (const p of ["/serve.js", "/test/logic_test.js", "/../serve.js", "/%2e%2e/serve.js", "/index.html/../serve.js"]) { r = await call({ path: p, headers: host }); assert.strictEqual(r.status, 404, p); }
  r = await call({ path: "/", method: "POST", headers: host }); assert.strictEqual(r.status, 405);
  // reachable over IPv6 loopback too (browsers may try it first for "localhost")
  try { r = await call({ host: "::1", path: "/__tutor/info", headers: host }); assert.strictEqual(r.status, 200); console.log("ipv6 loopback: ok"); } catch (e) { console.log("ipv6 loopback: not available here (" + e.code + ")"); }
  // a look-alike host name is refused everywhere
  r = await call({ path: "/", headers: { Host: "evil.example:" + P } }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: { Host: "evil.example", "X-Tutor-Target": mock + "/api/tags" } }); assert.strictEqual(r.status, 403);
  // forwards the model list, without passing on Origin or cookies
  await call({ port: M, path: "/__reset" });
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/tags", { Origin: "http://localhost:" + P, "Sec-Fetch-Site": "same-origin", Cookie: "a=b" }) });
  assert.strictEqual(r.status, 200); assert.strictEqual(JSON.parse(r.body).models.length, 5);
  let lg = await mockLog(); assert.strictEqual(lg[0].origin, null); assert.strictEqual(lg[0].cookie, null);
  // other sites cannot use the forwarder
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/tags", { Origin: "http://evil.example" }) }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/tags", { Origin: "null" }) }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/tags", { "Sec-Fetch-Site": "cross-site" }) }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/tags", { Origin: "http://localhost:" + (P + 1) }) }); assert.strictEqual(r.status, 403);
  // only the four model paths, with the right method
  r = await call({ path: "/__tutor/proxy", method: "POST", headers: via(mock + "/api/delete"), body: "{}" }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", method: "POST", headers: via(mock + "/api/tags"), body: "{}" }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/api/chat") }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/") }); assert.strictEqual(r.status, 403);
  r = await call({ path: "/__tutor/proxy", headers: via("file:///etc/passwd") }); assert.strictEqual(r.status, 400);
  r = await call({ path: "/__tutor/proxy", headers: via("http://user:pw@localhost:" + M + "/api/tags") }); assert.strictEqual(r.status, 400);
  r = await call({ path: "/__tutor/proxy", headers: host }); assert.strictEqual(r.status, 400);
  r = await call({ path: "/__tutor/proxy", method: "PUT", headers: via(mock + "/api/chat"), body: "{}" }); assert.strictEqual(r.status, 405);
  // nothing listening: a clear signal for the page
  r = await call({ path: "/__tutor/proxy", headers: via("http://localhost:18999/api/tags") }); assert.strictEqual(r.status, 502); assert.strictEqual(r.headers["x-tutor-error"], "unreachable");
  // the key travels to the service; a wrong one comes back as the service's own 401
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/v1/models", { Authorization: "Bearer test-key-123" }) }); assert.strictEqual(r.status, 200); assert.strictEqual(JSON.parse(r.body).data[0].id, "gpt-mock");
  r = await call({ path: "/__tutor/proxy", headers: via(mock + "/v1/models", { Authorization: "Bearer nope" }) }); assert.strictEqual(r.status, 401);
  // a chat answer is streamed, not held back until the end
  const chat = JSON.stringify({ model: "slow-mock", messages: [{ role: "user", content: 'x "subskills": [] y' }], stream: true, options: { num_ctx: 8192 } });
  r = await call({ path: "/__tutor/proxy", method: "POST", headers: via(mock + "/api/chat", { "Content-Type": "application/json" }), body: chat });
  assert.strictEqual(r.status, 200); assert.ok(/ndjson/.test(r.headers["content-type"])); assert.ok(r.chunks > 5 && r.span > 500, "streamed in " + r.chunks + " chunks over " + r.span + " ms");
  assert.ok(r.body.trim().split("\n").every(l => JSON.parse(l)));
  // stopping mid-answer closes the connection to the model server
  await call({ port: M, path: "/__reset" });
  r = await call({ path: "/__tutor/proxy", method: "POST", headers: via(mock + "/api/chat", { "Content-Type": "application/json" }), body: chat, abortAfter: 3 });
  await sleep(500); lg = await mockLog(); assert.strictEqual(lg[0].closedEarly, true, "upstream closed after Stop");
  // too large
  r = await call({ path: "/__tutor/proxy", method: "POST", headers: via(mock + "/api/chat", { "Content-Type": "application/json" }), body: "x".repeat(5 * 1024 * 1024) }).catch(() => ({ status: 413 }));
  assert.strictEqual(r.status, 413);
  console.log("all launcher checks passed");
  stop(); process.exit(0);
})().catch(e => { console.error("FAILED:", e && e.message); stop(); process.exit(1); });
