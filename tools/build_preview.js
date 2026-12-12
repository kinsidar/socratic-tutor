// Builds an offline preview: the page plus stand-ins for Claude and the desktop capability.
// Usage: node tools/build_preview.js index.html tools/claude_mock.js tools/desktop_mock.js <out.html>
const fs = require("fs");
const [page, claudeMock, deskMock, out] = process.argv.slice(2);
const html = fs.readFileSync(page, "utf8");
const inject = [deskMock, claudeMock].map((f) => "<script>\n" + fs.readFileSync(f, "utf8") + "</script>\n").join("");
if (!html.includes("<head>\n")) throw new Error("<head> not found");
fs.writeFileSync(out, html.replace("<head>\n", "<head>\n" + inject));
console.log("wrote", out, fs.statSync(out).size, "bytes");
