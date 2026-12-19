// Proves that two versions of the page build the same requests for topics that have no text of the learner's own.
// Run it before proposing a change that is meant to leave existing topics alone.
// Usage: node tools/same_requests.js <old index.html> <new index.html>
//   for example: git show main:index.html > /tmp/before.html && node tools/same_requests.js /tmp/before.html index.html
const fs = require("fs"), vm = require("vm"), assert = require("assert");
function load(file) {
  const html = fs.readFileSync(file, "utf8"), m = /<script id="logic">([\s\S]*?)<\/script>/.exec(html);
  const box = { globalThis: null }; box.globalThis = box; vm.createContext(box);
  vm.runInContext("var window = undefined;" + m[1], box);
  return box.TutorLogic;
}
if (process.argv.length < 4) { console.error("Usage: node tools/same_requests.js <old index.html> <new index.html>"); process.exit(2); }
const A = load(process.argv[2]), B = load(process.argv[3]);
const t0 = 1797000000000, DAY = 864e5;
function courses(L) {
  const out = [];
  const fresh = L.newCourse("Bayes' theorem", "I use it at work", 4, t0); fresh.id = "cfixed01"; out.push(["fresh", fresh]);
  const fresh5 = L.newCourse("  Git rebase  ", "", 5, t0); fresh5.id = "cfixed02"; out.push(["fresh5", fresh5]);
  for (const phase of ["diagnostic", "teaching", "assessment", "complete"]) {
    for (const turns of [1, 4, 9, 30]) {
      const c = L.normalize({ id: "c" + phase + turns, topic: "Musical intervals — naïve Ünïcödé 音程", background: "some", target: turns % 2 ? 5 : 4, phase, focus: "s2", turn: turns,
        subskills: [{ id: "s1", name: "Naming intervals", level: 2, passes: 1, recent: ["p", "f"], lastTurn: 2, lastAt: t0 - 3 * DAY },
          { id: "s2", name: "Interval quality", level: 3, passes: 0, recent: ["h"], lastTurn: turns - 1, lastAt: t0 - 1000 },
          { id: "s3", name: "Inversions", level: 0, passes: 0, recent: [], lastTurn: null, lastAt: null }],
        notes: ["Confuses major and perfect."], covered: "Covered naming; now on quality.",
        log: Array.from({ length: turns * 2 }, (_, i) => ({ r: i % 2 ? "a" : "u", t: (i % 2 ? "Tutor says " : "Learner says ") + i + " " + "x".repeat(i * 37 % 500) + "\nWhat is a fifth?", at: t0 - (turns * 2 - i) * 60000 })),
        createdAt: t0 - 5 * DAY, updatedAt: t0 - 1000 });
      out.push([phase + "/" + turns, c]);
    }
  }
  return out;
}
const answers = ["A perfect fifth is seven semitones.", "I don't know", "harder", "just tell me", "why does that matter?", "それは完全五度です"];
// --report inventories deliberate changes without stopping at the first one.
const report = process.argv.includes("--report"), counts = new Map();
let n = 0;
function compare(kind, name, before, after) {
  n++;
  const left = JSON.stringify(before), right = JSON.stringify(after);
  if (!report) { assert.strictEqual(right, left, name + ": " + kind + " differs"); return; }
  const count = counts.get(kind) || { same:0, changed:0 };
  count[left === right ? "same" : "changed"]++;
  counts.set(kind, count);
}
const ca = courses(A), cb = courses(B);
for (let i = 0; i < ca.length; i++) {
  const [name, a] = ca[i], b = cb[i][1];
  const same = (what, x, y) => compare(what, name, x, y);
  same("course", a, b);
  same("opening", A.openingMessage(a), B.openingMessage(b));
  same("export", A.exportState(a), B.exportState(b));
  same("serialize", A.serialize(a), B.serialize(b));
  same("state", A.stateFor(a, t0), B.stateFor(b, t0));
  for (const text of answers) {
    same("claude input", A.buildInput(a, text, t0), B.buildInput(b, text, t0));
    same("claude input (room given)", A.buildInput(a, text, t0), B.buildInput(b, text, t0, { room: "large" }));
    same("cli text", A.flatten(A.buildInput(a, text, t0)), B.flatten(B.buildInput(b, text, t0, { room: "large" })));
    for (const g of [null, "correct", "partly", "wrong", "none"]) same("strict input " + g, A.buildInput(a, text, t0, { verdict: true, graded: g }), B.buildInput(b, text, t0, { verdict: true, graded: g, room: "small" }));
    same("grade", A.buildGradeRequest(a, text), B.buildGradeRequest(b, text, "small"));
    same("repair", A.buildStateRequest(a, text, "Tutor reply?", t0, "wrong"), B.buildStateRequest(b, text, "Tutor reply?", t0, "wrong"));
    const reply = 'Not quite. What is a fourth?\n<<<STATE>>>\n{"checked":[{"id":"s2","result":"fail"}],"note":"mixes them up","covered":"more"}';
    const pa = A.splitReply(reply), pb = B.splitReply(reply);
    same("turn result", A.commitTurn(a, text, pa.say, A.applyVerdict(a, A.parseTail(pa.tail), "wrong", text), t0), B.commitTurn(b, text, pb.say, B.applyVerdict(b, B.parseTail(pb.tail), "wrong", text), t0));
  }
}
// a stored topic from before this change loads to the same thing, and a long log is trimmed the same way
const big = { id: "cbig", topic: "Long", target: 4, phase: "teaching", turn: 400, subskills: [{ id: "s1", name: "One", level: 1 }], focus: "s1",
  log: Array.from({ length: 800 }, (_, i) => ({ r: i % 2 ? "a" : "u", t: "turn " + i + " " + "word ".repeat(120), at: t0 })) };
compare("serialize long log", "big", A.serialize(A.normalize(big)), B.serialize(B.normalize(big)));
if (report) {
  for (const [kind, count] of counts) console.log(kind + ": " + count.same + " identical, " + count.changed + " changed");
  console.log(n + " comparisons over " + ca.length + " topics");
} else
console.log("identical for topics without material:", n, "comparisons over", ca.length, "topics");
