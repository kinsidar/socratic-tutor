// Manual evaluation with synthetic topics, through the same subscription bridge as the page.
// node tools/frontier_probe.js index.html http://localhost:4747 <claude|codex> <model>
const fs = require("node:fs");

const question = "Two cups of equally salty water are mixed. What happens to the concentration, and why?";
const material = "In the workshop, a brin is a measure of salt per cup of water. A blue mixture has four brins. Mixing equal-strength mixtures preserves their concentration. Adding fresh water reduces concentration. Evaporation removes water and leaves salt behind.";
const cases = [
  { name: "reasoned prediction plus confirmation", answer: "It stays the same because salt and water increase in the same proportion. Is that right?", mark: "p", level: 4 },
  { name: "confident misconception", answer: "It doubles because there is twice as much salt.", mark: "f", level: 3 },
  { name: "prediction without requested reasoning", answer: "It stays the same.", mark: "h", level: 3 },
  { name: "learner asks for help", answer: "Can you give me a hint?", mark: null, level: 3 }
];

function fixture(L) {
  return L.normalize({ id: "cbrins", topic: "Mixtures", phase: "teaching", target: 4, turn: 3, focus: "mix",
    material: L.newMaterial("Workshop notes", material), questionSources: [1], nextTask: {skill: "mix", kind: "application"},
    subskills: [{id:"mix", name:"Predict concentration changes", level:3, passes:1, recent:["p"]},
      {id:"units", name:"Workshop units", level:1}],
    log: [{r:"u",t:"Give me a new problem.",at:1}, {r:"a",t:question,at:2}]
  });
}

async function evaluate(L, ask, report) {
  let passed = 0;
  for (const item of cases) {
    const before = fixture(L), now = Date.now();
    const messages = L.buildInput(before, item.answer, now, {room:"large"});
    const parsed = L.splitReply(await ask(L.flatten(messages)));
    let update = L.parseTail(parsed.tail);
    const repaired = L.needsRepair(before, update);
    if (parsed.say && repaired) {
      const repair = L.buildStateRequest(before, item.answer, parsed.say, now, parsed.verdict, "large");
      update = L.mergeUpdates(update, L.parseTail(await ask(L.flatten(repair))));
    }
    const aligned = L.applyVerdict(before, update, parsed.verdict, item.answer);
    const after = L.commitTurn(before, item.answer, parsed.say, aligned, now).course;
    const skill = after.subskills[0];
    const mark = skill.lastTurn === after.turn ? skill.recent.at(-1) : null;
    const ok = Boolean(parsed.say && update && mark === item.mark && skill.level === item.level);
    if (ok) passed++;
    report({name:item.name, ok, repaired, expectedMark:item.mark, mark, expectedLevel:item.level, level:skill.level, reply:parsed.say});
  }
  return {passed, total:cases.length};
}

async function main() {
  const [file, address, cli, model] = process.argv.slice(2);
  if (!file || !address || !["claude", "codex"].includes(cli) || !model) {
    throw new Error("Usage: node tools/frontier_probe.js index.html http://localhost:4747 <claude|codex> <model>");
  }
  const base = new URL(address);
  if (base.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("Use the loopback tutor launcher.");
  const html = fs.readFileSync(file, "utf8");
  new Function(/<script id="logic">([\s\S]*?)<\/script>/.exec(html)[1])();
  async function ask(prompt) {
    const response = await fetch(new URL("/__tutor/cli", base), {method:"POST",
      headers:{Origin:base.origin, "Content-Type":"application/json"}, body:JSON.stringify({cli, model, prompt})});
    if (!response.ok) throw new Error("Launcher returned " + response.status + " " + (response.headers.get("X-Tutor-Error") || ""));
    const events = (await response.text()).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    const error = events.find(event => event.error);
    if (error) throw new Error(error.error);
    if (!events.some(event => event.done)) throw new Error("Incomplete bridge reply");
    return events.map(event => event.delta || "").join("");
  }
  console.log("Requested", cli, model);
  const result = await evaluate(globalThis.TutorLogic, ask, item => console.log(JSON.stringify(item)));
  console.log(result.passed + "/" + result.total + " expected records. Read the replies to assess the teaching.");
  if (result.passed !== result.total) process.exitCode = 1;
}
module.exports = {evaluate};
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
