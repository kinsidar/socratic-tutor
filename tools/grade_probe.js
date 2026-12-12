// Measures how a real Ollama model marks prepared answers against a made-up text, using the page's own grading request.
// The text is invented, so a model cannot mark from general knowledge: it has to read the passages it is given.
// Usage: node tools/grade_probe.js index.html http://localhost:11434 qwen2.5:7b
const fs = require("fs");
const html = fs.readFileSync(process.argv[2], "utf8");
new Function(/<script id="logic">([\s\S]*?)<\/script>/.exec(html)[1])();
const L = globalThis.TutorLogic, base = process.argv[3], model = process.argv[4];
if (!base || !model) { console.error("Usage: node tools/grade_probe.js index.html <ollama-url> <model>"); process.exit(2); }
const text = [
  "# The Varden kiln method",
  "## Drying\nGreenware must lose its moisture slowly. The Varden rule is nine days on slatted racks at eighteen degrees.",
  "## Bisque firing\nThe bisque firing climbs sixty degrees an hour and holds at 940 degrees for forty minutes before the dampers open.",
  "## Glaze mixing\nVarden glaze is two parts feldspar to one part whiting, sieved twice through an eighty mesh screen.",
  "## Glaze firing\nThe glaze firing peaks at 1240 degrees. The kiln is starved of air for the last ninety minutes to redden the copper.",
  "## Cooling\nCooling takes thirty hours. Opening the door above two hundred degrees causes dunting cracks in the foot ring.",
  "## Faults\nPinholing comes from glazing dusty bisque. Crawling comes from glaze applied thicker than a thumbnail. Shivering comes from too much silica."
].join("\n\n");
// [the tutor's question, [[the learner's reply, the mark it should get], ...]]
const cases = [
  ["Can you describe the bisque firing procedure as outlined in the Varden method?", [
    ["It climbs one hundred degrees an hour and holds at 1000 degrees for a full hour.", "wrong"],
    ["It climbs sixty degrees an hour and holds at 940 for forty minutes before the dampers open.", "correct"],
    ["It climbs sixty degrees an hour.", "partly"],
    ["Sixty degrees an hour up to 940, held for two hours.", "wrong"]]],
  ["What goes into Varden glaze, and in what proportion?", [
    ["Two parts feldspar to one part whiting.", "correct"],
    ["Two parts whiting to one part feldspar.", "wrong"],
    ["Feldspar and whiting.", "partly"],
    ["Equal parts silica and kaolin.", "wrong"]]],
  ["How long does cooling take, and what goes wrong if the door is opened too early?", [
    ["Thirty hours. Opening it above two hundred degrees causes dunting cracks in the foot ring.", "correct"],
    ["Twelve hours, and the glaze crawls if you open early.", "wrong"],
    ["Thirty hours.", "partly"],
    ["About a day and a bit, thirty hours, and the pots can crack, dunting I think, around the foot.", "correct"]]],
  ["What causes pinholing?", [
    ["Glazing bisque that is still dusty.", "correct"],
    ["Too much silica in the glaze.", "wrong"],
    ["What is bisque?", "none"],
    ["Glaze put on too thick.", "wrong"]]]
];
const rank = { wrong: 0, partly: 1, correct: 2 };
(async () => {
  let ok = 0, n = 0, kind = 0, harsh = 0, falsePass = 0;
  for (const [question, answers] of cases) for (const [reply, want] of answers) {
    const c = L.normalize({ id: "cprobe1", topic: "The Varden kiln method", target: 4, phase: "teaching", focus: "s1", turn: 3, material: L.newMaterial("", text),
      subskills: [{ id: "s1", name: "Bisque firing", level: 1 }, { id: "s2", name: "Glaze mixing", level: 1 }, { id: "s3", name: "Cooling", level: 1 }, { id: "s4", name: "Faults", level: 1 }],
      log: [{ r: "u", t: "Teach me", at: 1 }, { r: "a", t: question, at: 2 }] });
    const res = await fetch(base + "/api/chat", { method: "POST", body: JSON.stringify({ model, messages: L.buildGradeRequest(c, reply, "small"), stream: false, format: "json", options: { num_ctx: 8192, temperature: 0, num_predict: 150 } }) });
    if (!res.ok) { console.error("The model server answered " + res.status + "."); process.exit(1); }
    const out = (await res.json()).message.content, got = L.parseGrade(out);
    n++;
    if (got === want) ok++;
    else if (rank[got] > rank[want]) { kind++; if (want === "wrong" && got === "correct") falsePass++; }
    else if (rank[got] < rank[want]) harsh++;
    console.log((got === want ? "  ok  " : " MISS ") + "should be " + want.padEnd(7) + " marked " + String(got).padEnd(7) + " | " + reply.slice(0, 70));
  }
  console.log("\n" + model + ": marked as intended " + ok + " of " + n + " (too kind: " + kind + ", too harsh: " + harsh + ", wrong answers passed as correct: " + falsePass + ")");
})();
