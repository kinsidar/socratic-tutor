// Runs the page's pure logic block under node and checks the turn protocol.
const fs = require("fs"), assert = require("assert");
const html = fs.readFileSync(process.argv[2], "utf8");
const m = /<script id="logic">([\s\S]*?)<\/script>/.exec(html);
assert(m, "logic block found");
new Function(m[1])();
const L = globalThis.TutorLogic;
// also make sure the UI script parses
const ui = html.split("<script>")[1].split("</script>")[0];
new Function(ui); // syntax check only (not executed)

// 1. streaming split hides a partial marker
assert.deepStrictEqual(L.splitReply("What is 2+2?\n<<<STA"), { say: "What is 2+2?", tail: null, verdict: null });
assert.deepStrictEqual(L.splitReply("Compare a < b"), { say: "Compare a < b", tail: null, verdict: null });
assert.deepStrictEqual(L.splitReply("Compare a <"), { say: "Compare a", tail: null, verdict: null }); // a trailing "<" is hidden only while streaming
let r = L.splitReply('Hi.\n\nQ?\n<<<STATE>>>\n{"phase":"teaching"}');
assert.strictEqual(r.say, "Hi.\n\nQ?");
assert.deepStrictEqual(L.parseTail(r.tail), { phase: "teaching" });
// fenced state block
r = L.splitReply('Q?\n```json\n<<<STATE>>>\n{"focus":"s1"}\n```');
assert.strictEqual(r.say, "Q?");
assert.deepStrictEqual(L.parseTail(r.tail), { focus: "s1" });
// code fence in the message itself is kept
r = L.splitReply('Predict:\n```py\nprint(1)\n```\nWhat prints?\n<<<STATE>>>\n{}');
assert.strictEqual(r.say, 'Predict:\n```py\nprint(1)\n```\nWhat prints?');
assert.deepStrictEqual(L.parseTail(r.tail), {});
assert.strictEqual(L.parseTail("not json"), null);
assert.strictEqual(L.parseTail(null), null);

// 2. first turn creates the map
const t0 = 1_800_000_000_000;
let c = L.newCourse("SQL window functions", "some SQL", 4, t0);
let out = L.commitTurn(c, L.openingMessage(c), "First question?", { subskills: [{ id: "s1", name: "Partitions" }, { id: "s2", name: "Frames" }, { id: "s1", name: "dupe" }, { name: "no id" }], phase: "diagnostic", focus: "s1" }, t0);
assert.strictEqual(c.subskills.length, 0, "original untouched");
c = out.course;
assert.deepStrictEqual(c.subskills.map(s => s.id), ["s1", "s2"]);
assert.strictEqual(c.turn, 1); assert.strictEqual(c.log.length, 2); assert.strictEqual(c.focus, "s1");

// 3. later subskills are ignored, levels clamp, changes reported, passes reset on change
out = L.commitTurn(c, "ans", "Next?", { subskills: [{ id: "x", name: "nope" }], levels: { s1: 3, s2: 9, zz: 2 }, phase: "teaching", checked: [{ id: "s1", result: "pass" }, { id: "s2", result: "bogus" }], note: "Confuses ROWS and RANGE", covered: "Diagnostic done" }, t0 + 1000);
c = out.course;
assert.strictEqual(c.subskills.length, 2);
assert.deepStrictEqual(out.changes, { s1: { from: 0, to: 3 }, s2: { from: 0, to: 5 } });
assert.strictEqual(c.subskills[0].passes, 0); assert.deepStrictEqual(c.subskills[0].recent, ["p"]);
assert.strictEqual(c.phase, "teaching"); assert.deepStrictEqual(c.notes, ["Confuses ROWS and RANGE"]);
out = L.commitTurn(c, "ans2", "Q3?", { checked: [{ id: "s1", result: "pass" }, { id: "s1", result: "partial" }], phase: "nonsense", focus: "nope" }, t0 + 2000);
c = out.course;
assert.strictEqual(c.subskills[0].passes, 1); assert.deepStrictEqual(c.subskills[0].recent, ["p", "p", "h"]);
assert.strictEqual(c.phase, "teaching"); assert.strictEqual(c.focus, "s1"); assert.deepStrictEqual(out.changes, {});
// garbage update is harmless
out = L.commitTurn(c, "a", "q", null, t0 + 3000); assert.strictEqual(out.course.turn, 4);
out = L.commitTurn(c, "a", "q", { levels: "x", checked: "y", subskills: 3 }, t0 + 3000); assert.strictEqual(out.course.turn, 4);

// 4. spaced review: level 3 comes due after 2 days, level 5 after 10
const DAY = 864e5;
assert.strictEqual(L.reviewDue(c.subskills[0], t0 + 1 * DAY), false);
assert.strictEqual(L.reviewDue(c.subskills[0], t0 + 3 * DAY), true);
assert.strictEqual(L.reviewDue(c.subskills[1], t0 + 9 * DAY), false);
assert.strictEqual(L.reviewDue(c.subskills[1], t0 + 11 * DAY), true);
assert.strictEqual(L.overall(c), 80);

// 5. input for Claude starts and ends on a user turn, carries rules + state
const input = L.buildInput(c, "my answer", t0 + 3 * DAY);
assert.strictEqual(input[0].role, "user"); assert.strictEqual(input[input.length - 1].role, "user");
assert(input[0].content.includes("OUTPUT FORMAT") && input[0].content.includes('"review_due": true'));
assert(input[input.length - 1].content.startsWith("my answer"));
assert(input.every(t => t.content.length > 0));
const bytes = Buffer.byteLength(input.map(t => t.content).join(""));
assert(bytes < 60000, "prompt stays small: " + bytes);

// 6. storage round trip and size cap
let big = L.clone(c);
for (let i = 0; i < 200; i++) big.log.push({ r: "u", t: "x".repeat(4000), at: 1 }, { r: "a", t: "y".repeat(4000), at: 1 });
const ser = L.serialize(big);
assert(JSON.stringify(ser).length <= 170000 && ser.log.length >= 4);
assert.deepStrictEqual(L.normalize(JSON.parse(JSON.stringify(c))), c);
assert.strictEqual(L.normalize({ id: "bad id!", topic: "x" }), null);
assert.strictEqual(L.normalize({ foo: 1 }), null);
assert(L.exportState(c).startsWith("resume from:\nTopic: SQL window functions"));
// 8. weaker models: near-miss markers, a bare trailing state object, inline reasoning, and the repair request
r = L.splitReply('Q one?\n<<STATE>>\n{"focus":"s1"}');
assert.strictEqual(r.say, "Q one?"); assert.deepStrictEqual(L.parseTail(r.tail), { focus: "s1" });
r = L.splitReply('Q two?\n\n```json\n{"phase":"teaching","levels":{"s1":3}}\n```');
assert.strictEqual(r.say, "Q two?"); assert.deepStrictEqual(L.parseTail(r.tail), { phase: "teaching", levels: { s1: 3 } });
r = L.splitReply('Q three?\n\n**State update:**\n{"checked":[{"id":"s1","result":"pass"}],"covered":"x {y} z"}');
assert.strictEqual(r.say, "Q three?"); assert.strictEqual(L.parseTail(r.tail).covered, "x {y} z");
// a message that merely ends with unrelated JSON is left alone
r = L.splitReply('What does this parse to?\n```json\n{"a":{"b":1}}\n```');
assert.strictEqual(r.tail, null); assert.ok(r.say.endsWith("```"));
r = L.splitReply('What is wrong with {"a": 1,}');
assert.strictEqual(r.tail, null);
assert.strictEqual(L.stripThink("<think>hmm\nlet me see</think>\n\nReal answer"), "Real answer");
assert.strictEqual(L.stripThink("<think>still thinking"), "");
assert.strictEqual(L.stripThink("Plain <b>text</b>"), "Plain <b>text</b>");
const fresh = L.newCourse("Topic", "", 4, t0);
assert.strictEqual(L.needsRepair(fresh, null), true);
assert.strictEqual(L.needsRepair(fresh, {}), true);
assert.strictEqual(L.needsRepair(fresh, { subskills: [{ id: "s1", name: "A" }] }), false);
assert.strictEqual(L.needsRepair(c, {}), false);
assert.strictEqual(L.needsRepair(c, null), true);
const req = L.buildStateRequest(c, "my answer", "Tutor reply?", t0);
assert.strictEqual(req.length, 1); assert.strictEqual(req[0].role, "user");
assert.ok(req[0].content.includes('"subskills"') && req[0].content.includes("my answer") && req[0].content.includes("Tutor reply?") && req[0].content.includes("APP STATE"));
assert.ok(L.RULES.includes('- "covered": a running summary'), "rules still carry the field list");

// 9. the closing reminder fits the moment, and the two state updates combine without losing fields
let rm = L.buildInput(fresh, "Teach me", t0).pop().content;
assert.ok(/start of the topic/.test(rm) && /must list "subskills"/.test(rm), "start reminder asks for the map");
rm = L.buildInput(c, "an answer", t0).pop().content;
assert.ok(/one question per message/.test(rm) && /Do not repeat the subskills list/.test(rm) && !/diagnostic/.test(rm), "teaching reminder");
const diag = L.commitTurn(fresh, "Teach me", "Q1?", { subskills: [{ id: "s1", name: "A" }], phase: "diagnostic" }, t0).course;
rm = L.buildInput(diag, "ans", t0).pop().content;
assert.ok(/have asked 1 of its 3-5 questions/.test(rm) && /teach nothing/.test(rm), "diagnostic reminder counts questions");
assert.ok(rm.includes(L.MARK));
assert.deepStrictEqual(L.mergeUpdates({ subskills: [], phase: "diagnostic", focus: null, covered: "kept", note: "" }, { subskills: [{ id: "s1", name: "A" }], covered: "", focus: "s1", phase: "teaching" }),
  { subskills: [{ id: "s1", name: "A" }], focus: "s1", phase: "diagnostic", covered: "kept" });
assert.deepStrictEqual(L.mergeUpdates(null, { phase: "teaching" }), { phase: "teaching" });
assert.deepStrictEqual(L.mergeUpdates({ phase: "teaching" }, null), { phase: "teaching" });
assert.strictEqual(L.mergeUpdates(null, null), null);
assert.deepStrictEqual(L.mergeUpdates({ subskills: [{ nope: 1 }], checked: [{ id: "s1", result: "pass" }] }, { subskills: [{ id: "s1", name: "A" }], checked: [{ id: "s1", result: "fail" }] }),
  { subskills: [{ id: "s1", name: "A" }], checked: [{ id: "s1", result: "pass" }] });
// 10. connected models: verdict, state, then message. The line and the state are hidden, and the record is held to the verdict
r = L.splitReply('VERDICT: wrong\n<<<STATE>>>\n{"checked":[{"id":"s1","result":"pass"}]}\n<<<MESSAGE>>>\nWhy would that be?');
assert.strictEqual(r.verdict, "wrong"); assert.strictEqual(r.say, "Why would that be?");
assert.deepStrictEqual(L.parseTail(r.tail), { checked: [{ id: "s1", result: "pass" }] });
// while it streams: nothing is shown until the message starts
for (const part of ["V", "VERD", "VERDICT: wr", "VERDICT: wrong", "VERDICT: wrong\n<<<STA", "VERDICT: wrong\n<<<STATE>>>\n{\"che", 'VERDICT: wrong\n<<<STATE>>>\n{"focus":"s1"}', 'VERDICT: wrong\n<<<STATE>>>\n{"focus":"s1"}\n<<<MESS', 'VERDICT: wrong\n<<<STATE>>>\n{"focus":"s1"}\n<<<MESSAGE>>>'])
  assert.strictEqual(L.splitReply(part).say, "", "hidden while arriving: " + JSON.stringify(part));
assert.strictEqual(L.splitReply('VERDICT: wrong\n<<<STATE>>>\n{"focus":"s1"}\n<<<MESSAGE>>>\nWhy').say, "Why");
// the message marker left out: the message is what follows the object
r = L.splitReply('VERDICT: partly\n<<<STATE>>>\n```json\n{"focus":"s2","covered":"a {b} c"}\n```\nWhat about the base rate?');
assert.strictEqual(r.say, "What about the base rate?"); assert.deepStrictEqual(L.parseTail(r.tail), { focus: "s2", covered: "a {b} c" }); assert.strictEqual(r.verdict, "partly");
// an empty object and then the real one
r = L.splitReply('VERDICT: wrong\n<<<STATE>>>\n{}\n{\n "checked": [{"id":"s1","result":"fail"}]\n}\n<<<MESSAGE>>>\nTry again?');
assert.deepStrictEqual(L.parseTail(r.tail), { checked: [{ id: "s1", result: "fail" }] }); assert.strictEqual(r.say, "Try again?");
// the old order still reads, with or without a verdict line
r = L.splitReply('VERDICT: correct\nNext question?\n<<<STATE>>>\n{"focus":"s2"}');
assert.strictEqual(r.say, "Next question?"); assert.strictEqual(r.verdict, "correct"); assert.deepStrictEqual(L.parseTail(r.tail), { focus: "s2" });
assert.strictEqual(L.splitReply("**VERDICT:** Partially correct.\n\nNext?").verdict, "partly");
assert.strictEqual(L.splitReply("VERDICT: banana\nHm?").verdict, null); assert.strictEqual(L.splitReply("VERDICT: banana\nHm?").say, "Hm?");
assert.strictEqual(L.splitReply("Very good question to ask.").say, "Very good question to ask.");
assert.strictEqual(L.splitReply("Verdicts in law are final. Why?").verdict, null);
// prompts: connected models get the three-part format, Claude keeps its own
let strictIn = L.buildInput(c, "an answer", t0, { verdict: true }), plainIn = L.buildInput(c, "an answer", t0);
rm = strictIn[strictIn.length - 1].content;
assert.ok(rm.indexOf("VERDICT") < rm.indexOf(L.MARK) && rm.indexOf(L.MARK) < rm.indexOf(L.MSG), "strict reminder: verdict, state, message");
assert.ok(/"checked" must agree/.test(rm) && /"I don't know" is `wrong`/.test(rm) && /One question only/.test(rm) && /A false claim is `wrong`/.test(rm));
assert.ok(strictIn[0].content.includes("Three parts, in this order") && strictIn[0].content.includes(L.MSG) && strictIn[0].content.includes('- "covered"'));
assert.ok(strictIn[0].content.includes("EVALUATION: BE STRICT") && !strictIn[0].content.includes("First write your message to the learner"));
assert.ok(plainIn[0].content.startsWith(L.RULES) && !/VERDICT|MESSAGE>>>/.test(plainIn[0].content + plainIn[plainIn.length - 1].content), "Claude's prompt has no verdict or message marker");
rm = L.buildInput(fresh, "Teach me", t0, { verdict: true }).pop().content;
assert.ok(/VERDICT: none/.test(rm) && /must list "subskills"/.test(rm) && rm.indexOf(L.MARK) < rm.indexOf(L.MSG), "strict opening");
assert.ok(/have asked 1 of its 3-5/.test(L.buildInput(diag, "ans", t0, { verdict: true }).pop().content));
function cold0() { const x = L.clone(c); x.subskills[0].passes = 0; return x; }
// record held to the verdict. c is in the teaching phase: s1 at level 3 with 1 pass, s2 at level 5, focus s1
assert.strictEqual(c.focus, "s1"); assert.strictEqual(c.subskills[0].level, 3); assert.strictEqual(c.subskills[0].passes, 1);
assert.deepStrictEqual(L.applyVerdict(c, { checked: [{ id: "s1", result: "pass" }, { id: "s2", result: "partial" }, { id: "zz", result: "pass" }], levels: { s1: 4, s2: 1 }, phase: "teaching" }, "wrong"),
  { checked: [{ id: "s1", result: "fail" }, { id: "s2", result: "fail" }], levels: { s2: 1 }, phase: "teaching" }, "wrong: no pass, no raise, lowering allowed");
assert.deepStrictEqual(L.applyVerdict(c, { checked: [{ id: "s1", result: "pass" }], levels: { s1: 2 } }, "partly"), { checked: [{ id: "s1", result: "partial" }], levels: { s1: 2 } });
assert.deepStrictEqual(L.applyVerdict(c, { checked: [{ id: "s1", result: "pass" }], levels: { s1: 5 }, covered: "x" }, "none"), { levels: {}, covered: "x" }, "not an answer: no check, no raise");
// a judged answer with no check logged is recorded against the subskill in focus; with no state at all, too
assert.deepStrictEqual(L.applyVerdict(c, { covered: "y" }, "wrong"), { covered: "y", checked: [{ id: "s1", result: "fail" }] });
assert.deepStrictEqual(L.applyVerdict(cold0(), null, "correct"), { checked: [{ id: "s1", result: "pass" }] });
assert.deepStrictEqual(L.applyVerdict(c, null, "none"), {});
// levels are earned: one step, and only with two passes since the level last changed (s1 has 1, this answer makes 2)
assert.strictEqual(c.target, 4);
assert.deepStrictEqual(L.applyVerdict(c, { levels: { s1: 5 } }, "correct"), { levels: { s1: 4 }, checked: [{ id: "s1", result: "pass" }], phase: "assessment" }, "one step; every subskill is then at the target, so the assessment starts");
// the page makes an earned step the model forgot, moves the focus on, and starts the assessment when nothing is left
assert.deepStrictEqual(L.applyVerdict(c, null, "correct"), { checked: [{ id: "s1", result: "pass" }], levels: { s1: 4 }, phase: "assessment" });
const three = L.clone(c); three.subskills.push({ id: "s3", name: "C", level: 1, passes: 0, recent: [], lastTurn: null, lastAt: null });
assert.deepStrictEqual(L.applyVerdict(three, null, "correct"), { checked: [{ id: "s1", result: "pass" }], levels: { s1: 4 }, focus: "s3" }, "focus moves to the next subskill below target");
assert.deepStrictEqual(L.applyVerdict(three, { focus: "s3" }, "correct"), { focus: "s3", checked: [{ id: "s1", result: "pass" }], levels: { s1: 4 } }, "the model's own valid focus is kept");
assert.deepStrictEqual(L.applyVerdict(three, null, "partly"), { checked: [{ id: "s1", result: "partial" }] }, "no step on a partial answer");
const atFour = L.clone(three); atFour.target = 5; atFour.subskills[0].level = 4; atFour.subskills[0].passes = 1;
assert.deepStrictEqual(L.applyVerdict(atFour, null, "correct"), { checked: [{ id: "s1", result: "pass" }] }, "level 5 needs three passes");
atFour.subskills[0].passes = 2;
assert.deepStrictEqual(L.applyVerdict(atFour, null, "correct"), { checked: [{ id: "s1", result: "pass" }], levels: { s1: 5 }, focus: "s3" });
rm = L.buildInput(three, "ans", t0, { verdict: true }).pop().content;
assert.ok(/Work on subskill s1 \(.+\), now at level 3 of 4\./.test(rm) && /Do not open with praise/.test(rm) && /Never ask a question you have already asked/.test(rm));
const assess = L.clone(three); assess.phase = "assessment";
assert.ok(/final assessment/.test(L.buildInput(assess, "ans", t0, { verdict: true }).pop().content));
assert.deepStrictEqual(L.applyVerdict(assess, null, "correct"), {}, "nothing is invented outside teaching");
const cold = L.clone(c); cold.subskills[0].passes = 0;
assert.deepStrictEqual(L.applyVerdict(cold, { levels: { s1: 4 } }, "correct"), { levels: {}, checked: [{ id: "s1", result: "pass" }] }, "first pass does not raise");
// replies without a verdict (Claude) are left exactly as they are
const same = { checked: [{ id: "s1", result: "pass" }], levels: { s1: 5 } };
assert.strictEqual(L.applyVerdict(c, same, null), same); assert.strictEqual(L.applyVerdict(c, null, null), null);
// diagnostic: the subskill a wrong answer tested is held back, the others are still placed
const diag2 = L.commitTurn(fresh, "Teach me", "Q1?", { subskills: [{ id: "s1", name: "A" }, { id: "s2", name: "B" }, { id: "s3", name: "C" }], phase: "diagnostic", focus: "s1" }, t0).course;
assert.deepStrictEqual(L.applyVerdict(diag2, { levels: { s1: 2, s2: 3, s3: 1 }, checked: [{ id: "s3", result: "pass" }], phase: "teaching" }, "wrong"),
  { levels: { s2: 3 }, checked: [{ id: "s3", result: "fail" }], phase: "teaching" });
assert.deepStrictEqual(L.applyVerdict(diag2, { levels: { s1: 2, s2: 3 } }, "none"), { levels: { s1: 2, s2: 3 } }, "placement after a non-answer stands");
assert.deepStrictEqual(L.applyVerdict(diag2, { levels: { s1: 4, s2: 3, s3: 5 } }, "correct"), { levels: { s1: 3, s2: 3, s3: 3 } }, "diagnostic placement stops at level 3, and no check is invented there");
const placed = L.clone(diag2); placed.subskills[0].level = 3;
assert.deepStrictEqual(L.applyVerdict(placed, { levels: { s1: 5, s2: 1 } }, "correct"), { levels: { s2: 1 } });
assert.deepStrictEqual(L.applyVerdict(c, { checked: { id: "s1", result: "pass" } }, "wrong"), { checked: [{ id: "s1", result: "fail" }] }, "a single check written as an object");
// streaming, {} then the real object: the second object is never shown as the message
for (const part of ['VERDICT: correct\n<<<STATE>>>\n{}\n{', 'VERDICT: correct\n<<<STATE>>>\n{}\n{\n "checked": [{"id":"s1"', 'VERDICT: correct\n{\n "che', 'VERDICT: correct\n```json\n{"focus":'])
  assert.strictEqual(L.splitReply(part).say, "", "hidden: " + JSON.stringify(part));
r = L.splitReply('VERDICT: correct\n{"focus":"s2"}\nNext: what is a prior?');
assert.strictEqual(r.say, "Next: what is a prior?"); assert.deepStrictEqual(L.parseTail(r.tail), { focus: "s2" });
assert.strictEqual(L.splitReply('{"a":1} is JSON. What does it hold?').say, '{"a":1} is JSON. What does it hold?', "no verdict line: a message may start with a brace");
// a map always has a focus
assert.strictEqual(L.commitTurn(fresh, "Teach me", "Q1?", { subskills: [{ id: "s1", name: "A" }, { id: "s2", name: "B" }] }, t0).course.focus, "s1");
// LaTeX inside maths delimiters becomes plain text; code is untouched
assert.strictEqual(L.plainMath("So \\( P(\\text{hypothesis} \\mid \\text{evidence}) \\) is what?"), "So P(hypothesis | evidence) is what?");
assert.strictEqual(L.plainMath("\\[ P(A|B) = \\frac{P(B|A) \\cdot P(A)}{P(B)} \\]"), "P(A|B) = (P(B|A) × P(A)) / (P(B))");
assert.strictEqual(L.plainMath("$$ 0.99 \\times 0.01 \\approx 0.0099 $$"), "0.99 × 0.01 ≈ 0.0099");
assert.strictEqual(L.plainMath("What does `\\(` match in ```\nre.search(r'\\(a\\)', s)\n```"), "What does `\\(` match in ```\nre.search(r'\\(a\\)', s)\n```");
assert.strictEqual(L.plainMath("It costs $5 and $7, a\\b path."), "It costs $5 and $7, a\\b path.");
// maths still arriving: no raw delimiter is ever shown
for (const [part, want] of [["bar in \\", "bar in "], ["bar in \\(", "bar in "], ["bar in \\( P(A", "bar in P(A"], ["bar in \\( P(A \\mid B) \\", "bar in P(A | B)"], ["so \\[ \\frac{1}{2", "so "], ["so \\[ P(A|B) = \\frac{P(B|A) \\cdot P(A)}{P(", "so P(A|B) ="], ["so \\[ \\frac{1}{2} \\ti", "so (1) / (2)"], ["so $$ 0.99 \\times", "so 0.99 \u00D7"]])
  assert.strictEqual(L.plainMath(part), want, JSON.stringify(part));
assert.strictEqual(L.plainMath("Use `a\\` here"), "Use `a\\` here");
assert.strictEqual(L.splitReply("Is \\( P(A \\mid B) \\) the same?\n<<<STATE>>>\n{}").say, "Is P(A | B) the same?");
assert.ok(/judged the learner's message as: wrong/.test(L.buildStateRequest(c, "a", "b", t0, "wrong")[0].content));
assert.ok(!/judged/.test(L.buildStateRequest(c, "a", "b", t0, null)[0].content));
// 11. a diagnostic that runs long is closed: first by the reminder, then by the app
let dg = diag2;
for (let i = 0; i < 4; i++) dg = L.commitTurn(dg, "a", "Q?", {}, t0).course;
assert.strictEqual(dg.turn, 5); assert.strictEqual(dg.phase, "diagnostic");
assert.ok(/The diagnostic is over/.test(L.buildInput(dg, "a", t0).pop().content) && /the diagnostic is over/.test(L.buildInput(dg, "a", t0, { verdict: true }).pop().content) && /It must set every subskill's starting level/.test(L.buildInput(dg, "a", t0, { verdict: true }).pop().content));
dg = L.commitTurn(dg, "a", "Q?", {}, t0).course; assert.strictEqual(dg.phase, "diagnostic", "one more turn for the model to close it");
dg = L.commitTurn(dg, "a", "Q?", {}, t0).course; assert.strictEqual(dg.phase, "teaching", "then the app moves on");
// the same note twice is kept once
let nt = L.commitTurn(c, "a", "q", { note: "Mixes up P(A|B) and P(B|A)." }, t0).course;
nt = L.commitTurn(nt, "a", "q", { note: "mixes up P(A|B) and P(B|A)." }, t0).course;
assert.strictEqual(nt.notes.filter(n => /mixes up/i.test(n)).length, 1);
// the follow-up request only asks for the map when there is none
assert.ok(!/- "subskills"/.test(L.buildStateRequest(c, "a", "b", t0)[0].content) && /Do not include "subskills"/.test(L.buildStateRequest(c, "a", "b", t0)[0].content));
assert.ok(/- "subskills"/.test(L.buildStateRequest(fresh, "a", "b", t0)[0].content) && /you must return "subskills"/.test(L.buildStateRequest(fresh, "a", "b", t0)[0].content));
// 12. cases the page classifies itself, whatever the model's verdict says
for (const m of ["I don't know", "i dont know.", "I don’t know", "No idea", "idk"]) assert.strictEqual(L.plainCase(m), "wrong", m);
for (const m of ["Can we go a bit slower please?", "Harder", "just tell me", "Yes, start there.", "ok", "Thanks!", "Got it"]) assert.strictEqual(L.plainCase(m), "none", m);
for (const m of ["P(A|B) = P(B|A) x P(A) / P(B)", "It partitions the rows.", "42", "No, because the base rate matters.", "Yes because P(B) is in the denominator and it changes the result a lot"]) assert.strictEqual(L.plainCase(m), null, m);
assert.deepStrictEqual(L.applyVerdict(c, { levels: { s1: 4 } }, "correct", "Can we go a bit slower please?"), { levels: {} }, "a question is not a pass");
assert.deepStrictEqual(L.applyVerdict(c, { checked: [{ id: "s1", result: "pass" }] }, "correct", "I don't know"), { checked: [{ id: "s1", result: "fail" }] });
assert.deepStrictEqual(L.applyVerdict(c, { levels: { s1: 4 } }, "correct", "It partitions the rows."), { levels: { s1: 4 }, checked: [{ id: "s1", result: "pass" }], phase: "assessment" });
assert.strictEqual(L.applyVerdict(c, same, null, "ok"), same, "no verdict (Claude): untouched whatever the text");
// 13. grading first: a short request of its own, and a reminder that carries the grade
const gq = L.buildGradeRequest(c, "It partitions the rows.")[0].content;
assert.ok(gq.includes("Topic: " + c.topic) && gq.includes("It partitions the rows.") && gq.includes(c.log[c.log.length - 1].t.slice(0, 40)) && /"verdict"/.test(gq) && gq.length < 9000);
const mainFirst = L.buildInput(c, "x", t0, { verdict: true })[0].content, shared = mainFirst.split("\n\nAPP STATE")[0] + "\n\n";
assert.ok(gq.startsWith(shared) && mainFirst.startsWith(shared) && shared.length > 4000, "the grading request shares the tutoring request's beginning");
assert.strictEqual(L.parseGrade('{"why": "x", "verdict": "wrong"}'), "wrong");
assert.strictEqual(L.parseGrade('<think>{hm}</think>```json\n{"why":"y","verdict":"Partially"}\n```'), "partly");
assert.strictEqual(L.parseGrade('{"verdict": "banana"}'), null); assert.strictEqual(L.parseGrade("no json"), null); assert.strictEqual(L.parseGrade('{"focus":"s1"}'), null);
assert.strictEqual(L.gradeFirst(c, "It partitions the rows."), true);
assert.strictEqual(L.gradeFirst(c, "I don't know"), false); assert.strictEqual(L.gradeFirst(c, "Why?"), false); assert.strictEqual(L.gradeFirst(fresh, "Teach me"), false);
rm = L.buildInput(c, "ans", t0, { verdict: true, graded: "wrong" }).pop().content;
assert.ok(/1\. `VERDICT: wrong`\. Write exactly this line/.test(rm) && !/First decide what/.test(rm));
assert.ok(/1\. `VERDICT: none`\. Write exactly this line: the learner's latest message is not an answer/.test(L.buildInput(c, "ans", t0, { verdict: true, graded: "none" }).pop().content));
assert.ok(/First decide what/.test(L.buildInput(c, "ans", t0, { verdict: true, graded: "banana" }).pop().content), "an unusable grade falls back to the model's own verdict");
assert.ok(!/VERDICT/.test(L.buildInput(c, "ans", t0, { graded: "wrong" }).pop().content), "Claude's prompt never carries a grade");
// 14. an opening cheer from a connected model is taken off
assert.strictEqual(L.dropPraise("Great start! Now, let's go deeper. Why?", "correct"), "Correct. Now, let's go deeper. Why?");
assert.strictEqual(L.dropPraise("Excellent! what is a prior?", "correct"), "Correct. What is a prior?");
assert.strictEqual(L.dropPraise("That's a good start! Can you say more?", "wrong"), "Can you say more?");
assert.strictEqual(L.dropPraise("The example you provided is excellent! It shows the gap. Ready?", "correct"), "Correct. It shows the gap. Ready?");
assert.strictEqual(L.dropPraise("Good question: what does the bar mean?", "none"), "Good question: what does the bar mean?");
assert.strictEqual(L.dropPraise("Great!", "correct"), "Great!", "nothing would be left");
assert.strictEqual(L.dropPraise("Goodness of fit is next. Why?", "correct"), "Goodness of fit is next. Why?");
assert.strictEqual(L.dropPraise("Not quite. Why would that hold?", "wrong"), "Not quite. Why would that hold?");
for (const part of ["Great", "Great start", "Great start!", "That's a good", "Excellent! "]) assert.strictEqual(L.dropPraise(part, "correct", true), "", "hidden while arriving: " + part);
assert.strictEqual(L.dropPraise("Great start! N", "correct", true), "Correct. N");
assert.strictEqual(L.dropPraise("Good question: wh", "none", true), "Good question: wh");
assert.strictEqual(L.dropPraise("Goodness of fit", "correct", true), "Goodness of fit");
assert.strictEqual(L.dropPraise("Great", "correct"), "Great", "a finished message is never emptied");
// 15. one text for a command-line app; single-dollar maths
const flat = L.flatten(L.buildInput(c, "my answer", t0));
assert.ok(flat.startsWith(L.RULES) && flat.includes("\n\nCONVERSATION SO FAR\nLEARNER: ") && flat.includes("\n\nTUTOR: ") && flat.includes("\n\nTHE LEARNER'S NEW MESSAGE\nmy answer\n\n(App reminder"));
assert.ok(flat.indexOf("CONVERSATION SO FAR") < flat.indexOf("THE LEARNER'S NEW MESSAGE"));
assert.strictEqual(L.flatten([{ role: "user", content: "only" }]), "only"); assert.strictEqual(L.flatten("text"), "text"); assert.strictEqual(L.flatten([]), "");
assert.strictEqual(L.flatten([{ role: "user", content: "A" }, { role: "user", content: "B" }]), "A\n\nTHE LEARNER'S NEW MESSAGE\nB");
assert.strictEqual(L.plainMath("what does $P(A)$ mean, and $P(B \\mid A)$?"), "what does P(A) mean, and P(B | A)?");
assert.strictEqual(L.plainMath("so $x$ is 3"), "so x is 3");
for (const keep of ["It costs $5 and $7.", "Between $10k and $20k a year", "$5-$10 each", "Pay $3 (or $4 abroad) now", "a $ sign and another $ sign", "in bash `echo $HOME$PATH` prints"]) assert.strictEqual(L.plainMath(keep), keep, keep);
console.log("all logic checks passed; prompt bytes:", bytes, "rules chars:", L.RULES.length);
