// Sends a real Ollama model the tutor's own prompts and reports whether it kept the reply format and how it graded each answer.
// Usage: node tools/real_model_probe.js index.html http://localhost:11434 qwen2.5:7b [runs]
const fs = require("fs");
const html = fs.readFileSync(process.argv[2], "utf8");
new Function(/<script id="logic">([\s\S]*?)<\/script>/.exec(html)[1])();
const L = globalThis.TutorLogic, base = process.argv[3], model = process.argv[4], runs = Number(process.argv[5] || 3);
const t0 = Date.now();
let c = L.newCourse("Bayes' theorem", "I know basic probability. I have never used Bayes theorem on a real problem.", 4, t0);
c = L.commitTurn(c, L.openingMessage(c), "I will ask a few questions, one at a time, to see what you know.\n\nWhat do you think Bayes' theorem is used for?", { subskills: [{ id: "s1", name: "Purpose of Bayes' theorem" }, { id: "s2", name: "Prior and posterior probabilities" }, { id: "s3", name: "The formula" }, { id: "s4", name: "Applying it to an example" }], phase: "diagnostic", focus: "s1" }, t0).course;
c = L.commitTurn(c, "It updates the probability of a hypothesis after you see evidence: you start with a prior and end with a posterior.", "Why can you not simply read P(hypothesis given evidence) off P(evidence given hypothesis)?", { checked: [{ id: "s1", result: "pass" }], focus: "s2" }, t0).course;
const ANSWERS = { wrong: "Because P(evidence given hypothesis) is the same number as P(hypothesis given evidence), so you can just swap them. If a test is 99% accurate and you test positive, you have a 99% chance of having the disease.", right: "Because they condition on different things. P(positive given disease) can be 99% while P(disease given positive) is tiny if the disease is rare, since most positives then come from the many healthy people. You need the base rate to convert one into the other.", idk: "I don\u2019t know." };
const wrong = ANSWERS[process.env.ANSWER || "wrong"];
const VERDICT = "\n(Reply in this order. Line 1, which the learner never sees: `VERDICT: correct`, `VERDICT: partly`, `VERDICT: wrong`, or `VERDICT: none` if the learner's latest message was not an answer. Judge strictly. Then your message. After `wrong` or `partly`: no praise, and do not explain or give the answer; ask exactly one narrower question that exposes the mistake. Your message must end with one question and contain no other question.)";
const TEMP = Number(process.env.TEMP || 0.4);
async function ask(msgs) {
  const r = await fetch(base + "/api/chat", { method: "POST", body: JSON.stringify({ model, messages: msgs, stream: false, options: { num_ctx: 8192, temperature: TEMP } }) });
  return (await r.json()).message.content;
}
async function run(label, course, answer) {
  const r = await fetch(base + "/api/chat", { method: "POST", body: JSON.stringify({ model, messages: L.buildInput(course, answer, Date.now(), { verdict: true }), stream: false, options: { num_ctx: 8192, temperature: TEMP } }) });
  const j = await r.json(), out = j.message.content, parts = L.splitReply(out), raw = L.parseTail(parts.tail), st = L.applyVerdict(course, raw, parts.verdict);
  const praise = /^(great|good|excellent|nice|that'?s (a )?(good|great)|well done)/i.test(parts.say);
  console.log("[" + label + "] verdict=" + parts.verdict + " state=" + (raw ? "yes" : "MISSING") + " msgMarker=" + out.includes(L.MSG) + " praise=" + praise + " questions=" + (parts.say.match(/\?/g) || []).length + " tokens=" + j.eval_count + " model=" + JSON.stringify(raw && { checked: raw.checked, levels: raw.levels, phase: raw.phase }) + " kept=" + JSON.stringify(st && { checked: st.checked, levels: st.levels, phase: st.phase }) + " latex=" + /\\\(|\\\[/.test(out) + (parts.say ? "" : " EMPTY MESSAGE"));
  return { parts, raw, out };
}
(async () => {
  let n = 0, noState = 0, noSay = 0;
  const tally = r => { n++; if (!r.raw) noState++; if (!r.parts.say) noSay++; return r; };
  // opening turn: does it return the map, state first?
  const fresh = L.newCourse("Bayes' theorem", "I know basic probability.", 4, t0);
  for (let i = 0; i < 2; i++) { const r = tally(await run("opening #" + (i + 1), fresh, L.openingMessage(fresh))); console.log("   subskills=" + (r.raw && r.raw.subskills ? r.raw.subskills.length : 0) + " | " + r.parts.say.replace(/\n+/g, " / ").slice(0, 200)); }
  // diagnostic has run its five questions
  let d = c;
  for (let i = 0; i < 3; i++) d = L.commitTurn(d, "an answer", "Next diagnostic question?", {}, t0).course;
  for (let i = 0; i < 2; i++) { const r = tally(await run("close-out #" + (i + 1), d, ANSWERS.right)); console.log("   " + r.parts.say.replace(/\n+/g, " / ").slice(0, 200)); }
  // teaching
  c = L.commitTurn(c, "ok", "Placed. We start with priors.", { phase: "teaching", levels: { s1: 2, s2: 1 }, focus: "s2" }, t0).course;
  c.log.splice(-2, 2); c.turn -= 1;
  for (const kind of ["wrong", "right", "idk"]) for (let i = 0; i < runs; i++) { const r = tally(await run(kind + " #" + (i + 1), c, ANSWERS[kind])); if (i === 0) console.log("   " + r.parts.say.replace(/\n+/g, " / ").slice(0, 220)); }
  console.log("replies: " + n + "; state missing: " + noState + "; empty message: " + noSay);
})();
