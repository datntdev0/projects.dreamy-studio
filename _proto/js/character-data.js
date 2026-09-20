window.CR = (function () {
  const SC = window.SC;
  const LB = window.LB;
  const NV = window.NV;

  const VIEWS = [
    { id: "front", label: "Front", tag: "FRONT" },
    { id: "back", label: "Back", tag: "BACK" },
    { id: "side", label: "Side", tag: "SIDE" },
    { id: "tq", label: "3/4 half body", tag: "3/4 UPPER" },
  ];
  const ROLES = [
    { id: "main", label: "Main" },
    { id: "support", label: "Supporting" },
    { id: "extra", label: "Extras" },
  ];
  const FREE = "free";
  const STYLES = [
    { id: FREE, name: "Freestyle (no preset)", text: "" },
    { id: "oil", name: "Dark oil painting", lib: "Dark oil-painting style", text: "oil painting, heavy impasto, chiaroscuro, desaturated blues, warm lamplight accents" },
    { id: "concept", name: "Semi-realistic concept art", text: "semi-realistic character concept art, clean line, soft painterly shading, muted palette" },
    { id: "anime", name: "Anime cel-shaded", text: "anime character design, cel shading, clean line art, flat colors" },
    { id: "storybook", name: "Watercolor illustration", text: "watercolor storybook illustration, soft edges, paper texture, gentle colors" },
  ];
  const PROVIDERS = [
    { id: "gemini", name: "Gemini CLI (Imagen)", ok: true, per: 0.04, mins: 0.4 },
    { id: "comfy", name: "ComfyUI (runs on this machine)", ok: true, per: 0, mins: 1.6, note: "No cost, slower" },
    { id: "codex", name: "Codex CLI", ok: false, per: 0.05, mins: 0.5, note: "Not installed on this machine" },
  ];
  const BASE_TEXT = "a plain short-sleeved white t-shirt and plain white shorts, barefoot, no accessories";
  const NEG = "text, watermark, extra limbs, deformed hands, cropped, multiple characters, busy background";
  const SHEET_LAYOUT = "Single wide character design sheet, four views side by side: front full body, back full body, side profile full body, three-quarter upper body. Plain grey background, no text.";

  const SAMPLE = {
    E01: {
      role: "main",
      look: "A woman around 30, lean and wiry. Angular wind-weathered face, steady resolute gaze, long dark hair tied back.",
      outfit: "Heavy dark sea-teal wool coat, leather brown boots, carries a brass oil lantern.",
    },
    E02: {
      role: "main",
      look: "A thin, slender man in his forties. Long pale face, wary eyes, neatly combed grey-streaked hair.",
      outfit: "Long grey coat over a charcoal waistcoat, a parchment beige ledger pressed to his chest.",
    },
    E03: {
      role: "support",
      look: "A tall woman in her mid fifties, upright posture. Stern sharp-featured pale face, silver hair in a high bun.",
      outfit: "Black high-collared velvet gown with wine red lining, sun gold sunburst brooch.",
    },
    E04: {
      role: "extra",
      look: "A small, stooped elderly woman. Deeply lined face, sharp eyes, grey hair under a headscarf, weathered brown skin.",
      outfit: "Patched earth brown wool dress, smoke grey shawl, carries a cream teapot and cups.",
    },
    spk6a: { role: "main", look: "A man in his mid thirties.", outfit: "A blue engineer's jacket." },
    spk6b: { role: "main", look: "A woman in her late twenties.", outfit: "A lab coat with protective goggles." },
    spk6c: { role: "support" },
    spk6d: { role: "support" },
    spk6e: { role: "extra" },
  };
  const MANUAL = [["spk6a", "Ilya Brandt"], ["spk6b", "Mara Kest"], ["spk6c", "Odel Voss"], ["spk6d", "Sister Ione"], ["spk6e", "Captain Hale"]];
  const SEED = {
    "PRJ-0001": { E01: "full:IMG-0003", E02: "full:IMG-0004", E03: "full", E04: "full" },
    "PRJ-0003": { E01: "full", E02: "outfit" },
    "PRJ-0006": { spk6a: "full", spk6b: "full" },
  };

  const state = { projects: {} };
  const scriptCast = (p) => { const s = SC.scriptOf(p); SC.syncCast(p, s); return s.cast.filter((x) => x.kind !== "narrator"); };
  const castOf = (p) => { const st = of(p); return scriptCast(p).filter((x) => !x.kb || st.imported.includes(x.id)); };
  const kbCandidates = (p) => { const st = of(p); return scriptCast(p).filter((x) => x.kb && !st.imported.includes(x.id)); };
  const nameOf = (p, id) => (castOf(p).find((x) => x.id === id) || { name: id }).name;
  const kbItem = (id) => NV.state.kb.items.find((i) => i.id === id);
  const of = (p) => state.projects[p.id] || seedProject(p);
  const styleOf = (st) => STYLES.find((x) => x.id === st.style) || STYLES[0];

  function styleText(st) {
    const s = styleOf(st);
    const a = s.lib ? LB.state.assets.find((x) => x.type === "prompt" && x.name === s.lib) : null;
    return a ? a.text : s.text;
  }
  const finalPrompt = (st, o) => [styleText(st), o.prompt.trim()].filter(Boolean).join(". ");

  const all = (e) => [e.base, ...e.outfits];
  const hasSheet = (o) => !!o.sheet;
  const readyOf = (e) => all(e).filter(hasSheet).length;
  const isReady = (e) => readyOf(e) === all(e).length;

  function newOutfit(st, name, o = {}) {
    return { id: `O${++st.seq}`, name, desc: "", prompt: "", sheet: null, ...o };
  }
  const samplePrompt = (name, look, wear) => `Character design sheet of ${name}. ${look} Wearing ${wear.charAt(0).toLowerCase()}${wear.slice(1)} ${SHEET_LAYOUT}`;
  function entry(p, id) {
    const st = of(p);
    if (st.chars[id]) return st.chars[id];
    const e = { id, role: "support", look: "", base: newOutfit(st, "Character sheet", { base: true, desc: BASE_TEXT }), outfits: [newOutfit(st, "Main outfit")] };
    e.sel = e.outfits[0].id;
    st.chars[id] = e;
    return e;
  }
  function fillSample(p, e) {
    const s = SAMPLE[e.id];
    if (!s) return;
    const name = nameOf(p, e.id);
    const main = e.outfits[0];
    e.role = s.role;
    if (!s.look) return;
    e.look = s.look;
    main.desc = s.outfit;
    e.base.prompt = samplePrompt(name, s.look, `${BASE_TEXT}.`);
    main.prompt = samplePrompt(name, s.look, s.outfit);
  }

  const genSlot = (id, at, prompt) => ({ src: "gen", seed: LB.hash(id) % 99999, prov: "gemini", at, prompt, hist: [] });
  function seedChar(p, id, how) {
    const e = entry(p, id);
    const main = e.outfits[0];
    const [kind, lib] = how.split(":");
    if (kind === "full") e.base.sheet = genSlot(`${id}base`, "2026-11-04 17:40", e.base.prompt);
    main.sheet = lib ? { src: "lib", libId: lib, at: "2026-11-05 18:24", hist: [] } : { ...genSlot(id, "2026-11-05 18:24", main.prompt), ...(e.base.sheet ? { ref: true } : {}) };
  }
  function seedProject(p) {
    const st = { style: p.id === "PRJ-0001" ? "oil" : FREE, prov: "gemini", neg: NEG, seq: 0, chars: {}, imported: Object.keys(SEED[p.id] || {}) };
    state.projects[p.id] = st;
    if (p.id === "PRJ-0006") {
      const s = SC.scriptOf(p);
      if (!s.extraCast.length) MANUAL.forEach(([id, name], i) => s.extraCast.push({ id, name, c: i }));
    }
    castOf(p).forEach((ch) => fillSample(p, entry(p, ch.id)));
    Object.entries(SEED[p.id] || {}).forEach(([id, how]) => seedChar(p, id, how));
    return st;
  }

  function importKb(p, ids) {
    const st = of(p);
    ids.forEach((id) => { if (!st.imported.includes(id)) st.imported.push(id); entry(p, id); });
  }
  function uniqueName(p, base) {
    const taken = new Set(scriptCast(p).map((x) => x.name.toLowerCase()));
    let n = 1;
    while (taken.has(`${base} ${n}`.toLowerCase())) n++;
    return `${base} ${n}`;
  }
  function addChar(p) {
    const s = SC.scriptOf(p);
    const id = `spk${Date.now().toString(36)}`;
    s.extraCast.push({ id, name: uniqueName(p, "New character"), c: s.extraCast.length + 1 });
    SC.syncCast(p, s);
    entry(p, id);
    return id;
  }
  function renameChar(p, id, name) {
    const s = SC.scriptOf(p);
    const own = s.extraCast.find((x) => x.id === id);
    if (own) own.name = name;
    else s.names = { ...(s.names || {}), [id]: name };
    SC.syncCast(p, s);
  }
  const nameTaken = (p, id, name) => scriptCast(p).some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());
  const usedInScript = (p, id) => SC.scriptOf(p).units.some((u) => (u.blocks || []).some((b) => b.who === id));
  function removeChar(p, id) {
    const st = of(p);
    const s = SC.scriptOf(p);
    if (s.extraCast.some((x) => x.id === id)) s.extraCast = s.extraCast.filter((x) => x.id !== id);
    else st.imported = st.imported.filter((x) => x !== id);
    delete st.chars[id];
    SC.syncCast(p, s);
  }

  function rowsOf(p) {
    return castOf(p).map((ch) => ({ ch, e: entry(p, ch.id) }));
  }
  const groupsOf = (rows) => ROLES.map((r) => ({ ...r, rows: rows.filter((x) => x.e.role === r.id) }));
  const missingOf = (rows) => rows.flatMap((r) => all(r.e).filter((o) => !hasSheet(o)).map((o) => ({ ch: r.ch, e: r.e, o })));

  function progOf(p) {
    const rows = rowsOf(p);
    const done = rows.filter((r) => isReady(r.e)).length;
    const any = rows.some((r) => readyOf(r.e) > 0);
    const state = rows.length && done === rows.length ? "done" : any ? "doing" : "idle";
    return { state, done, total: rows.length, note: `${done}/${rows.length} characters` };
  }

  return {
    VIEWS, ROLES, STYLES, PROVIDERS, NEG, BASE_TEXT, FREE,
    state, ui: {},
    reseed() { this.state.projects = {}; this.ui = {}; },
    of, castOf, nameOf, entry, kbCandidates, importKb, addChar, renameChar, nameTaken, usedInScript, removeChar, rowsOf, groupsOf, missingOf, progOf, styleOf, styleText, finalPrompt, newOutfit,
    all, hasSheet, readyOf, isReady, kbItem,
  };
})();
