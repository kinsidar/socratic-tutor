// Run with npm run test:ui -- <Chromium executable>. Uses a temporary browser profile and no server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");

async function exercise(page, mock) {
  const frame = document.querySelector("iframe");
  const pause = () => new Promise(resolve => setTimeout(resolve, 20));
  let doc;
  const q = selector => doc.querySelector(selector);
  function check(ok, message) { if (!ok) throw Error(message); }
  async function until(test, message) {
    for (let i = 0; i < 100; i++) { if (test()) return; await pause(); }
    throw Error(message);
  }
  async function load(script) {
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = page.replace("<head>", () => "<head><script>" + script + "<" + "/script>");
    await loaded;
    doc = frame.contentDocument;
    await until(() => q("#shelf-sub").textContent !== "Loading your topics…" && q("#start").textContent.indexOf("Connecting") < 0, "Tutor failed to start");
  }
  function choose(id, value) {
    q(id).value = value;
    q(id).dispatchEvent(new Event("change"));
  }
  function openTopic(name) {
    const button = Array.from(doc.querySelectorAll(".topic")).find(b => b.querySelector(".t-name").textContent === name);
    check(button, "Missing saved topic " + name);
    button.click();
  }

  // A local model list served from memory. The test document also blocks network connections.
  await load('window.fetch = async () => new Response(JSON.stringify({models:[{name:"practice"}]}))');
  check(q("#conn-details").hidden && q("#conn-save").hidden, "First visit should start with the connection choice");
  check(q("#start").disabled && q("#start").textContent === "Connect a model to start", "Start stays disabled without a model");
  frame.width = 320; frame.height = 568;
  await until(() => frame.contentWindow.innerWidth === 320, "Connection choice at 320px");
  doc.documentElement.style.fontSize = "24px";
  const route = q("#conn-route");
  const routeStyle = frame.contentWindow.getComputedStyle(route);
  const routeFont = frame.contentDocument.createElement("canvas").getContext("2d");
  routeFont.font = routeStyle.font;
  const routeInner = route.clientWidth - parseFloat(routeStyle.paddingLeft) - parseFloat(routeStyle.paddingRight);
  check(route.options[route.selectedIndex].text === "Choose a connection" && routeFont.measureText("Choose a connection").width <= routeInner + 1, "The 320px connection choice stays fully visible at a 24px root");
  doc.documentElement.style.fontSize = "";
  frame.width = 375; frame.height = 667;
  await until(() => frame.contentWindow.innerWidth === 375, "Phone width restored after the connection check");
  check(frame.contentWindow.getComputedStyle(q("#start-hold")).position !== "fixed", "Start stays in the page");
  q("#topic").scrollIntoView({block: "center"});
  const subject = q("#topic").getBoundingClientRect();
  const subjectHit = doc.elementFromPoint(subject.left + 16, subject.top + 16);
  check(q("#topic").getClientRects().length && (subjectHit === q("#topic") || q("#topic").contains(subjectHit)), "Subject stays reachable");
  const connect = q("#conn-save");
  if (!connect.hidden) {
    connect.scrollIntoView({block: "center"});
    const box = connect.getBoundingClientRect();
    const connectHit = doc.elementFromPoint(box.left + 16, box.top + 12);
    check(connectHit === connect || connect.contains(connectHit), "Connect stays reachable");
  }
  q("#home").scrollTop = 0;
  q("#start-hold").click();
  check(doc.activeElement === q("#conn-route") && q("#course").hidden && !q(".topic"), "Disabled start opens the connection and does not create a topic");
  choose("#conn-route", "subscription");
  check(q("#conn-service").options.length === 3 && q("#conn-base-field").hidden, "Subscription choices");
  choose("#conn-route", "service");
  check(!q("#conn-key-field").hidden, "API key field");
  q("#conn-key").value = "example";
  choose("#conn-service", "openai");
  check(!q("#conn-key").value, "A key should stay with its provider");
  choose("#conn-route", "local");
  check(q("#conn-key-field").hidden && q("#conn-service").options.length === 2, "Local choices");

  q("#conn-save").click();
  await until(() => q("#connect").hidden, "Connect to the single local model");
  await load("");
  check(!q("#start").disabled && q("#conn-line").innerText.includes("practice"), "Reconnect with saved settings");
  q("#conn-line button").click();
  check(q("#conn-route").value === "local" && q("#conn-service").value === "ollama" && q("#conn-model").value === "practice", "Edit a saved connection");

  await load(mock);
  q("#topic").value = "SQL";
  q("#background").value = "Beginner";
  q("#target5").click();
  q("#material-open").click();
  q("#material").value = "Let's practice SQL. Window functions keep the rows.";
  q("#start").click();
  q("#stop").click(); // The mock ignores cancellation and delivers its reply anyway.
  await until(() => q("#thread-in .notice button"), "Cancelled opening should offer recovery");
  Array.from(q("#thread-in").querySelectorAll("button")).find(b => b.textContent === "Edit topic setup").click();
  check(q("#topic").value === "SQL" && q("#material").value.includes("keep the rows"), "Edit cancelled setup");
  await load(mock);
  check(q("#target5").checked && q("#background").value === "Beginner" && !q("#material-box").hidden, "Recover setup after reloading");
  q("#start").click();
  await until(() => !q("#answer").disabled && q(".map .row"), "First question");
  check(!q("#thread-in").innerText.includes("Teach me:"), "Setup is not shown as a learner bubble");
  check(q(".preface") && q(".preface").textContent.includes("Beginner"), "What you already know stays on the lesson");
  check(!q(".msg.tutor .preface"), "A tutor question is not painted as a preface");
  check(parseFloat(frame.contentWindow.getComputedStyle(q(".msg.tutor .body")).fontSize) >= 16, "Question stays at reading size");
  const thread = q("#thread");
  const conversationHeight = thread.clientHeight;
  const scroll = thread.scrollTop;
  const toggle = q("#map-toggle");
  toggle.focus();
  toggle.click();
  check(toggle.getAttribute("aria-expanded") === "true" && !q(".talk").getClientRects().length, "Phone map gets its own view");
  toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
  check(doc.activeElement === toggle && toggle.getAttribute("aria-expanded") === "false", "Return focus to map button");
  check(thread.clientHeight === conversationHeight && thread.scrollTop === scroll, "Restore conversation position");
  frame.width = 667; frame.height = 375;
  await until(() => frame.contentWindow.innerHeight === 375, "Landscape viewport");
  check(thread.clientHeight >= 100 && q("#send").getBoundingClientRect().bottom <= 375, "Question and send button fit in landscape");
  frame.width = 375; frame.height = 667;
  q("#answer").value = "An unsent SQL answer";
  q("#all-topics").click();
  check(!q("#topic").value && !q("#material").value, "Successful opening clears setup");
  check(q("#resume-topic").innerText === "Continue SQL" && q("#resume-topic").getBoundingClientRect().bottom < 667, "Continue visible on phone");
  q("#topic").value = "French";
  q("#start").click();
  await until(() => !q("#answer").disabled, "Second topic");
  check(!q("#answer").value, "New subject starts with an empty answer");
  q("#all-topics").click();
  await load(mock);
  openTopic("SQL");
  check(q("#answer").value === "An unsent SQL answer", "Return to the saved draft after reloading");
  q("#send").click();
  await until(() => !q("#answer").disabled, "Answer submission");
  const mark = q("small.feedback");
  check(mark && parseFloat(frame.contentWindow.getComputedStyle(mark).fontSize) >= 14 && frame.contentWindow.getComputedStyle(mark).textAlign !== "right", "Feedback stays readable");
  q("#all-topics").click();
  openTopic("SQL");
  check(!q("#answer").value, "Submitted draft cleared");

  // An older saved topic with a level-4 goal, ready for spaced review.
  const storage = frame.contentWindow.localStorage;
  const topics = JSON.parse(storage.getItem("socratic-tutor.topics.v1"));
  const saved = Object.values(topics).find(t => t.topic === "SQL");
  saved.target = 4; saved.phase = "complete"; saved.updatedAt = Date.now() + 1000;
  saved.subskills.forEach(s => { s.level = 4; s.lastAt = Date.now() - 12 * 86400000; });
  const newest = Object.values(topics).find(t => t.topic === "French");
  newest.updatedAt = saved.updatedAt + 1000;
  storage.setItem("socratic-tutor.topics.v1", JSON.stringify(topics));
  await load(mock);
  check(/^Review [1-9][0-9]* due$/.test(q("#resume-due").textContent), "Resume shows due reviews");
  check(q("#resume-topic").textContent.includes("French"), "Latest lesson differs from the overdue one");
  openTopic("SQL");
  check(q("#map-head .total").textContent === saved.subskills.length + " of " + saved.subskills.length + " skills at goal", "Completed topic shows the chosen goal");
  check(!q(".material-view").open, "Source stays closed during recall");
  choose(".tools select", "dark");
  check(doc.documentElement.dataset.theme === "dark", "Appearance control selects dark");
  check(q(".material-view pre").textContent.includes("Window functions keep the rows."), "Original source available in map");
  q("#all-topics").click();
  q("#resume-due").click();
  await until(() => !q("#answer").disabled && q("#thread-in").innerText.includes("Start review of s1"), "One tap starts the selected review without grading navigation");
  frame.width = 1280;
  await until(() => q("#map-body").getClientRects().length && q(".talk").getClientRects().length, "Desktop retains both panes");

  // Two standalone tabs share one answer draft. The second tab's save must keep the first tab's text.
  const frameB = document.createElement("iframe");
  frameB.width = 390; frameB.height = 844;
  document.body.append(frameB);
  const loadedB = new Promise(resolve => { frameB.onload = resolve; });
  frameB.srcdoc = page.replace("<head>", () => "<head><script>" + mock + "<" + "/script>");
  await loadedB;
  const docB = frameB.contentDocument;
  const qb = sel => docB.querySelector(sel);
  await until(() => qb("#shelf-sub") && qb("#shelf-sub").textContent !== "Loading your topics\u2026" && qb("#start").textContent.indexOf("Connecting") < 0, "Second tab ready");
  const openB = name => {
    const button = Array.from(docB.querySelectorAll(".topic")).find(b => b.querySelector(".t-name").textContent === name);
    check(button, "Second tab missing " + name);
    button.click();
  };
  const draftKey = "socratic-tutor.draft.answer." + saved.id;
  const conflictKey = "socratic-tutor.draft.conflict.answer." + saved.id;
  const store = () => frame.contentWindow.localStorage;
  openTopic("SQL");
  openB("SQL");
  await until(() => !q("#answer").disabled && !qb("#answer").disabled, "Both tabs open SQL");
  q("#answer").value = "Alpha from tab A";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(store().getItem(draftKey) === "Alpha from tab A", "First tab saves its draft");
  qb("#answer").value = "Beta from tab B";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(store().getItem(draftKey) === "Beta from tab B" && store().getItem(conflictKey) === "Alpha from tab A", "Second tab keeps both drafts");
  frame.contentWindow.dispatchEvent(new StorageEvent("storage", {key: draftKey, newValue: "Beta from tab B", oldValue: "Alpha from tab A", storageArea: store()}));
  check(q("#answer").value === "Alpha from tab A" && q("#talk-notice").textContent.includes("other draft"), "First tab keeps its text and offers the other");
  q("#answer").value = "Beta from tab B";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(q("#answer").value === "Beta from tab B" && !q("#talk-notice").textContent.includes("Beta from tab B"), "The box is not offered as its own other draft");
  q("#answer").value = "Same new sentence";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  qb("#answer").value = "Same new sentence";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(!store().getItem(conflictKey), "The parked sentence is dropped once both tabs have left it");
  q("#answer").value = "Alpha from tab A";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  store().setItem(draftKey, "Beta from tab B");
  store().setItem(conflictKey, "Alpha from tab A");
  frame.contentWindow.dispatchEvent(new StorageEvent("storage", {key: draftKey, newValue: "Beta from tab B", oldValue: "Alpha from tab A", storageArea: store()}));
  check(q("#answer").value === "Alpha from tab A", "First tab keeps the text it showed");
  check(store().getItem(draftKey) === "Beta from tab B", "Second tab draft is the saved copy");
  check(store().getItem(conflictKey) === "Alpha from tab A", "Displaced draft is kept");
  q("#all-topics").click();
  check(store().getItem(draftKey) === "Beta from tab B" && store().getItem(conflictKey) === "Alpha from tab A", "Leaving a stale tab does not overwrite");
  openTopic("SQL");
  check(q("#answer").value === "Beta from tab B" && q("#talk-notice").textContent.includes("other draft") && store().getItem(conflictKey) === "Alpha from tab A", "Return shows the saved draft and keeps the other text");
  check(store().getItem(draftKey) === "Beta from tab B" && store().getItem(conflictKey) === "Alpha from tab A", "Keys before reload");
  await load(mock);
  if (!q("#course") || q("#course").hidden) openTopic("SQL");
  check(q("#answer").value === "Beta from tab B" && q("#talk-notice").textContent.includes("other draft") && store().getItem(conflictKey) === "Alpha from tab A", "Reload shows the saved draft and keeps the other text");
  const useOther = Array.from(q("#talk-notice").querySelectorAll("button")).find(b => b.textContent === "Use the other draft");
  check(useOther && !Array.from(q("#talk-notice").querySelectorAll("button")).some(b => /Keep this draft/.test(b.textContent)), "Only Use the other draft is offered");
  check(useOther.getBoundingClientRect().height >= 44, "Use the other draft is at least 44px");
  useOther.focus();
  check(doc.activeElement === useOther, "Use the other draft is keyboard reachable");
  useOther.dispatchEvent(new KeyboardEvent("keydown", {key:" ", bubbles:true, cancelable:true}));
  check(q("#answer").value === "Alpha from tab A" && store().getItem(draftKey) === "Alpha from tab A", "Space uses the other draft");
  check(store().getItem(conflictKey) === "Beta from tab B", "Switching keeps the draft that was replaced");
  store().removeItem(conflictKey);
  q("#answer").value = "Same words";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  qb("#answer").value = "Same words";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(store().getItem(draftKey) === "Same words" && !store().getItem(conflictKey), "Identical drafts are not a conflict");
  qb("#answer").value = "";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  frame.contentWindow.dispatchEvent(new StorageEvent("storage", {key: draftKey, newValue: null, oldValue: "Same words", storageArea: store()}));
  check(!q("#answer").value && !store().getItem(draftKey), "A cleared draft leaves the other tab");
  q("#all-topics").click();
  check(!store().getItem(draftKey), "Leaving after a clear does not restore the draft");
  store().setItem(draftKey, "Old plain draft");
  openTopic("SQL");
  check(q("#answer").value === "Old plain draft" && !q("#talk-notice").textContent.includes("different draft"), "Old string drafts still restore");
  q("#answer").value = "Saved sentence";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  qb("#answer").value = "Parked sentence";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(store().getItem(draftKey) === "Parked sentence" && store().getItem(conflictKey) === "Saved sentence", "A second sentence displaces the first");
  qb("#answer").value = "";
  qb("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  frame.contentWindow.dispatchEvent(new StorageEvent("storage", {key: draftKey, newValue: null, oldValue: "Parked sentence", storageArea: store()}));
  check(q("#answer").value === "Saved sentence", "Clearing the saved box leaves the other sentence");
  check(store().getItem(draftKey) === "Saved sentence", "The other sentence is written back");
  check(store().getItem(conflictKey) === "Saved sentence", "The clear does not delete the parked copy");
  await load(mock);
  if (!q("#course") || q("#course").hidden) openTopic("SQL");
  check(q("#answer").value === "Saved sentence", "Reload keeps the sentence that was not cleared");
  store().setItem(conflictKey, "Left parked");
  q("#answer").value = "Sent sentence";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  q("#send").click();
  await until(() => q("#thread").innerText.includes("Sent sentence") && !q("#answer").value, "Sent the visible sentence");
  check(store().getItem(conflictKey) === "Left parked", "Sending does not drop the other sentence");
  check(q("#answer").value === "", "The parked sentence is not submitted as the next answer");
  frame.width = 375; frame.height = 667;
  await until(() => frame.contentWindow.innerHeight === 667, "Short phone viewport");
  const parked = "A parked sentence that would hide the question. ".repeat(24);
  store().setItem(draftKey, "Visible saved draft");
  store().setItem(conflictKey, parked);
  openTopic("SQL");
  frame.contentWindow.dispatchEvent(new StorageEvent("storage", {key: conflictKey, newValue: parked, storageArea: store()}));
  const threadBox = q("#thread").getBoundingClientRect();
  const tutorBodies = q("#thread").querySelectorAll(".msg.tutor .body");
  const questionBox = tutorBodies[tutorBodies.length - 1].getBoundingClientRect();
  check(questionBox.height > 0 && questionBox.bottom > threadBox.top && questionBox.top < threadBox.bottom, "Question intersects the thread at 375x667");
  check(!q(".draft-other") && q("#talk-notice").textContent.includes("Use the other draft"), "The other draft stays reachable without a quote");
  const questionLine = tutorBodies[tutorBodies.length - 1].querySelector("p:last-of-type") || tutorBodies[tutorBodies.length - 1];
  const questionLineBox = questionLine.getBoundingClientRect();
  check(questionLineBox.top >= threadBox.top - 1 && questionLineBox.bottom <= threadBox.bottom + 1, "Question 1 is fully inside the thread at 375x667");
  frame.width = 320; frame.height = 568;
  await until(() => frame.contentWindow.innerWidth === 320, "Narrow phone viewport");
  await until(() => {
    const th = q("#thread").getBoundingClientRect();
    const line = q("#thread").querySelectorAll(".msg.tutor .body");
    const box = (line[line.length - 1].querySelector("p:last-of-type") || line[line.length - 1]).getBoundingClientRect();
    return box.top >= th.top - 1 && box.bottom <= th.bottom + 1;
  }, "Question 1 settles inside the 320px thread");
  const narrowThread = q("#thread").getBoundingClientRect();
  const narrowQuestion = q("#thread").querySelectorAll(".msg.tutor .body");
  const narrowBox = narrowQuestion[narrowQuestion.length - 1].getBoundingClientRect();
  check(narrowBox.height > 0 && narrowBox.bottom > narrowThread.top && narrowBox.top < narrowThread.bottom, "Question intersects the thread at 320x568");
  const narrowLine = (narrowQuestion[narrowQuestion.length - 1].querySelector("p:last-of-type") || narrowQuestion[narrowQuestion.length - 1]).getBoundingClientRect();
  check(narrowLine.top >= narrowThread.top - 1 && narrowLine.bottom <= narrowThread.bottom + 1, "Question 1 is fully inside the thread at 320x568");
  check(q(".draft-use").getBoundingClientRect().height >= 44, "Draft action stays at least 44px on a short phone");
  frame.width = 1280; frame.height = 800;
  await until(() => frame.contentWindow.innerWidth === 1280, "Desktop width restored");
  const live = store();
  const nativeSet = live.setItem.bind(live);
  live.setItem = () => { throw Error("blocked"); };
  q("#answer").value = "Still in the box";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  check(q("#answer").value === "Still in the box", "Blocked storage keeps the visible draft");
  live.setItem = nativeSet;
  store().removeItem(draftKey);
  store().removeItem(conflictKey);
  const gone = JSON.parse(store().getItem("socratic-tutor.topics.v1"));
  delete gone[saved.id];
  store().setItem("socratic-tutor.topics.v1", JSON.stringify(gone));
  openTopic("SQL");
  q("#answer").value = "Stale keystroke after delete";
  q("#answer").dispatchEvent(new Event("input", {bubbles:true}));
  q("#all-topics").click();
  check(!store().getItem(draftKey) && !store().getItem(conflictKey), "A stale keystroke does not leave a draft for a deleted topic");
  check(!JSON.parse(store().getItem("socratic-tutor.topics.v1") || "{}")[saved.id], "Navigation does not restore a deleted topic");
  frameB.remove();

  // Two fresh page instances share only an in-memory stand-in for the Mac.
  page = page.replace("<head>", '<head><meta name="tutor-storage" content="shared">');
  let rows = [], offline = false, failSave = false, forkSave = false, failHint = false, calls = 0;
  window.hostRequest = async (route, opts) => {
    check(opts.headers["X-Tutor-Client"] === "shared", "Shared client identifies its requests");
    if (route === "/__tutor/cli") {
      if (failHint) return new Response("", {status:503});
      calls++;
      check(JSON.parse(opts.body).cli === "codex", "Use the Mac model");
      const state = { subskills: [{id:"s1",name:"Partitions"}], focus:"s1" };
      const say = calls >= 3 ? "**First line** with `code`\n\n" + "A long explanation with concrete examples. ".repeat(150) + "\n\nLast line?" : "What is a partition?";
      const delta = say + "\n<<<STATE>>>\n" + JSON.stringify(state);
      return new Response(JSON.stringify({ delta }) + "\n" + JSON.stringify({done:true}) + "\n");
    }
    check(route === "/__tutor/topics", "Only expected shared routes");
    if (offline || (opts.body && failSave)) throw Error("Mac offline");
    if (!opts.body) return Response.json(rows);
    const change = JSON.parse(opts.body);
    const row = {version:"turn-" + calls, topic: change.topic};
    if (forkSave) {
      const copy = {version:row.version,topic:{...change.topic,id:"recovered-topic",topic:"Shared lesson (recovered copy)"}};
      rows = [rows[0],copy]; return Response.json({...copy,original:rows[0]});
    }
    rows = [row];
    return Response.json(row);
  };
  const host = "window.fetch = parent.hostRequest;";
  await load(host);
  check(q("#connect").hidden && !q("#start").disabled, "Mac supplies the connection");
  q("#topic").value = "Shared lesson"; q("#start").click();
  await until(() => rows.length && q("#save").textContent.includes("Saved on your Mac"), "First device saves on Mac");
  rows[0].topic.material = "none"; // A save from the affected version.
  const savedLog = JSON.stringify(rows[0].topic.log);
  await load(host);
  check(!q("#course").hidden, "Standalone reopens its last lesson");
  check(q("#talk-notice").textContent.includes("source text is missing"), "Damaged topic still loads with its question");
  q("#restore-source").closest("details").querySelector("summary").click();
  const source = "I want to study intervals. A perfect fifth spans seven semitones.";
  q("#restore-source").value = source;
  q("#restore-text").click();
  await until(() => rows[0].topic.material.text === source && !q("#restore-source"), "Reattach source on the Mac");
  check(JSON.stringify(rows[0].topic.log) === savedLog && calls === 1, "Restoring text preserves the conversation");
  const older = {...rows[0].topic, updatedAt:1, log:[{r:"u",t:"An older question"}]};
  rows[0].topic.material = "none";
  await load(host);
  q("#all-topics").click();
  const transfer = new DataTransfer();
  transfer.items.add(new File([JSON.stringify({topics:[older]})], "topics.json", {type:"application/json"}));
  q("#import-file").files = transfer.files;
  q("#import-file").dispatchEvent(new Event("change"));
  await until(() => rows[0].topic.material.text === source && q("#save").textContent.includes("Saved on your Mac"), "Older export restores the source");
  check(JSON.stringify(rows[0].topic.log) === savedLog && rows[0].topic.updatedAt > older.updatedAt, "Import keeps current progress");
  q("#resume-topic").click();
  frame.contentWindow.history.back();
  await until(() => !q("#home").hidden, "Browser Back returns to lessons");
  q("#resume-topic").click();
  check(q("#thread-in").innerText.includes("What is a partition?"), "Second page resumes the same question");
  const win = frame.contentWindow;
  const oldReply = q("#thread-in .msg.tutor");
  offline = true;
  win.dispatchEvent(new Event("focus"));
  await until(() => q("#talk-notice").textContent.includes("reach your Mac"), "Offline notice in lesson");
  check(!q("#answer").disabled && q("#send").disabled, "Can draft while offline");
  check(oldReply === q("#thread-in .msg.tutor"), "Poll preserves reply DOM");
  q("#answer").value = "My draft"; q("#answer").dispatchEvent(new Event("input"));
  check(win.localStorage.getItem("socratic-tutor.draft.answer." + rows[0].topic.id) === "My draft", "Draft saved during input");
  offline = false; win.dispatchEvent(new Event("online"));
  await until(() => !q("#send").disabled, "Automatically reconnect with a draft");
  rows[0].version = "elsewhere";
  rows[0].topic.log.push({r:"a", t:"A different question?"});
  q("#send").click();
  await until(() => q("#talk-notice").textContent.includes("moved on another device"), "Stale draft requires rereading");
  check(calls === 1 && q("#answer").value === "My draft" && q("#thread-in").innerText.includes("A different question?"), "Stale send keeps draft without spending a reply");
  failSave = true; q("#send").click();
  await until(() => q("#save").textContent.includes("Not saved"), "Save failure kept locally");
  check(!q("#answer").disabled, "Failed save permits typing");
  const lastReply = q("#thread-in").lastElementChild;
  failSave = false; win.dispatchEvent(new Event("online"));
  await until(() => q("#save").textContent.includes("Saved on your Mac"), "Automatic save retry");
  check(q("#thread-in").lastElementChild === lastReply && calls === 2, "Save retry keeps the thread and does not call the model");
  for (const [width,height] of [[375,667],[390,844]]) {
    frame.width = width; frame.height = height;
    await until(() => win.innerWidth === width, "Phone viewport resized");
    const colors = new Set();
    for (const theme of ["light","dark"]) {
      doc.documentElement.dataset.theme = theme;
      colors.add(win.getComputedStyle(doc.body).backgroundColor);
      check(doc.documentElement.scrollWidth <= width, "No horizontal overflow in " + theme);
      check(q("#send").getBoundingClientRect().height >= 44 && q("#map-toggle").getBoundingClientRect().height >= 44, "Phone tap targets");
      check(parseFloat(win.getComputedStyle(q("#material")).fontSize) >= 16, "Phone material font");
      check(!q(".under").getClientRects().length, "Shared model footer hidden");
    }
    check(colors.size === 2, "Both phone palettes render");
  }
  const nativeMatch = win.matchMedia.bind(win);
  win.matchMedia = query => query === "(pointer: coarse)" ? {matches:true} : nativeMatch(query);
  q("#answer").value = "Two lines";
  check(q("#answer").dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",cancelable:true})), "Touch Return is a newline");
  q("#answer").dispatchEvent(new Event("input"));
  const actions = Array.from(q("#quick").querySelectorAll("button"));
  const hint = actions.find(b => b.textContent === "Hint");
  check(!hint.disabled && actions.filter(b => b !== hint).every(b => b.disabled), "Only Hint is available with a draft");
  failHint = true;
  hint.click();
  const draftButton = () => Array.from(q("#thread-in").querySelectorAll("button")).find(b => b.textContent === "Back to my draft");
  await until(draftButton, "Failed hint offers a return to the draft");
  draftButton().click();
  check(q("#answer").value === "Two lines" && !q("#answer").disabled, "Failed hint preserves the partial answer");
  failHint = false;
  Array.from(q("#quick").querySelectorAll("button")).find(b => b.textContent === "Hint").click();
  await until(() => calls === 3 && !q("#send").disabled && q("#save").textContent.includes("Saved on your Mac"), "Hint received");
  check(q("#answer").value === "Two lines" && win.localStorage.getItem("socratic-tutor.draft.answer." + rows[0].topic.id) === "Two lines", "Hint preserves the typed draft");
  check(rows[0].topic.log.at(-2).t === "Hint", "Only the hint request was submitted");
  forkSave = true;
  check(!q("#answer").dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",ctrlKey:true,cancelable:true})), "Control-Enter sends on touch");
  await until(() => calls === 4 && q("#talk-notice").textContent.includes("recovered copy"), "Concurrent edits explained in the lesson");
  const long = Array.from(q("#thread-in").querySelectorAll(".msg.tutor")).pop();
  check(long.offsetHeight > q("#thread").clientHeight && Math.abs(long.getBoundingClientRect().top - q("#thread").getBoundingClientRect().top) < 3,
    "Long reply starts at its first line");
  check(q("#announcement").textContent.startsWith("First line with code"), "Completed reply announced without Markdown delimiters");
  frame.height = 350;
  await until(() => win.innerHeight === 350, "Keyboard-sized viewport");
  q("#answer").focus();
  check(q("#thread").clientHeight >= 130 && q("#send").getBoundingClientRect().bottom <= 350, "Question stays readable while typing: " + JSON.stringify([q("#thread").clientHeight, q("#send").getBoundingClientRect().bottom, doc.body.className, win.visualViewport.height, win.visualViewport.scale, doc.activeElement.id]));
  q("#answer").blur();
  rows = [];
  frame.contentWindow.dispatchEvent(new Event("focus"));
  await until(() => !q("#home").hidden && q("#resume").hidden, "Remote deletion refreshes the open lesson");

}

function run() {
  const browser = process.argv[2] || process.env.CHROME_BIN;
  assert(browser, "Pass a Chromium executable or set CHROME_BIN");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-ui-"));
  try {
    const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8").replace(/<link\b[^>]*>/g, "");
    const mock = fs.readFileSync(path.join(__dirname, "../tools/claude_mock.js"), "utf8");
    const literal = value => JSON.stringify(value).replace(/</g, "\\u003c");
    const harness = `<!doctype html><meta http-equiv="Content-Security-Policy" content="connect-src 'none'; font-src 'none'">
      <iframe width="375" height="667"></iframe><output id="result">Pending</output>
      <script>(${exercise})(${literal(page)}, ${literal(mock)}).then(
        () => result.textContent = "Passed", e => result.textContent = e.stack || String(e));</script>`;
    const file = path.join(dir, "test.html");
    fs.writeFileSync(file, harness);
    const result = spawnSync(browser, ["--headless", "--disable-background-networking", "--disable-component-update",
      "--no-first-run", "--user-data-dir=" + path.join(dir, "profile"), "--virtual-time-budget=30000",
      "--dump-dom", pathToFileURL(file).href], { encoding: "utf8", timeout: 45000, maxBuffer: 4e6 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    const output = /<output id="result">([\s\S]*?)<\/output>/.exec(result.stdout);
    assert.equal(output && output[1], "Passed", output ? output[1] : "Missing browser output");
    console.log("All offline UI checks passed.");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
run();
