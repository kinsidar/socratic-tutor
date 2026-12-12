# Socratic Tutor

A tutor that teaches by asking you one question at a time.

You name a topic. The tutor runs a short diagnostic, breaks the topic into subskills rated 0 to 5, and then teaches with questions until every subskill reaches the level you asked for. Levels are earned by answering, never handed out.

It runs on a model you already have: one on your own computer, an API key, or a Claude, ChatGPT or Gemini subscription.

The whole app is one HTML page (`index.html`) and a small launcher (`serve.js`). There are no dependencies and no build step.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/kinsidar/socratic-tutor.git
cd socratic-tutor
node serve.js
```

The launcher opens `http://localhost:4747`. Choose a model under **Connect a model**, then name a topic.

## Models it can use

| Service | What you need |
| --- | --- |
| Ollama | Ollama running, with at least one model pulled |
| LM Studio | LM Studio's local server switched on |
| Claude subscription | Claude Code installed and signed in |
| ChatGPT subscription | Codex installed and signed in (the ChatGPT desktop app for macOS includes it) |
| Gemini subscription | Antigravity's `agy` installed and signed in |
| OpenRouter, OpenAI | An API key |
| Anything else | Any address that speaks the OpenAI chat format |

The three subscription rows need the launcher started with `--subscriptions`, described below.

## Using a subscription

```bash
node serve.js --subscriptions
```

With this option the launcher can ask the command-line app you are signed in to (Claude Code, Codex or Antigravity) to write the tutor's replies. It is off unless you ask for it, and it works on macOS and Linux only.

- Each reply counts against that plan's allowance, like any other use of the app. Whether a plan permits this use is between you and the vendor.
- The launcher starts the app with a fixed set of options: one prompt in, text out, in an empty temporary folder, with tools switched off (Claude Code) or sandboxed (Codex, Antigravity).
- The page can choose only the app, a model name and the prompt. It cannot pass options or run anything else.
- API-key variables are removed from the app's environment, so a reply is never billed to an API account by accident.
- Nothing is added to your Claude Code or Codex session lists. Antigravity saves every prompt as a conversation, so the launcher deletes the one it made after each reply.
- Antigravity takes its prompt as a command-line argument, which other programs running under your account can see while the reply is being written.

## Inside Claude

The same page also runs as a Claude artifact. There it uses the viewer's own Claude account, offers four choices (Haiku, Sonnet, Opus, Fable), and saves topics to that account instead of the browser. Publish `index.html` as an artifact that declares the `sample`, `db`, `user` and `desktop` capabilities.

## How answers are checked

Large models follow the tutoring rules well. Small local models do not, so for those the page does the bookkeeping itself:

- Each answer is graded in a separate short request before the tutor replies.
- A wrong answer can never be recorded as a pass, and "I don't know" counts as wrong.
- A question or a comment from you is not counted as an answer.
- A level goes up only after two passes at that level (three for level 5).
- The diagnostic can place you at level 3 at most.
- Opening praise is removed, and LaTeX is turned into plain text.

Subscription models and Claude get the simpler protocol: one request a turn, and the model keeps the record.

## Your data

- Topics are kept in your browser. **Export topics** saves them to a file and **Import topics** loads them back.
- An API key is stored by the browser and sent only to the address you entered, through the launcher.
- The launcher listens on this computer only, serves only the page, and forwards only model-list and chat requests.

## Tests

```bash
npm test
```

This runs three scripts: the page's logic, the launcher, and the subscription routes. They use stand-in servers and stand-in apps, so they need no model and spend no allowance. The subscription test needs macOS or Linux.

`tools/` holds a builder for an offline preview of the Claude version and a probe that measures a real Ollama model against the page's own prompts.

## Known limits

- Opening `index.html` by double-click does not work with a local model: Ollama and LM Studio refuse a page opened as a file. Use the launcher.
- A 7B model sometimes repeats a question or grades a near miss too kindly. The rules above still hold.
- A subscription reply takes roughly 5 to 25 seconds.
- Tested on macOS with Ollama (`qwen2.5:7b`), Claude Code, Codex and Antigravity. LM Studio, OpenRouter, OpenAI and Windows have not been tried.

## Credits and licence

MIT, see [LICENSE](LICENSE).

The tutoring rules are adapted from the `socratic-tutor` skill in [janestreet/agent_skills](https://github.com/janestreet/agent_skills), used under the MIT License. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
