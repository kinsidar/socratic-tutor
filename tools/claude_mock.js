/* PREVIEW ONLY: a stand-in for Claude so the flow can be clicked through offline. Not part of the published page. */
(function () {
  var n = 0;
  // ?model=off answers the way Claude does when it cannot confirm the named model.
  var confirm = new URLSearchParams(location.search).get("model") !== "off";
  var noFable = new URLSearchParams(location.search).get("fable") === "off";
  var replies = [
    'I will ask a few questions, one at a time, to see what you already know. No teaching until that is done.\n\n**Question 1.** In your own words: what does a window function let you do that `GROUP BY` cannot?\n<<<STATE>>>\n{"subskills":[{"id":"s1","name":"PARTITION BY versus GROUP BY"},{"id":"s2","name":"ORDER BY inside OVER"},{"id":"s3","name":"Ranking functions"},{"id":"s4","name":"LAG and LEAD"},{"id":"s5","name":"Frames: ROWS versus RANGE"}],"phase":"diagnostic","focus":"s1","covered":"Started diagnostic."}',
    'Diagnostic done. You are solid on partitions and shaky on frames. I propose we start with **frames**.\n\nPredict what this returns for the third row:\n```sql\nSELECT SUM(x) OVER (ORDER BY d ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)\nFROM t;  -- x = 10, 20, 30\n```\n<<<STATE>>>\n{"phase":"teaching","focus":"s5","levels":{"s1":3,"s2":2,"s3":2,"s4":1,"s5":1},"checked":[{"id":"s1","result":"pass","unprompted":true}],"note":"Thinks RANGE and ROWS are interchangeable.","covered":"Diagnostic complete; starting frames."}',
    'Not quite. If the frame were the whole partition, why would the second row differ from the third?\n<<<STATE>>>\n{"checked":[{"id":"s5","result":"fail"}],"levels":{"s1":4}}'
  ];
  // ?state=off leaves the state block out of every reply, to exercise the second, state-only request.
  var noState = new URLSearchParams(location.search).get("state") === "off";
  window.__calls = [];
  function sample(input, opts) {
    var repair = /Reply with ONLY one JSON object/.test(JSON.stringify(input));
    window.__calls.push({ repair: repair, modelTier: opts && opts.modelTier, model: opts && opts.model });
    var full = repair ? replies[0].split("<<<STATE>>>")[1] : replies[Math.min(n++, replies.length - 1)];
    if (noState && !repair) full = full.split("<<<STATE>>>")[0];
    return new Promise(function (res) {
      var i = 0;
      (function step() {
        i = Math.min(full.length, i + 40);
        if (opts && opts.onText) opts.onText({ text: full.slice(0, i), delta: "" });
        if (i < full.length) setTimeout(step, 15); else res({ text: full, truncated: false, modelTierApplied: (opts && opts.modelTier) || "default", modelApplied: confirm && opts && opts.model ? (noFable && /fable/.test(opts.model) ? "claude-opus-5-5" : opts.model) : undefined });
      })();
    });
  }
  window.__lastInput = null;
  var wrapped = function (input, opts) { window.__lastInput = input; window.__lastOpts = { modelTier: opts && opts.modelTier, model: opts && opts.model }; return sample(input, opts); };
  wrapped.limits = function () {
    var no = new URLSearchParams(location.search).get("tiers") === "nocomplex";
    return Promise.resolve(no ? { maxPromptBytes: 262144, modelTiers: ["default", "quick"] } : { maxPromptBytes: 262144 });
  };
  window.claude = { use: function (name) { return Promise.resolve(name === "sample" ? wrapped : name === "desktop" ? window.__mockDesktop : null); } };
})();
