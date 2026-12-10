const OfficialRules = (() => {
  const URL = "https://cdn.shopify.com/s/files/1/0491/7225/0789/files/rules.json";
  const TIMEOUT_MS = 4000;
  const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

  function parse(data) {
    if (!data || !data.terms || !Array.isArray(data.terms.beneficial) ||
        !Array.isArray(data.terms.harmful) || !Array.isArray(data.reference_groups) ||
        !Array.isArray(data.sections)) throw new Error("Unrecognized official rules format");
    const entries = [];
    function add(name, id, category, text, aliases = [], page = null, blocks = null, badge = "") {
      if (typeof name !== "string" || !name.trim() || typeof id !== "string" || !id.trim() ||
          typeof text !== "string") throw new Error("Invalid official rule entry");
      entries.push({ name, id, category, text, aliases, page, badge, blocks: blocks || [{ type: "p", text }] });
    }
    [["beneficial", "Beneficial status effects"], ["harmful", "Harmful status effects"]].forEach(([key, category]) => {
      data.terms[key].forEach((term) => add(term.name, term.id, category, term.text, [], term.page, null, term.badge));
    });
    data.reference_groups.forEach((group) => {
      if (!Array.isArray(group.terms) || !Array.isArray(group.notes) || typeof group.title !== "string") {
        throw new Error("Invalid official reference group");
      }
      if (group.terms.length) {
        group.terms.forEach((term) => add(term.name, term.id, group.title, term.text,
          term.name === "Duel Wield" ? ["Dual Wield"] : [], term.page || group.page));
      } else {
        add(group.title, group.id, "Quick reference", group.notes.join(" "),
          group.id === "reference-hots-and-dots" ? ["HoTs and DoTs", "HoT", "DoT"] : [],
          group.page, group.notes.map((text) => ({ type: "p", text })));
      }
    });
    data.sections.filter((section) => section.key !== "reference").forEach((section) => {
      if (!Array.isArray(section.blocks) || typeof section.title !== "string") throw new Error("Invalid official rules section");
      let current = null;
      const headings = [];
      section.blocks.forEach((block, index) => {
        if (block.t === "h" && typeof block.x === "string" && typeof block.id === "string") {
          current = { name: block.x, id: block.id, category: section.title, text: "", aliases: [], section: true, page: block.p, blocks: [] };
          entries.push(current);
          headings.push({ entry: current, index, level: block.lvl });
        } else if (current && (block.t === "p" || block.t === "li") && typeof block.x === "string") {
          current.text += ` ${block.x}`;
          current.blocks.push({ type: block.t, text: block.x });
          if (!current.page) current.page = block.p;
        }
      });
      headings.filter((heading) => !heading.entry.blocks.length && Number.isFinite(heading.level)).forEach((heading) => {
        for (let index = heading.index + 1; index < section.blocks.length; index += 1) {
          const block = section.blocks[index];
          if (block.t === "h" && block.lvl <= heading.level) break;
          if (["h", "p", "li"].includes(block.t) && typeof block.x === "string") {
            heading.entry.blocks.push({ type: block.t, text: block.x });
          }
        }
      });
    });
    if (!data.terms.beneficial.length || !data.terms.harmful.length || !entries.length) {
      throw new Error("Official rules are incomplete");
    }
    return entries;
  }

  function matches(entries, query, selectedNames) {
    if (selectedNames) {
      const names = selectedNames.map(slug);
      return entries.filter((entry) => !entry.section &&
        [entry.name, ...entry.aliases].some((name) => names.includes(slug(name))));
    }
    const term = query.trim().toLowerCase();
    return entries.filter((entry) => (!entry.section || term) &&
      [entry.name, entry.category, entry.text, ...entry.aliases].some((value) => value.toLowerCase().includes(term)));
  }

  async function lookup({ cached, query, selectedNames, signal, fetchFn = fetch }) {
    let entries = cached;
    let result = entries ? matches(entries, query, selectedNames) : [];
    if (result.length) return { entries, result, reason: null };
    let lastError = null;
    const attempts = cached ? 1 : 2;
    for (let i = 0; i < attempts; i += 1) {
      if (signal.aborted) throw new DOMException("Lookup cancelled", "AbortError");
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetchFn(URL, { cache: "no-cache", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        entries = parse(await response.json());
        result = matches(entries, query, selectedNames);
        if (result.length) return { entries, result, reason: null };
        lastError = null;
      } catch (error) {
        if (signal.aborted) throw error;
        lastError = error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      }
    }
    return { entries, result: [], reason: lastError ? "unavailable" : "not-found" };
  }

  return { lookup, parse, matches };
})();

if (typeof module !== "undefined" && module.exports) module.exports = OfficialRules;
