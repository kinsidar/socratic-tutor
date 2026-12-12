// A stand-in for claude, codex and agy: records how it was started, then prints what the real app would.
// Started by bridge_test.js through small shell wrappers:  node fake_cli.js <log file> <cli> <the app's arguments...>
const fs = require("fs");
const [logFile, cli, ...argv] = process.argv.slice(2);
const KEYS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = o => process.stdout.write(JSON.stringify(o) + "\n");
const note = extra => fs.appendFileSync(logFile, JSON.stringify(Object.assign({ cli, argv, cwd: process.cwd(), files: fs.readdirSync(process.cwd()), pid: process.pid,
  env: Object.fromEntries(KEYS.map(k => [k, process.env[k] || null])) }, extra)) + "\n");
const readStdin = () => new Promise(r => { let s = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", d => s += d); process.stdin.on("end", () => r(s)); process.stdin.on("error", () => r(s)); });

(async () => {
  if (cli === "agy" && argv[0] === "models") return process.stdout.write("gemini-x\tGemini X\nbad name!\tBad\nclaude-y-high\tClaude Y\n\n");
  if (cli === "agy" && argv[0] === "conversations") return note({});
  const stdin = await readStdin();
  const at = argv.indexOf(cli === "codex" ? "-m" : "--model"), model = at >= 0 ? argv[at + 1] : "";
  note({ stdin, model });
  if (model === "authfail") { process.stderr.write("Not logged in · Please run /login\n"); process.exit(1); }
  if (model === "crash") { process.stderr.write("boom: something broke\n"); process.exit(2); }
  if (model === "silent") return;
  if (cli === "claude") {
    out({ type: "system", subtype: "init", tools: [], mcp_servers: [] });
    if (model === "limit") { out({ type: "result", subtype: "success", is_error: true, result: "Claude usage limit reached. Your limit will reset at 3pm." }); process.exit(1); }
    if (model === "nostream") return out({ type: "result", subtype: "success", is_error: false, result: "Whole reply" });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello " } } });
    await sleep(model === "slow" ? 60000 : 200);
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hidden" } } });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "world" } } });
    out({ type: "result", subtype: "success", is_error: false, result: "Hello world" });
  } else if (cli === "codex") {
    process.stderr.write("warning: approval requests are rejected in exec mode\n");
    out({ type: "thread.started", thread_id: "t1" }); out({ type: "turn.started" });
    if (model === "limit") { out({ type: "error", message: "You've hit your usage limit. Try again later." }); out({ type: "turn.failed", error: { message: "usage limit" } }); process.exit(1); }
    out({ type: "item.completed", item: { type: "reasoning", text: "thinking it over" } });
    out({ type: "item.completed", item: { type: "agent_message", text: "Working on it", phase: "commentary" } });
    out({ type: "item.completed", item: { type: "agent_message", text: "Codex says hi", phase: "final_answer" } });
    out({ type: "turn.completed" });
  } else {
    out({ event: "init", conversation_id: "11111111-2222-3333-4444-555555555555", init: { tools: [] } });
    out({ event: "step_update", step_update: { step_type: "tool_call", state: "ACTIVE", text_delta: "not for the learner" } });
    out({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: "Agy " } });
    await sleep(model === "slow" ? 60000 : 150);
    out({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: "reply" } });
    out({ event: "result", result: { status: "SUCCESS", response: "Agy reply" } });
  }
})();
