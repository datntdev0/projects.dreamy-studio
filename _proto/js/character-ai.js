(function () {
  const A = window.DSApp;
  const CR = window.CR;
  const CRV = window.CRV;
  const U = window.NVU;
  const { esc, ic } = A;

  const GEN = { scope: "outfit", prov: "gemini", ref: true };
  const provOf = (id) => CR.PROVIDERS.find((q) => q.id === id);
  const hasPrompt = (it) => !!it.o.prompt.trim();

  function itemsFor(c) {
    if (GEN.scope === "missing") return CR.missingOf(c.rows);
    return [{ ch: c.ch, e: c.e, o: c.o }];
  }
  function openGen(c, scope) {
    Object.assign(GEN, { scope, prov: c.st.prov, ref: true });
    drawGen(c);
  }

  function itemHint(it) {
    if (!hasPrompt(it)) return "No prompt yet, skipped";
    return it.o.sheet ? "Replaces the current sheet, kept in history" : "No sheet yet";
  }
  const itemRow = (it) => `<div class="pj-chk-row cr-gen-row ${hasPrompt(it) ? "" : "is-skip"}" data-testid="cr-gen-item-${it.ch.id}-${it.o.id}"><span>${esc(it.ch.name)} · ${esc(it.o.name)}</span><span class="t-sm t-mute">${itemHint(it)}</span></div>`;
  function sentText(prov, useRef) {
    if (prov.id === "comfy") return "No data leaves your machine, images are generated on your computer.";
    return `Will be sent to <b>${esc(prov.name)}</b>: the prompt of each sheet, the negative prompt${useRef ? " and the Character sheet as a reference image" : ""}.`;
  }
  function genOptions(prov, refOk, items) {
    const ref = items.some((it) => !it.o.base) ? `<div class="field"><span class="eyebrow">Optional</span><label class="check" data-testid="cr-gen-ref"><input type="checkbox" data-testid="cr-gen-ref-input" data-change="cr-gen-ref" ${GEN.ref ? "checked" : ""} ${refOk.length ? "" : "disabled"}><span>Use the Character sheet as a reference image</span></label></div>` : "";
    const n = items.length;
    const est = n ? `${CRV.plural(n, "sheet")} · ${prov.per ? `≈ $${(n * prov.per).toFixed(2)}` : "free"} · about ${Math.max(1, Math.round(n * prov.mins))} minutes.` : "Write a prompt first.";
    return `<div class="form-2"><div class="field"><label for="cr-gen-prov">Image generator</label><select id="cr-gen-prov" class="select" data-testid="cr-gen-prov-select" data-change="cr-gen-prov">${U.options(CR.PROVIDERS.map((q) => [q.id, q.ok ? q.name : `${q.name} (not installed)`, !q.ok]), GEN.prov)}</select>${prov.note ? `<span class="field-hint">${esc(prov.note)}</span>` : ""}</div>${ref}</div>
        <div class="sc-est" data-testid="cr-gen-estimate">${ic("info")}<div class="t-sm">${sentText(prov, GEN.ref && refOk.length > 0)} Estimate: ${est}</div></div>`;
  }
  function drawGen(c) {
    const all = itemsFor(c);
    const items = all.filter(hasPrompt);
    const n = items.length;
    const prov = provOf(GEN.prov);
    const batch = GEN.scope === "missing";
    const refOk = items.filter((it) => !it.o.base && it.e.base.sheet);
    const title = batch ? "Generate the missing sheets" : `Generate sheet · ${c.ch.name} · ${c.o.base ? "Character sheet" : c.o.name}`;
    A.modal({ title, eyebrow: "Character", cls: batch ? "" : "modal-lg", testid: "cr-gen-modal",
      body: `<div class="pj-chk-list" data-testid="cr-gen-list">${all.map(itemRow).join("")}</div>${batch ? "" : genOptions(prov, refOk, items)}`,
      foot: `<button class="btn" data-testid="cr-gen-cancel-btn" data-act="close-modal">Cancel</button><button class="btn btn-primary" data-testid="cr-gen-go-btn" data-act="cr-gen-go" ${n && prov.ok ? "" : "disabled"}>${ic("spark")}Generate ${n ? CRV.plural(n, "sheet") : ""}</button>` });
  }

  function applyGen(p, x, opts) {
    const st = CR.of(p);
    const e = st.chars[x.ch];
    const o = e && CR.all(e).find((q) => q.id === x.o);
    if (!o) return;
    const prev = o.sheet;
    o.sheet = {
      src: "gen", seed: Math.floor(Math.random() * 99999), prov: opts.prov, at: A.stamp(), prompt: CR.finalPrompt(st, o),
      ...(opts.ref && !o.base && e.base.sheet ? { ref: true } : {}), hist: prev ? [{ ...prev, hist: [] }, ...(prev.hist || [])].slice(0, 5) : [],
    };
    CRV.syncP(p);
  }

  function runGen(c) {
    const items = itemsFor(c).filter(hasPrompt);
    const { p, st } = c;
    const prov = provOf(GEN.prov);
    st.prov = GEN.prov;
    const tasks = items.map((it) => ({ key: CRV.slotKey(p, it.ch, it.o), label: `${it.ch.name} · ${it.o.name}`, ch: it.ch.id, o: it.o.id }));
    const opts = { prov: GEN.prov, ref: GEN.ref };
    A.startPipeline({
      kind: "character", label: `Character · ${p.name}`, detail: `${CRV.plural(tasks.length, "sheet")} · ${prov.name}`,
      tasks,
      onTask: (t) => applyGen(p, t, opts),
      onDone: () => {
        p.activity.unshift([A.stamp(), `Generate ${CRV.plural(tasks.length, "design sheet")} with ${prov.name}`]);
        CRV.syncP(p);
        A.toast(`Generated ${CRV.plural(tasks.length, "design sheet")}.`);
      },
    });
  }

  Object.assign(A.ACT, {
    "cr-gen-open": (el, ev) => {
      ev?.stopPropagation();
      const c = CRV.activeCtx();
      if (c) openGen(c, el.dataset.scope || "outfit");
    },
    "cr-gen-go": () => {
      const c = CRV.activeCtx();
      if (!c) return;
      A.closeModal();
      runGen(c);
      A.rerender();
    },
  });

  Object.assign(A.ON, {
    "cr-gen-prov": (el) => { const c = CRV.activeCtx(); if (!c) return; GEN.prov = el.value; drawGen(c); },
    "cr-gen-ref": (el) => { const c = CRV.activeCtx(); if (!c) return; GEN.ref = el.checked; drawGen(c); },
  });
})();
