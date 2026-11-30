(function () {
  const A = window.DSApp;
  const PJ = window.PJ;
  const SC = window.SC;
  const CR = window.CR;
  const CRV = window.CRV;
  const U = window.NVU;
  const LB = window.LB;
  const { esc, ic } = A;
  const provOf = (id) => CR.PROVIDERS.find((q) => q.id === id);

  const styleName = (s) => (s.lib && LB.state.assets.some((x) => x.type === "prompt" && x.name === s.lib) ? `${s.name} · from Prompts` : s.name);
  function projectPanel(c) {
    const { st } = c;
    const free = CR.styleOf(st).id === CR.FREE;
    return `<section class="ins-sec cr-ins-form" data-testid="cr-ins-project"><span class="eyebrow">Project</span>
      <div class="field"><label for="cr-style">Art style</label><select id="cr-style" class="select" data-testid="cr-style-select" data-change="cr-style">${U.options(CR.STYLES.map((s) => [s.id, styleName(s)]), st.style)}</select><span class="field-hint" data-testid="cr-style-hint">${free ? "Nothing is added, the prompt is sent as you wrote it." : "Added in front of every prompt when generating."}</span></div>
      <div class="field"><label for="cr-prov">Image generator</label><select id="cr-prov" class="select" data-testid="cr-prov-select" data-change="cr-prov">${U.options(CR.PROVIDERS.map((q) => [q.id, q.ok ? q.name : `${q.name} (not installed)`, !q.ok]), st.prov)}</select></div>
      <div class="field"><label for="cr-neg">Negative prompt</label><textarea id="cr-neg" class="textarea" rows="3" data-testid="cr-neg-input" data-change="cr-neg">${esc(st.neg)}</textarea></div></section>`;
  }

  function sourceOf(s) {
    if (s.src === "gen") return `AI · ${esc((provOf(s.prov) || { name: s.prov }).name)}`;
    if (s.src === "lib") {
      const lib = LB.state.assets.find((a) => a.id === s.libId);
      return `Library · ${esc(lib ? lib.name : s.libId)}`;
    }
    return `Upload · ${esc(s.name || "")}`;
  }
  const histLabel = (h) => (h.src === "gen" ? `AI · ${esc((provOf(h.prov) || { name: h.prov }).name)}` : h.src === "lib" ? "Library" : "Upload");
  function sheetInfo(c) {
    const { o } = c;
    const s = o.sheet;
    const title = `<span class="eyebrow">Sheet · ${esc(o.base ? "Character sheet" : o.name)}</span>`;
    if (!s) return `${title}<p class="t-sm t-mute" data-testid="cr-ins-nosheet">No sheet yet.</p>`;
    const rows = [["Source", sourceOf(s)], ["Updated", `<span class="mono">${esc(s.at)}</span>`]];
    if (s.ref) rows.push(["Reference", "Character sheet"]);
    const old = s.src === "gen" && s.prompt && s.prompt !== CR.finalPrompt(c.st, o)
      ? `<details class="cr-views" data-testid="cr-ins-prompt"><summary>Prompt used (differs from current)</summary><p class="t-sm cr-ins-ta">${esc(s.prompt)}</p></details>` : "";
    const hist = s.hist && s.hist.length
      ? `<span class="eyebrow">Previous versions · ${s.hist.length}</span>${s.hist.map((h, i) => `<div class="cr-hist" data-testid="cr-hist-${i}"><span class="mono t-mute">${esc(h.at)}</span><span class="t-sm">${histLabel(h)}</span><button class="btn btn-sm" data-testid="cr-hist-restore-${i}" data-act="cr-hist-restore" data-i="${i}">${ic("undo")}Restore</button></div>`).join("")}` : "";
    return `${title}${U.kv(rows)}${old}${hist}`;
  }
  function charPanel(c) {
    const { e, ch, p } = c;
    const roles = U.seg("cr-role", CR.ROLES.map((r) => [r.id, r.label]), e.role, "", "cr-role-seg");
    const source = CR.kbItem(ch.id) ? "Knowledgebase" : "Manual";
    const used = CR.usedInScript(p, ch.id);
    const item = CR.kbItem(ch.id);
    return `<section class="ins-sec cr-ins-form" data-testid="cr-ins-char"><span class="eyebrow">Character</span>
      <div class="field"><label for="cr-cname">Name</label><input class="input" id="cr-cname" data-testid="cr-cname-input" value="${esc(ch.name)}" data-change="cr-cname" autocomplete="off"></div>
      <div class="field"><label for="cr-look">Description</label><textarea class="textarea" id="cr-look" data-testid="cr-look-input" rows="5" data-change="cr-look" placeholder="Body, face, hair, age, personality…">${esc(e.look)}</textarea>
        ${item ? `<details class="cr-kb" data-testid="cr-kb"><summary>Knowledgebase summary</summary><p class="t-sm">${esc(item.summary)}</p></details>` : ""}</div>
      ${U.kv([["Role", roles], ["Source", source], ["Outfits", e.outfits.length], ["Sheets", `${CR.readyOf(e)}/${CR.all(e).length}`]])}
      <div class="cr-ins-sheet" data-testid="cr-ins-sheet">${sheetInfo(c)}</div>
      <button class="btn btn-danger" data-testid="cr-ins-del-btn" data-act="cr-char-del" ${used ? `disabled title="Has dialogue in Scripting"` : ""}>${ic("trash")}Remove character</button></section>`;
  }
  const inspector = (c) => `${projectPanel(c)}${c.ch ? charPanel(c) : ""}`;
  CRV.inspector = inspector;

  function outfitName(e) {
    const taken = new Set(e.outfits.map((q) => q.name.toLowerCase()));
    let n = e.outfits.length + 1;
    while (taken.has(`outfit ${n}`)) n++;
    return `Outfit ${n}`;
  }

  function drawImport(p) {
    const list = CR.kbCandidates(p);
    const rows = list.map((x) => `<label class="check pj-chk-row" data-testid="cr-imp-row-${x.id}"><input type="checkbox" data-testid="cr-imp-input-${x.id}" data-v="${x.id}" checked><span>${esc(x.name)}</span><span class="t-sm t-mute ellip">${esc((CR.kbItem(x.id) || {}).summary || "")}</span></label>`).join("");
    A.modal({ title: "Import characters from the Knowledgebase", eyebrow: p.name, cls: "modal-lg", testid: "cr-import-modal",
      body: list.length ? `<div class="pj-chk-list" data-testid="cr-imp-list">${rows}</div>` : `<p class="t-sm t-mute" data-testid="cr-imp-empty">Every character in the Knowledgebase is already in this project.</p>`,
      foot: `<button class="btn" data-testid="cr-imp-cancel-btn" data-act="close-modal">${list.length ? "Cancel" : "Close"}</button>${list.length ? `<button class="btn btn-primary" data-testid="cr-imp-ok-btn" data-act="cr-import-ok" data-v="${p.id}">${ic("download")}Import</button>` : ""}` });
  }
  const kbReady = (p) => !!p.novel && SC.kbAvail(p);
  PJ.modMenus.character = (p) => ({ label: "Characters", icon: "user", items: [
    { label: "Import from knowledge base", icon: "graph", act: "cr-import", v: p.id, disabled: !kbReady(p), tip: kbReady(p) ? "" : "The novel has no Knowledgebase yet" },
  ] });

  const UP = { tab: "file", files: [], pick: "", rights: "", save: true };
  const IMG = LB.TYPES.image;
  function checkFile(f) {
    const ext = LB.extOf(f.name);
    if (!f.size) return "Empty file.";
    if (!IMG.exts.includes(ext)) return `The .${ext || "?"} format is not supported for images.`;
    if (f.size > IMG.max) return `Larger than the ${LB.bytes(IMG.max)} limit.`;
    return "";
  }
  function drawUp(c) {
    const tabs = U.seg("cr-up-tab", [["file", "From device"], ["lib", "From library"]], UP.tab, "", "cr-up-tabs");
    let body;
    if (UP.tab === "file") {
      const rows = UP.files.map((f, i) => `<div class="cr-upf" data-testid="cr-upf-${i}"><img class="cr-upf-th" src="${esc(f.url)}" alt="" data-testid="cr-upf-th-${i}"><div class="cr-upf-b"><div class="t-ink ellip">${esc(f.name)}</div><div class="t-sm ${f.err ? "lbu-err" : "t-mute"}">${f.err ? esc(f.err) : LB.bytes(f.size)}</div></div>
          <button class="btn btn-icon btn-sm" data-testid="cr-upf-del-${i}" data-act="cr-up-remove" data-i="${i}" aria-label="Remove image">${ic("x")}</button></div>`).join("");
      body = `<div class="lb-drop is-compact" data-testid="cr-up-drop"><div class="lb-drop-act"><label class="btn" data-testid="cr-up-pick-btn">${UP.files.length ? "Choose another image…" : "Choose an image…"}<input type="file" hidden accept="${IMG.exts.map((e) => `.${e}`).join(",")}" data-change="cr-up-file" data-testid="cr-up-input"></label></div><div class="t-sm t-mute">${esc(IMG.hint)}. Should be one long image containing all 4 views: front, back, side, 3/4 half body.</div></div>
        <div class="cr-upl" data-testid="cr-up-list">${rows}</div>
        <label class="check" data-testid="cr-up-save"><input type="checkbox" data-testid="cr-up-save-input" data-change="cr-up-save" ${UP.save ? "checked" : ""}><span>Also save to the Images library (collection “Characters”)</span></label>
        <div class="field" data-testid="cr-up-rights"><label for="cr-up-rights-select">Usage rights</label><select id="cr-up-rights-select" class="select" data-change="cr-up-rights" required><option value="" disabled ${UP.rights ? "" : "selected"}>Choose usage rights…</option>${LB.api.opts(Object.entries(LB.RIGHTS), UP.rights)}</select></div>`;
    } else {
      const list = LB.state.assets.filter((a) => a.type === "image").sort((a, b) => Number(b.tags.includes("character")) - Number(a.tags.includes("character")));
      body = `<p class="t-sm t-mute">Choose an image from the library as the design sheet. Images tagged “character” are listed first.</p>
        <div class="cr-lib" data-testid="cr-lib-grid">${list.map((a) => `<button type="button" class="cr-lib-i ${UP.pick === a.id ? "is-on" : ""}" data-testid="cr-lib-${a.id}" data-act="cr-up-pick" data-id="${a.id}" aria-pressed="${UP.pick === a.id}"><span class="cr-lib-th" style="background:${esc(a.bg)}"></span><span class="t-sm ellip">${esc(a.name)}</span></button>`).join("")}</div>`;
    }
    const ready = UP.tab === "file" ? !!UP.rights && UP.files.some((f) => !f.err) : !!UP.pick;
    A.modal({ title: "Design sheet from an existing image", eyebrow: `Character · ${c.ch.name} · ${c.o.name}`, cls: "modal-lg", testid: "cr-up-modal",
      body: `${tabs}${body}`,
      foot: `<button class="btn" data-testid="cr-up-cancel-btn" data-act="close-modal">Cancel</button><button class="btn btn-primary" data-testid="cr-up-ok-btn" data-act="cr-up-ok" ${ready ? "" : "disabled"}>${ic("check")}Use this image</button>` });
  }
  function openUp(c, tab) {
    UP.files.forEach((f) => URL.revokeObjectURL(f.url));
    Object.assign(UP, { tab: tab || "file", files: [], pick: "", rights: "", save: true });
    drawUp(c);
  }

  const readSize = (url) => new Promise((res) => { const im = new Image(); const done = (v) => { clearTimeout(t); res(v); }; const t = setTimeout(() => res([1024, 1536]), 1500); im.onload = () => done([im.naturalWidth, im.naturalHeight]); im.onerror = () => done([1024, 1536]); im.src = url; });
  const putSheet = (o, slot) => {
    const prev = o.sheet;
    slot.hist = prev ? [{ ...prev, hist: [] }, ...(prev.hist || [])].slice(0, 5) : [];
    o.sheet = slot;
  };
  const addTags = () => {
    ["character", "reference"].forEach((t) => { if (!LB.state.tagList.includes(t)) LB.state.tagList.push(t); });
    LB.state.tagList.sort();
  };
  const charCol = () => (LB.state.collections.some((q) => q.id === "COL-04") ? "COL-04" : null);
  function addLibImage(name, meta, rights = "own") {
    const x = { id: LB.api.nextId("image"), type: "image", name: LB.api.uniqueName("image", name), size: meta.size, tags: ["character", "reference"], collectionId: charCol(), rights, origin: "Create in Character", added: A.stamp(), seed: name, meta: { w: meta.w, h: meta.h }, bg: LB.bgFor(name) };
    LB.state.assets.push(x);
    addTags();
    return x;
  }

  Object.assign(A.ACT, {
    "cr-role": (el) => {
      const c = CRV.activeCtx();
      if (!c || c.e.role === el.dataset.v) return;
      c.e.role = el.dataset.v;
      CRV.refresh();
    },
    "cr-outfit-add": () => {
      const c = CRV.activeCtx();
      if (!c) return;
      const o = CR.newOutfit(c.st, outfitName(c.e));
      c.e.outfits.push(o);
      c.e.sel = o.id;
      c.x.scrollTo = o.id;
      c.x.focus = `#cr-oname-${o.id}`;
      CRV.log(c, `Add outfit “${o.name}” for ${c.ch.name}`);
      CRV.sync(c);
      CRV.refresh();
    },
    "cr-outfit-del": (el) => {
      const c = CRV.activeCtx();
      const o = c && c.e.outfits.find((q) => q.id === el.dataset.v);
      if (!o || c.e.outfits.length < 2) return;
      c.e.outfits = c.e.outfits.filter((q) => q.id !== o.id);
      if (c.e.sel === o.id) c.e.sel = c.e.outfits[0].id;
      CRV.sync(c);
      CRV.refresh();
      A.toast(`Deleted outfit “${o.name}”.`, "warning");
    },
    "cr-char-add": () => {
      const c = CRV.activeCtx();
      if (!c) return;
      const id = CR.addChar(c.p);
      c.x.char = id;
      c.x.focus = "#cr-cname";
      CRV.log(c, "Add a character");
      CRV.sync(c);
      CRV.refresh();
    },
    "cr-char-del": () => {
      const c = CRV.activeCtx();
      if (!c || !c.ch || CR.usedInScript(c.p, c.ch.id)) return;
      CR.removeChar(c.p, c.ch.id);
      c.x.char = null;
      CRV.sync(c);
      CRV.refresh();
      A.toast(`Removed character “${c.ch.name}”.`, "warning");
    },
    "cr-import": (el) => { const p = CRV.byP(el.dataset.v); if (p) drawImport(p); },
    "cr-import-ok": (el) => {
      const p = CRV.byP(el.dataset.v);
      if (!p) return;
      const ids = A.$$("[data-testid=cr-imp-list] input:checked").map((x) => x.dataset.v);
      A.closeModal();
      if (!ids.length) return;
      CR.importKb(p, ids);
      p.activity.unshift([A.stamp(), `Import ${CRV.plural(ids.length, "character")} from the Knowledgebase`]);
      CR.ui[p.id] = { ...(CR.ui[p.id] || {}), char: ids[0] };
      CRV.syncP(p);
      A.ACT["pj-mod"]({ dataset: { id: p.id, m: "character" } });
      A.toast(`Imported ${CRV.plural(ids.length, "character")}.`);
    },
    "cr-zoom": (el, ev) => {
      ev?.stopPropagation();
      const c = CRV.activeCtx();
      const s = c && c.o.sheet;
      if (!s) return;
      A.modal({ title: `${c.ch.name} · ${c.o.name}`, eyebrow: "Design sheet", cls: "modal-lg", testid: "cr-zoom-modal",
        body: `<div class="cr-zoom" data-testid="cr-zoom">${CR.slotThumb(c.e, c.o, s)}</div>${s.prompt ? `<details class="cr-views"><summary>Prompt used</summary><p class="t-sm">${esc(s.prompt)}</p></details>` : ""}`,
        foot: `<button class="btn btn-primary" data-testid="cr-zoom-close-btn" data-act="close-modal">Close</button>` });
    },
    "cr-hist-restore": (el) => {
      const c = CRV.activeCtx();
      const cur = c && c.o.sheet;
      const i = Number(el.dataset.i);
      const h = cur && cur.hist[i];
      if (!h) return;
      c.o.sheet = { ...h, hist: [{ ...cur, hist: [] }, ...cur.hist.filter((_, k) => k !== i)].slice(0, 5) };
      CRV.sync(c);
      CRV.refresh();
      A.toast("Restored the previous version.");
    },
    "cr-save-prompt": () => {
      const c = CRV.activeCtx();
      if (!c) return;
      const name = LB.api.uniqueName("prompt", `${c.ch.name} — ${c.o.name}`);
      const text = c.o.prompt;
      LB.state.assets.push({ id: LB.api.nextId("prompt"), type: "prompt", name, kind: "image", text, size: new Blob([text]).size, tags: ["character", "reference"], collectionId: charCol(), rights: "own", origin: "Created in app", added: A.stamp(), seed: name });
      addTags();
      A.toast(`Saved prompt “${name}” to the library.`);
    },
    "cr-save-lib": () => {
      const c = CRV.activeCtx();
      const s = c && c.o.sheet;
      if (!s) return;
      if (s.src === "lib" || s.saved) { A.toast("This sheet is already in the library.", "warning"); return; }
      const x = addLibImage(`${PJ.slug(c.ch.name)}-${c.o.base ? "character" : PJ.slug(c.o.name)}-sheet.png`, { size: Math.round(2.4 * LB.MB), w: 2560, h: 840 }, c.p.name);
      s.saved = x.id;
      A.toast("Saved the design sheet to the Images library.");
    },
    "cr-up-open": (el, ev) => {
      ev?.stopPropagation();
      const c = CRV.activeCtx();
      if (c) openUp(c, el.dataset.tab);
    },
    "cr-up-tab": (el) => { const c = CRV.activeCtx(); if (!c) return; UP.tab = el.dataset.v; drawUp(c); },
    "cr-up-remove": (el) => { const c = CRV.activeCtx(); if (!c) return; const [f] = UP.files.splice(Number(el.dataset.i), 1); if (f) URL.revokeObjectURL(f.url); drawUp(c); },
    "cr-up-pick": (el) => { const c = CRV.activeCtx(); if (!c) return; UP.pick = el.dataset.id; drawUp(c); },
    "cr-up-ok": async () => {
      const c = CRV.activeCtx();
      if (!c) return;
      const { p, ch, o } = c;
      if (UP.tab === "lib") {
        if (!UP.pick) return;
        putSheet(o, { src: "lib", libId: UP.pick, at: A.stamp() });
      } else {
        const f = UP.files.find((q) => !q.err);
        if (!UP.rights || !f) return;
        const slot = { src: "upload", url: f.url, name: f.name, size: f.size, at: A.stamp() };
        if (UP.save) {
          const [w, h] = await readSize(f.url);
          slot.saved = addLibImage(f.name, { size: f.size, w, h }, UP.rights).id;
        }
        putSheet(o, slot);
        UP.files = [];
      }
      CRV.log(c, `Update sheet ${ch.name} · ${o.name} with an existing image`);
      CRV.sync(c);
      A.closeModal();
      CRV.refresh();
      A.toast("Updated the design sheet.");
    },
  });

  Object.assign(A.ON, {
    "cr-oname": (el) => {
      const c = CRV.activeCtx();
      const o = CRV.outfitOf(c, el.dataset.o);
      if (!o) return;
      const v = el.value.trim();
      if (!v) { el.value = o.name; return; }
      if (c.e.outfits.some((q) => q.id !== o.id && q.name.toLowerCase() === v.toLowerCase())) { el.value = o.name; A.toast("An outfit with this name already exists.", "warning"); return; }
      o.name = v;
      CRV.refresh();
    },
    "cr-up-file": (el) => {
      const c = CRV.activeCtx();
      const f = el.files && el.files[0];
      if (!c || !f) return;
      UP.files.forEach((q) => URL.revokeObjectURL(q.url));
      UP.files = [{ name: f.name, size: f.size, url: URL.createObjectURL(f), err: checkFile(f) }];
      drawUp(c);
    },
    "cr-up-save": (el) => { UP.save = el.checked; },
    "cr-up-rights": (el) => { const c = CRV.activeCtx(); if (!c) return; UP.rights = el.value; drawUp(c); },
  });
})();
