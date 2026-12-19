// Exercise the manual evaluation harness with scripted responses, entirely offline.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {evaluate} = require("../tools/frontier_probe");
new Function(/<script id="logic">([\s\S]*?)<\/script>/.exec(fs.readFileSync("index.html", "utf8"))[1])();
const L = globalThis.TutorLogic;
async function check() {
  const marks = ["pass", "fail", "partial", null];
  const reports = [];
  const result = await evaluate(L, async prompt => {
    assert.ok(prompt.includes("Workshop notes"));
    const mark = marks[reports.length];
    const state = mark ? {checked:[{id:"mix",result:mark,unprompted:true,reasoned:true}]} : {};
    if (mark === "pass") state.levels = {mix:4};
    return "What changes?\n<<<STATE>>>\n" + JSON.stringify(state);
  }, item => reports.push(item));
  assert.deepEqual(result, {passed:4,total:4});
  assert.equal(reports.length, 4);
  const misses = await evaluate(L, async () => "Next?\n<<<STATE>>>\n{}", () => {});
  assert.equal(misses.passed, 1, "missing records count as misses");
}
check().then(() => console.log("frontier probe stand-in checks passed")).catch(error => {console.error(error); process.exitCode = 1;});
