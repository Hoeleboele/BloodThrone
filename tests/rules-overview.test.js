const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("the printable icon reference shows every available icon with its label", () => {
  const root = path.join(__dirname, "..");
  const html = fs.readFileSync(path.join(root, "rules-overview.html"), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const items = [];
  const document = {
    body: {},
    createTreeWalker: () => ({ nextNode: () => false }),
    createElement: () => ({ children: [], append(...children) { this.children.push(...children); } }),
    createTextNode: (text) => text,
    querySelector: () => ({ append: (item) => items.push(item) }),
  };
  vm.runInNewContext(script, { document, NodeFilter: { SHOW_TEXT: 4 } });

  const assets = fs.readdirSync(path.join(root, "icons")).filter((name) => name.endsWith(".png")).sort();
  assert.deepEqual(items.map((item) => `${item.children[1]}.png`).sort(), assets);
  for (const item of items) {
    assert.equal(item.children[0].src, `icons/${encodeURIComponent(item.children[1])}.png`);
    assert.equal(item.children[0].alt, "");
  }
});
