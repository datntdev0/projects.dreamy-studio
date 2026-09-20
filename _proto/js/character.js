(function () {
  const A = window.DSApp;
  const PJ = window.PJ;
  const CR = window.CR;
  const SCR = window.SCR;
  const U = window.NVU;
  const { esc, ic } = A;

  const byP = (id) => PJ.state.projects.find((p) => p.id === id);
  const ui = (pid) => (CR.ui[pid] ||= { char: null, scrollTo: null });
  const spkClass = (sp) => SCR.spkClass(sp);
  const isModule = (id) => /^pmod:[^:]+:character$/.test(id);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  function ctx(p) {
    const x = ui(p.id);
    const st = CR.of(p);
    const rows = CR.rowsOf(p);
    const row = rows.find((r) => r.ch.id === x.char) || rows[0] || null;
    x.char = row ? row.ch.id : null;
    const e = row ? row.e : null;
    const o = e ? CR.all(e).find((q) => q.id === e.sel) || e.outfits[0] : null;
    if (e && o) e.sel = o.id;
    return { p, x, st, rows, row, e, o, ch: row ? row.ch : null };
  }
  function activeCtx() {
    const id = A.S.active;
    if (!isModule(id)) return null;
    const p = byP(String(id).split(":")[1]);
    return p ? ctx(p) : null;
  }
  const outfitOf = (c, id) => (c ? CR.all(c.e).find((q) => q.id === id) : null);

  const slotKey = (p, ch, o) => `${p.id}:${ch.id}:${o.id}:sheet`;
  const taskOf = (key) => A.PL.list.find((pl) => pl.kind === "character" && pl.status === "running" && pl.tasks.some((t) => t.key === key && t.status !== "done"));
  const isGen = (c, o) => !!taskOf(slotKey(c.p, c.ch, o));

  function syncP(p) {
    if (p.modules.includes("character")) p.prog.character = CR.progOf(p);
    p.updated = A.stamp();
    A.renderExplorer();
  }
  const sync = (c) => syncP(c.p);
  const refresh = () => A.rerender();
  const log = (c, text) => c.p.activity.unshift([A.stamp(), text]);

  const charMark = (e) => (CR.isReady(e) ? `<span class="sc-mk is-ok" title="All sheets ready">${ic("check-circle")}</span>` : `<span class="dot-o" title="Sheets missing"></span>`);
  const railRow = (c, r) => `<div class="sc-unit ${r.ch.id === c.ch.id ? "is-active" : ""}" data-testid="cr-char-${r.ch.id}" tabindex="0" role="treeitem" data-act="cr-char" data-id="${r.ch.id}">
      <div class="sc-ub"><div class="t-ink ellip"><i class="sc-dot ${spkClass(r.ch)}"></i> ${esc(r.ch.name)}</div><div class="t-sm t-mute ellip">${CR.readyOf(r.e)}/${CR.all(r.e).length} sheets</div></div>${charMark(r.e)}</div>`;
  const railGroup = (c, g) => `<div class="cr-rail-g" data-testid="cr-grp-${g.id}"><span class="eyebrow">${g.label}</span><span class="mono t-mute">${g.rows.length}</span></div>${g.rows.map((r) => railRow(c, r)).join("") || `<div class="cr-rail-note t-sm t-mute">None</div>`}`;
  function railInner(c) {
    const g = CR.progOf(c.p);
    return `<div class="sc-rail-h"><span class="eyebrow">Characters</span><span class="mono t-mute" data-testid="cr-rail-count">${g.done}/${g.total} ready</span></div>
      <div class="progress is-done sc-rail-pg"><i style="width:${g.total ? Math.round((g.done / g.total) * 100) : 0}%"></i></div>
      <div class="sc-units" role="tree" data-keep="cr-units" data-testid="cr-chars">${CR.groupsOf(c.rows).map((x) => railGroup(c, x)).join("")}</div>
      <button type="button" class="btn btn-sm btn-ghost sc-unit-add" data-testid="cr-char-add-btn" data-act="cr-char-add">${ic("plus")}Add character</button>`;
  }

  const backBtn = (p) => `<button class="btn btn-sm" data-testid="cr-back-btn" data-act="pj-back" data-id="${p.id}">${ic("arrow-left")}${esc(p.name)}</button><span class="nv-ttl">${ic("user")}<span class="t-ink">Character</span></span>`;
  function genMissingBtn(c) {
    const miss = CR.missingOf(c.rows);
    const n = miss.filter((x) => x.o.prompt.trim()).length;
    const label = n ? `Generate ${plural(n, "missing sheet")}` : miss.length ? `${plural(miss.length, "sheet")} need a prompt` : "All sheets ready";
    return `<button class="btn btn-sm btn-primary" id="cr-gen-missing" data-testid="cr-gen-missing-btn" data-act="cr-gen-open" data-scope="missing" ${n ? "" : "disabled"}>${ic("image")}${label}</button>`;
  }
  const bar = (c) => U.bar(backBtn(c.p), genMissingBtn(c));

  function genBtn(c, o) {
    const run = isGen(c, o);
    const label = run ? "Generating…" : o.sheet ? "Regenerate" : "Generate";
    return `<button type="button" class="btn btn-sm ${o.sheet ? "" : "btn-primary"}" data-testid="cr-gen-${o.id}" data-act="cr-gen-open" data-scope="outfit" ${run ? "disabled" : ""}>${ic(o.sheet ? "refresh" : "spark")}${label}</button>`;
  }
  function osecHead(c, o) {
    if (o.base) {
      return `<header class="cr-osec-h" data-testid="cr-osec-h-${o.id}"><span class="cr-osec-i">${ic("user")}</span><div class="cr-osec-t"><div class="t-ink">Character sheet</div><div class="t-sm t-mute">Base body in plain white clothes, the reference for every outfit</div></div>${genBtn(c, o)}</header>`;
    }
    const can = c.e.outfits.length > 1;
    return `<header class="cr-osec-h" data-testid="cr-osec-h-${o.id}"><span class="cr-osec-i">${ic("shirt")}</span>
        <input class="input cr-oname" id="cr-oname-${o.id}" data-testid="cr-oname-input-${o.id}" value="${esc(o.name)}" data-change="cr-oname" data-o="${o.id}" autocomplete="off" aria-label="Outfit name"><span class="spacer"></span>${genBtn(c, o)}
        <button type="button" class="btn btn-icon btn-sm" data-testid="cr-odel-${o.id}" data-act="cr-outfit-del" data-v="${o.id}" ${can ? "" : "disabled"} data-tip="${can ? "Delete outfit" : "At least one outfit must remain"}" aria-label="Delete outfit">${ic("trash")}</button></header>`;
  }

  const toolBtn = (o, act, icon, tip) => `<button type="button" class="btn btn-icon btn-sm" data-testid="${act}-${o.id}" data-act="${act}" data-tip="${tip}" aria-label="${tip}">${ic(icon)}</button>`;
  function runFrame(c, o) {
    const key = slotKey(c.p, c.ch, o);
    const pl = taskOf(key);
    const t = pl && pl.tasks.find((q) => q.key === key);
    return `<div class="cr-ph is-run" data-testid="cr-run-${o.id}"><span class="dot dot-running"></span><span class="t-sm">Generating…</span>${pl ? `<div class="progress cr-run-pg" data-prog="${pl.id}|${key}"><i style="width:${Math.round(t ? t.progress : 0)}%"></i></div>` : ""}</div>`;
  }
  const emptyFrame = (o) => `<div class="cr-ph" data-testid="cr-empty-${o.id}"><div class="cr-ghost" aria-hidden="true">${CR.VIEWS.map((v) => `<span class="mono">${v.tag}</span>`).join("")}</div>
      <div class="cr-ph-act"><button type="button" class="btn" data-testid="cr-up-${o.id}" data-act="cr-up-open">${ic("upload")}Upload</button>
        <button type="button" class="btn" data-testid="cr-pick-${o.id}" data-act="cr-up-open" data-tab="lib">${ic("library")}Library</button></div></div>`;
  function sheetFrame(c, o) {
    if (isGen(c, o)) return runFrame(c, o);
    if (!o.sheet) return emptyFrame(o);
    const tools = [
      toolBtn(o, "cr-up-open", "upload", "Replace image"),
      toolBtn(o, "cr-zoom", "eye", "View large"),
      toolBtn(o, "cr-save-lib", "library", "Save to library"),
      toolBtn(o, "cr-sheet-del", "trash", "Delete sheet"),
    ].join("");
    return `${CR.slotThumb(c.e, o, o.sheet)}<div class="cr-sheet-tools" data-testid="cr-tools-${o.id}">${tools}</div>`;
  }

  function descField(o) {
    if (o.base) return `<p class="t-sm t-mute" data-testid="cr-base-note">Wears ${esc(CR.BASE_TEXT)} so the body and face read clearly.</p>`;
    return `<div class="field"><label for="cr-desc-${o.id}">Outfit</label>
      <textarea class="textarea cr-desc" id="cr-desc-${o.id}" data-testid="cr-desc-input-${o.id}" rows="5" data-change="cr-desc" data-o="${o.id}" placeholder="Clothes, props and colors" aria-label="Outfit description">${esc(o.desc)}</textarea></div>`;
  }
  function promptField(o) {
    return `<div class="field"><div class="cr-field-h"><label for="cr-prompt-${o.id}">Prompt</label><span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" data-testid="cr-copy-btn-${o.id}" data-act="cr-copy">${ic("copy")}Copy</button>
        <button class="btn btn-sm btn-ghost" data-testid="cr-save-prompt-btn-${o.id}" data-act="cr-save-prompt">${ic("prompt")}Save to library</button></div>
      <textarea id="cr-prompt-${o.id}" class="textarea cr-ta" data-testid="cr-prompt-input-${o.id}" rows="5" data-change="cr-prompt" data-o="${o.id}" placeholder="Write the prompt sent to the image generator" aria-label="Prompt">${esc(o.prompt)}</textarea></div>`;
  }
  function outfitSection(c, o) {
    return `<section class="cr-osec ${o.base ? "is-base" : ""} ${c.e.sel === o.id ? "is-sel" : ""}" id="cr-osec-${o.id}" data-outfit-sec="${o.id}" data-testid="cr-osec-${o.id}">
      ${osecHead(c, o)}
      <div class="cr-sheetfr ${o.sheet ? "" : "is-none"}" data-testid="cr-sheetfr-${o.id}">${sheetFrame(c, o)}</div>
      ${descField(o)}${promptField(o)}</section>`;
  }
  function sheetsBody(c) {
    return `<div class="cr-page" data-testid="cr-sheets">${outfitSection(c, c.e.base)}
      ${c.e.outfits.map((o) => outfitSection(c, o)).join("")}
      <button type="button" class="cr-add-o" data-testid="cr-outfit-add-btn" data-act="cr-outfit-add">${ic("plus")}<span>Add outfit</span></button></div>`;
  }

  function emptyPage(p) {
    const kb = CR.kbCandidates(p).length ? `<button class="btn" data-testid="cr-empty-import-btn" data-act="cr-import" data-v="${p.id}">${ic("graph")}Import from knowledge base</button>` : "";
    const act = `<div class="empty-act"><button class="btn btn-primary" data-testid="cr-empty-add-btn" data-act="cr-char-add">${ic("plus")}Add character</button>${kb}</div>`;
    return `<div class="nv" data-testid="cr-root">${U.bar(backBtn(p))}
      <div class="nv-body">${U.empty("The project has no characters yet", "Add the main, supporting and extra characters of the story, or import them from the novel’s Knowledgebase.", act)}</div></div>`;
  }
  function render(p) {
    const c = ctx(p);
    if (!c.ch) return emptyPage(p);
    return `<div class="nv" data-testid="cr-root">${bar(c)}
      <div class="nv-body">
        <aside class="sc-rail" id="cr-rail-in" data-testid="cr-rail" aria-label="Character list">${railInner(c)}</aside>
        <div class="sc-main" data-testid="cr-main">
          <div class="sc-scroll cr-scroll" data-keep="cr-sheets" data-testid="cr-scroll">${sheetsBody(c)}</div></div>
      </div></div>`;
  }

  function goto(id) {
    const el = A.$(`#cr-osec-${id}`);
    if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function focusInput(sel) {
    const el = A.$(sel);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }
  function mount() {
    const c = activeCtx();
    if (!c) return;
    const { scrollTo, focus } = c.x;
    c.x.scrollTo = null;
    c.x.focus = null;
    if (scrollTo) setTimeout(() => goto(scrollTo), 0);
    if (focus) setTimeout(() => focusInput(focus), 0);
  }
  function select(e, id) {
    e.sel = id;
    A.$$("#editor .cr-osec").forEach((el) => el.classList.toggle("is-sel", el.dataset.outfitSec === id));
    A.renderInspector();
  }

  const CRV = window.CRV = { activeCtx, outfitOf, sync, syncP, refresh, log, slotKey, plural, byP };

  PJ.modViews = PJ.modViews || {};
  PJ.modViews.character = { render, mount, inspector: (p) => (CRV.inspector ? CRV.inspector(ctx(p)) : "") };

  function focusOutfit(ev) {
    const sec = ev.target.closest && ev.target.closest("[data-outfit-sec]");
    const id = A.S.active;
    if (!sec || !isModule(id)) return;
    const p = byP(id.split(":")[1]);
    const e = p && CR.of(p).chars[ui(p.id).char];
    const oid = sec.dataset.outfitSec;
    if (e && e.sel !== oid && CR.all(e).some((q) => q.id === oid)) select(e, oid);
  }
  ["click", "focusin", "change"].forEach((t) => document.addEventListener(t, focusOutfit, true));

  function copyPrompt() {
    const c = activeCtx();
    if (!c) return;
    const fail = () => A.toast("Could not copy to the clipboard.", "warning");
    if (!navigator.clipboard) { fail(); return; }
    navigator.clipboard.writeText(c.o.prompt).then(() => A.toast("Prompt copied."), fail);
  }
  function setOutfitText(el, key) {
    const c = activeCtx();
    const o = outfitOf(c, el.dataset.o);
    if (!o || o[key] === el.value) return;
    o[key] = el.value;
    sync(c);
    const btn = A.$("#cr-gen-missing");
    if (btn) btn.outerHTML = genMissingBtn(c);
  }

  Object.assign(A.ACT, {
    "cr-char": (el) => { const c = activeCtx(); if (!c) return; c.x.char = el.dataset.id; refresh(); },
    "cr-sheet-del": (el, ev) => {
      ev?.stopPropagation();
      const c = activeCtx();
      if (!c || !c.o.sheet) return;
      c.o.sheet = null;
      sync(c);
      refresh();
      A.toast("Deleted the design sheet.", "warning");
    },
    "cr-copy": copyPrompt,
  });

  function renameChar(el) {
    const c = activeCtx();
    if (!c) return;
    const name = el.value.trim();
    if (name === c.ch.name) return;
    if (!name || CR.nameTaken(c.p, c.ch.id, name)) {
      el.value = c.ch.name;
      if (name) A.toast("A character with this name already exists.", "warning");
      return;
    }
    CR.renameChar(c.p, c.ch.id, name);
    log(c, `Rename character ${c.ch.name} to ${name}`);
    sync(c);
    const rail = A.$("#cr-rail-in");
    if (rail) rail.innerHTML = railInner(activeCtx());
  }

  Object.assign(A.ON, {
    "cr-cname": renameChar,
    "cr-look": (el) => { const c = activeCtx(); if (c) c.e.look = el.value; },
    "cr-desc": (el) => setOutfitText(el, "desc"),
    "cr-prompt": (el) => setOutfitText(el, "prompt"),
    "cr-neg": (el) => { const c = activeCtx(); if (c) c.st.neg = el.value.trim(); },
    "cr-style": (el) => { const c = activeCtx(); if (!c) return; c.st.style = el.value; refresh(); },
    "cr-prov": (el) => { const c = activeCtx(); if (c) c.st.prov = el.value; },
  });
})();
