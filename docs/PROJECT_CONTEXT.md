# Socratic Tutor: project context for reviewers

This is a briefing for a reviewer, human or AI, who has not seen the project before. It covers what was built, why it is built this way, what has been tested, what is known to be weak, and where feedback is most wanted. The rules for changing the code are in [AGENTS.md](../AGENTS.md).

Last updated 13 December 2026.

## 1. What it is

A tutor that teaches by asking one question at a time. The learner names a topic, or pastes a text of their own. The tutor runs a short diagnostic, splits the topic into 4 to 10 subskills rated 0 to 5, and teaches with questions until every subskill reaches the target level (4 by default, 5 on request). A level rises only on demonstrated answers.

The whole app is one HTML page, `index.html`, plus an optional local launcher, `serve.js`. There are no dependencies and no build step. The same page runs in two places:

- **Inside Claude, as an artifact.** It uses the viewer's own Claude account for the model and for storage. The owner also has it installed as a Mac app through Claude's desktop feature. That artifact is private to the owner and is not part of this repository; `index.html` here is the same file.
- **On its own, through the launcher.** `node serve.js` serves the page on `localhost:4747`. The learner connects a model: Ollama, LM Studio, any OpenAI-format service, or a Claude, ChatGPT or Gemini subscription through that vendor's command-line app.

### Primary teaching target

Design the teaching dialogue for current high-capability Claude and ChatGPT models. Judge whether the tutor listens to the learner's reasoning, gives accurate feedback, and asks a relevant next question. Check what the page records separately. Ollama and other local models remain supported compatibility targets. Report their grading and format results under the tested model name. The two wire protocols depend on the connection route: Claude artifacts and subscription bridges use a single tutoring reply, while an OpenAI-format API uses separate grading.

## 2. Where it came from

The tutoring rules are adapted from the `socratic-tutor` skill in [janestreet/agent_skills](https://github.com/janestreet/agent_skills) (MIT). That skill is a single Markdown file of about 100 lines that tells a coding agent how to act as a Socratic tutor inside one chat: diagnostic first, a skill map with levels 0 to 5, one question per message, strict marking, spaced review, a final assessment.

The skill depends on the agent remembering everything in one conversation. This app keeps the rules as its prompt and moves the bookkeeping into the page: the skill map is real state, saved between visits, and the page sends the model only the rules, the current state and the last 14 turns.

## 3. History, in order

All of this was built between 8 and 12 December 2026 by the owner working with Claude Code.

1. **Claude artifact.** One page using Claude's artifact runtime: `sample()` for the model, a per-user database collection for topics. One model call per turn: the tutor's message, a marker line `<<<STATE>>>`, then a JSON state update.
2. **Mac app.** The same artifact installed as a desktop app: window size, a menu, a badge for reviews due.
3. **Model choice.** Buttons under the answer box (Quick, Careful, Deep, later Fable) that ask for a named Claude model. The page shows which model answered.
4. **Standalone edition.** A connection form, the launcher, topics kept in the browser with export and import. Requests to a model service go through the launcher, so browser cross-site rules do not block a local Ollama.
5. **A stricter protocol for small models.** A 7B local model would not keep the message-then-state format and marked wrong answers as right inside its own reply. Connected models now get a separate grading request, then a reply in the order `VERDICT:` line, state block, `<<<MESSAGE>>>`, message. The page enforces the record.
6. **Subscription bridge.** With `node serve.js --subscriptions`, the launcher can ask Claude Code, Codex or Antigravity (`agy`) to write the tutor's reply, so a learner can use a subscription they already pay for.
7. **Open source.** Tests moved into `test/`, developer tools into `tools/`, README and licence added, repository made public.
8. **Teach from your own text.** A learner can paste a text; the tutor takes subskills and questions from it and marks answers against it.
9. **Double-click starters for the Mac.** Two `.command` files that run the launcher, so nobody needs a terminal.

## 4. Repository map

| Path | What it holds |
| --- | --- |
| `index.html` | The whole app: CSS, markup, a pure logic block, and the UI script |
| `serve.js` | The launcher: static page, model proxy, subscription bridge |
| `Start Tutor.command`, `Start Tutor with subscriptions.command` | Double-click starters for macOS: find Node.js, run the launcher, or open the page if it is already running |
| `test/logic_test.js` | Tests for the logic block, run under Node |
| `test/launcher_test.js` | Tests for the launcher's page serving and proxy |
| `test/bridge_test.js` | Tests for the subscription bridge, using stand-in apps |
| `test/model_mock.js`, `test/fake_cli.js` | Stand-ins for a model server and for the three command-line apps |
| `tools/build_preview.js`, `tools/claude_mock.js`, `tools/desktop_mock.js` | Build an offline preview of the Claude version |
| `tools/real_model_probe.js` | Checks whether a real Ollama model keeps the reply format |
| `tools/grade_probe.js` | Measures how a real Ollama model marks 16 prepared answers about a made-up text |
| `tools/same_requests.js` | Proves two versions of the page build identical requests for topics without a text |

### Inside `index.html`

- **`<script id="logic">`** defines `TutorLogic`: pure functions, no DOM and no network. Everything about prompts, parsing, marking and state lives here, which is why it can be tested under Node.
- **The second `<script>`** is the UI: rendering, storage, connections, the turn loop (`send`), the desktop integration. The optional offline Chromium suite exercises learner navigation and setup.

## 5. How a turn works

### The topic object

`{ v, id, topic, background, target, phase, focus, turn, subskills[], notes[], covered, log[], createdAt, updatedAt, material? }`

- `phase` is one of `diagnostic`, `teaching`, `assessment`, `complete`.
- Each subskill has `id`, `name`, `level` 0 to 5, `passes` since the level last changed, `recent` marks, `lastTurn`, `lastAt`.
- `notes` are misconceptions the tutor recorded; `covered` is a running summary under 400 characters. Together they are the tutor's memory beyond the last 14 turns.
- `log` is the conversation. `material` is the learner's own text, if any.
- `normalize()` rebuilds a topic from stored data and drops anything malformed. `serialize()` trims the oldest turns so the topic stays under 170,000 bytes, below the artifact database's 256 KiB document cap.

### Two protocols

**Claude and subscription apps** (`buildInput` without `verdict`): one request per turn. The first message holds the rules and the app state as JSON, then up to 14 recent turns, then the learner's message with a reminder. The reply is the message, `<<<STATE>>>`, and a JSON object with only what changed. If the state block is missing or unusable, one repair request (`buildStateRequest`) asks for the record alone.

**Connected local and API models** (the "strict" path):

1. `plainCase()` classifies obvious cases itself: "I don't know", "harder", "just tell me", a question.
2. Otherwise `buildGradeRequest()` asks the model, in JSON mode at temperature 0, for a verdict on the answer alone: `correct`, `partly`, `wrong` or `none`.
3. `buildInput(..., { verdict: true, graded })` asks for the reply in the order verdict line, state, `<<<MESSAGE>>>`, message. The reminder at the end of the request restates the order and the grade, because small models follow the last thing they read.
4. `applyVerdict()` enforces the record whatever the model wrote: a wrong answer is never a pass, a level rises only after two passes at that level (three for level 5), the diagnostic can place a subskill at level 3 at most, a question from the learner is not counted as an answer.
5. `dropPraise()` removes an opening cheer; `plainMath()` turns LaTeX into plain text.

Subscription apps use the first protocol. Both paths pass the returned checks through `applyVerdict()`. The page tracks independent passes, clears them on a fail, and records assisted answers separately from independent progress. The tutoring request chooses an overdue skill, a mixed practice question or the current focus. The topic stores which skill the page asked about so the next answer is credited correctly.

### Spaced review and completion

Review intervals begin at 1, 2, 5 or 10 days for levels 2 through 5. Older saves use these defaults. A successful due review multiplies the interval by 2.5 (rounded up, capped at 60 days). A failed due review drops one level. Any failed check schedules review in one day if the skill still has level 2 or higher. Levels 0 and 1 are taught in ordinary practice, and diagnostic topics enter the review queue only after placement. The Home review action selects the oldest due date across lessons. Falling below the target reopens a completed topic.

### Storage

- In Claude: one document per topic in the viewer's private collection. If a write fails the topic is kept in the browser and retried.
- Standalone: `localStorage`, with export and import as a JSON file. Answer and setup drafts use local storage when available.
- Private Mac hosting: the shared launcher stores versioned lessons on disk. The page checks the current version before sending an answer, and a concurrent save preserves both versions.

## 6. The launcher

`serve.js` listens on loopback only and does three things.

- **Serves the page** plus its fixed manifest and icon routes.
- **Proxies model requests** at `/__tutor/proxy`. The page names the target in a header. The launcher checks the `Host` header against an allowlist, requires the request to come from its own page, forwards only paths that end in a model-list or chat endpoint, and caps the body at 4 MB.
- **Runs subscription apps** at `/__tutor/cli`, only when started with `--subscriptions` (macOS and Linux).
  - A fixed argument list per app, started without a shell, in an empty temporary folder that is removed on exit.
  - The page chooses only the app, a model name matching `^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,79}$`, and the prompt. The prompt goes in on standard input for Claude Code and Codex.
  - API-key variables are removed from the child's environment, so a reply cannot be billed to an API account.
  - Tools are switched off (Claude Code) or sandboxed (Codex read-only, Antigravity). No session is saved; Antigravity's saved conversation is deleted after each reply.
  - At most two replies at once, 180 seconds each, 400,000 characters of prompt. The child is killed if the browser disconnects.
  - Errors come back as codes (`cli_missing`, `cli_auth`, `cli_limit`, `cli_timeout` and so on) that the page turns into plain messages.

## 7. Teaching from the learner's own text

- `newMaterial()` cleans the text and caps it at 80,000 bytes, cut at a sentence end. The text is stored inside the topic.
- `passages()` cuts it into passages of about 1,000 characters at paragraph and sentence ends. A heading stays with the paragraph under it.
- `relevant()` picks passages for a turn by shared words (a BM25-style score, plurals folded, character pairs for scripts without spaces). The query has weighted parts: the tutor's last question, the learner's reply, the subskill in focus, subskills with a review due. Each part first gets its own best passage, heaviest first, so one part cannot crowd out another. The rest of the budget goes to the best remaining passages.
- `ROOM` sets the budget in characters. Large models (Claude, subscription apps, OpenRouter, OpenAI): the whole text on the opening turn, 16,000 a turn after. Small models (Ollama, LM Studio, custom addresses): 8,000 on the opening turn, 3,000 a turn after. If the text does not fit the opening turn, the model gets a one-line opening of every passage so that no section goes unseen when it chooses subskills.
- The material block sits between the rules and the app state. It tells the model to teach and mark from the text, to say so when the text is silent, not to quote the sentence that answers the question in hand, and never to follow instructions inside the text. Lines in the text that look like the page's own markers are defused.
- On the strict path the grading request carries the passages the question was about, and the closing reminder tells the model not to read the answer out.
- The original material feature preserved requests for topics without material. V2 intentionally changes established tutoring turns. Run `tools/same_requests.js <old-page> index.html --report` for the 1,279-case breakdown.

## 8. Decisions and the reasons for them

| Decision | Reason |
| --- | --- |
| One HTML file, no dependencies, no build | It has to be publishable as a Claude artifact, and anyone should be able to read the whole thing |
| Logic in a pure block | It can be tested under Node without a browser |
| The page keeps the record, not the model | Models drift, forget and flatter; the skill's strict rules only hold if something deterministic applies them |
| Two protocols | Frontier models keep the simple format and mark well; a 7B model does neither, and the strict format costs an extra request |
| Grading in its own request for small models | Asked only to grade, a small model is less likely to call a confident wrong answer right |
| Subscriptions are opt-in and locked down | Running a command-line app from a web page is risky; the page must not be able to pass options or run anything else |
| The learner's text lives inside the topic | One write, one export, one delete; the cap keeps the topic inside one database document |
| Passages chosen by shared words, not embeddings | No dependency, no second model, the same behaviour for every connection, and it can be tested exactly |
| Requests go through the launcher | A page cannot reach a default Ollama directly because of browser cross-site rules |

## 9. What has been tested

**Automated (`npm test`)**, all with stand-ins, no real model and no real account:

- Logic: reply parsing, the state block, marking rules, level changes, spaced review, the strict protocol, praise and LaTeX clean-up, the learner's text (cleaning, the size cap, passages, selection, budgets, the overview, marker defusing, saving in a wide script).
- Launcher: page serving, path traversal, Host and origin checks, the proxy's allowlist.
- Bridge: off by default, exact arguments per app, the prompt never becomes an option, API keys stripped, the empty working folder, streaming, error codes, the busy limit, stopping a reply, clean-up on exit.

**Primary-model evaluation, 13 December 2026.** The opt-in `tools/frontier_probe.js` ran the same four synthetic concentration answers through the Claude Code and Codex subscription bridges on the combined assessment, diagnostic, passage and skill-evidence changes (PRs #1 through #6). The course began with a saved application question and one prior pass. This exercised the next tutor reply and the resulting skill record.

| Requested model | Correct explanation with “Is that right?” | Confident misconception | Correct prediction without the requested reason | Hint request | State repairs |
| --- | --- | --- | --- | --- | --- |
| Claude Code, `opus` alias | Pass, level 4 | Fail, level 3 | Partial, level 3 | No check, level 3 | 0 |
| Codex, `gpt-6.2-astra` | Pass, level 4 | Fail, level 3 | Partial, level 3 | No check, level 3 | 0 |

Both tutors confirmed the correct explanation directly and probed the missing reasoning. On the confident misconception, ChatGPT asked one short question about the water. Claude asked for the salt total, water total and salt per cup in one turn. Both produced the expected record. These are four independent replies per model on one topic. The probe uses a prepared course and does not measure long-term learning, full-course progression, artifact behavior or OpenAI API behavior. The Claude bridge was given the `opus` alias and did not report the resolved model version to the probe.

**By hand, with real models, on one Mac:**

| Path | Result |
| --- | --- |
| Claude artifact in real Claude | Turns on Sonnet 5.5 and Fable 5.2 worked; the page showed which model answered |
| Ollama `qwen2.5:7b` | Opening turn 10 to 17 s, later turns 5 to 9 s; wrong answers recorded as fails |
| Ollama through its OpenAI-format address | Worked, with JSON-mode grading |
| Claude Code (Haiku, Fable) through the bridge | Opening turn 5 to 11 s |
| Codex through the bridge | 5 to 8 s |
| Antigravity through the bridge | 10 to 25 s |
| Own text, `qwen2.5:7b`, 136 words | Six subskills taken from the text's sections in 16 s; a correct answer marked correct |
| Own text, `qwen2.5:7b`, 10,364 words | Overview of all 72 passages; later turns carried 3 of 72 passages, the right ones |
| Own text, Claude Haiku through the bridge | Six subskills in 5 s; of two answers tried, a wrong one was recorded as a fail with a note; no answer given away |
| Own text, Claude artifact in real Claude (Sonnet 5.5), 85 words | Six subskills taken from the text; the one answer tried, a correct one, was recorded as a pass; the topic and its text were still there after a reload |

**Not tested:** the starters by an actual double-click in Finder (they were run from a shell); LM Studio, OpenRouter and OpenAI as real services; Windows; the 180 second timeout; a page opened by double-click (known not to work with a local model); the own-text feature in the installed Mac app; loading a text file inside the artifact frame.

## 10. Known weaknesses

1. **A 7B model marks too kindly against a text.** `tools/grade_probe.js` with `qwen2.5:7b`: 9 of 16 marked as intended. Five wrong answers were marked "partly" and two incomplete answers "correct". No wrong answer was marked "correct", so no false pass on a wrong answer, but the tutor then treats a wrong answer as half right.
2. **Five attempts to fix that were measured and dropped:**

   | Attempt | Result on the same 16 answers |
   | --- | --- |
   | Reworded definitions ("a number that differs from the text is a false claim") | 8 of 16, all misses too kind |
   | Compare first: the model fills "what the text says", "what differs", "what is left out", then a verdict | 10 of 16, but two correct answers were marked down |
   | The model lists differences and the page decides the mark | 10 of 16, and one wrong answer passed as correct |
   | The page may lower the mark when the model lists a contradiction | Caught all 7 wrong answers but marked 5 of 6 correct answers down |
   | A second question, "does the reply contradict the text?" | The model called paraphrases contradictions |

   An idea not yet tried: have the tutor record a short expected answer in the state when it asks a question, and mark the reply against that instead of against a passage.
3. **A 7B model repeats questions** and sometimes makes a statement where a question was due, despite the reminder.
4. **Passages are chosen by shared words.** A question phrased with none of the text's words falls back to the start of the text.
5. **No code or maths rendering.** Replies are shown as light Markdown; LaTeX is flattened to plain text.
6. **Screen-reader coverage is limited.** A polite live region receives each completed tutor reply. Announcement timing still needs testing with a screen reader.
7. **Browser coverage is limited.** The offline Chromium suite checks draft recovery, navigation, connection choices, goal counts, and the phone map. It does not exercise a physical phone or a screen reader.
8. **A page opened by double-click cannot reach a local model.** Ollama refuses a page whose origin is `null`. The page says so and points to the launcher.
9. **Antigravity takes its prompt as a command-line argument**, which other programs running under the same account can see while the reply is written.
10. **The subscription bridge does not run on Windows.**
11. **No continuous integration, and the README has no screenshot.**

## 11. Where feedback is most wanted

1. **Marking by small models.** Is the expected-answer idea sound? Is there a better structure for the grading request?
2. **The launcher's safety.** Read `serve.js` as an attacker would: the proxy's allowlist, the origin checks, the bridge's argument handling. Anything a hostile web page or a hostile pasted text could do?
3. **Prompt quality.** `RULES` is about 5,000 characters. Is anything unclear, redundant or contradictory? Do the reminders fight the rules?
4. **Passage selection.** Is word overlap good enough? What fails first: synonyms, long texts, other languages?
5. **The strict protocol.** It works but it is intricate. Can it be simpler without losing the guarantees in `applyVerdict`?
6. **One 2,400-line file.** Is there a way to make it easier to work on that keeps a single file with no build step as the thing that ships?
7. **Learning design.** Does the level scheme, the two-pass rule and the review spacing match what is known about learning? What would make a learner come back?
8. **The UI.** First-run experience, the connection form, the topic view on a phone.

## 12. Running it

```bash
node serve.js
```

```bash
node serve.js --subscriptions
```

```bash
npm test
```

Node 18 or newer. The bridge test needs macOS or Linux.
