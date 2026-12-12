// Stand-in model server for tests: speaks Ollama's native API and the OpenAI chat format.
// Sends no CORS headers, like a default Ollama. Usage: node model_mock.js [port]
const http = require("http");
const PORT = Number(process.argv[2] || 18434);
const KEY = "Bearer test-key-123";
const log = [];

const MAP = { subskills: [{ id: "s1", name: "Partitions" }, { id: "s2", name: "Frame clauses" }, { id: "s3", name: "Ranking functions" }, { id: "s4", name: "Running totals" }], phase: "diagnostic", focus: "s1", covered: "Diagnostic started." };
const STEP = { checked: [{ id: "s1", result: "pass", unprompted: true }], levels: { s1: 2 }, phase: "teaching", focus: "s2", covered: "Diagnostic done; s1 placed at 2." };

function reply(model, body) {
  const text = JSON.stringify(body.messages || []);
  const first = /\\"subskills\\": \[\]/.test(text);
  const state = first ? MAP : STEP;
  const say = first ? "I will ask a few questions, one at a time, to see what you know.\n\nWhat does `PARTITION BY` do in a window function?"
                    : "Not quite complete. What happens to the frame when you add `ORDER BY`?";
  // A model that follows the connected-model format: graded first, then verdict, state, message. It cheers, repeats {} and writes LaTeX, as small models do.
  if (/^strict-tutor/.test(model)) {
    if (/Your only job here is to grade one answer/.test(text)) return JSON.stringify({ why: "test", verdict: /swap them/.test(text) ? "wrong" : "correct" });
    if (first) return "VERDICT: none\n<<<STATE>>>\n" + JSON.stringify(MAP) + "\n<<<MESSAGE>>>\n" + say;
    const v = (/`VERDICT: (\w+)`\. Write exactly/.exec(text) || [])[1] || "unset";
    return "VERDICT: " + v + "\n<<<STATE>>>\n{}\n" + JSON.stringify({ checked: [{ id: "s1", result: "pass" }], levels: { s1: 5 }, phase: "teaching" }) +
      "\n<<<MESSAGE>>>\nGreat try! What happens to the frame when you add \\( \\text{ORDER BY} \\)?";
  }
  const wantsJson = body.format === "json" || !!body.response_format || /Reply with ONLY one JSON object/.test(text);
  if (wantsJson) return /^nomap/.test(model) ? "{}" : JSON.stringify(state);   // the state-only repair request
  if (/^weak/.test(model)) return say;                               // forgets the state block
  if (/^thinker/.test(model)) return "<think>The learner is new.\nLet me plan {\"phase\":\"x\"}.</think>\n\n" + say + "\n\n```json\n" + JSON.stringify(state) + "\n```";
  if (/^nomap/.test(model)) return say + "\n<<<STATE>>>\n{}";         // never returns a skill map, even when asked again
  return say + "\n<<<STATE>>>\n" + JSON.stringify(state);
}
function pieces(s) { const out = []; for (let i = 0; i < s.length; i += 12) out.push(s.slice(i, i + 12)); return out; }
function readBody(req) { return new Promise(r => { let b = ""; req.on("data", c => b += c); req.on("end", () => r(b)); }); }
function json(res, status, obj) { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); }

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const entry = { method: req.method, path: url.pathname, origin: req.headers.origin || null, auth: req.headers.authorization || null, cookie: req.headers.cookie || null, closedEarly: false };
  if (url.pathname === "/__log") return json(res, 200, log);
  if (url.pathname === "/__reset") { log.length = 0; return json(res, 200, {}); }
  log.push(entry);
  // A default Ollama refuses origins it does not know.
  if (req.headers.origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin)) { res.writeHead(403); return res.end(); }

  if (req.method === "GET" && url.pathname === "/api/tags") {
    if (url.searchParams.get("empty") != null || PORT === 18435) return json(res, 200, { models: [] });
    return json(res, 200, { models: ["mock-tutor:latest", "weak-model:1b", "thinker:7b", "nomap:1b", "strict-tutor:latest"].map(name => ({ name })) });
  }
  if (req.method === "GET" && url.pathname === "/v1/models") {
    if (req.headers.authorization !== KEY) return json(res, 401, { error: { message: "Incorrect API key" } });
    return json(res, 200, { data: [{ id: "gpt-mock" }, { id: "strict-no-json" }, { id: "weak-model" }] });
  }
  if (req.method === "POST" && (url.pathname === "/api/chat" || url.pathname === "/v1/chat/completions")) {
    const openai = url.pathname !== "/api/chat";
    let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { error: "bad json" }); }
    entry.model = body.model; entry.format = body.format || (body.response_format && body.response_format.type) || null;
    entry.num_ctx = body.options && body.options.num_ctx; entry.stream = body.stream; entry.messages = (body.messages || []).length;
    if (openai && req.headers.authorization !== KEY) return json(res, 401, { error: { message: "Incorrect API key" } });
    if (body.model === "missing" || /^missing/.test(body.model)) return json(res, 404, { error: "model '" + body.model + "' not found" });
    if (openai && body.model === "strict-no-json" && body.response_format) return json(res, 400, { error: { message: "response_format is not supported" } });
    const model = openai && body.model === "strict-no-json" ? "weak" : body.model;
    const parts = pieces(reply(model, body));
    res.writeHead(200, { "Content-Type": openai ? "text/event-stream" : "application/x-ndjson" });
    res.on("close", () => { if (!res.writableEnded) entry.closedEarly = true; });
    const slow = /slow/.test(body.model) ? 150 : 15;
    if (openai) res.write(": keep-alive\n\n");
    for (const p of parts) {
      if (res.destroyed) return;
      res.write(openai ? "data: " + JSON.stringify({ choices: [{ delta: { content: p } }] }) + "\n\n" : JSON.stringify({ message: { role: "assistant", content: p }, done: false }) + "\n");
      await new Promise(r => setTimeout(r, slow));
    }
    if (openai) res.end("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n");
    else res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop" }) + "\n");
    return;
  }
  json(res, 404, { error: "not found" });
}).listen(PORT, "127.0.0.1", () => console.log("model mock on " + PORT));
