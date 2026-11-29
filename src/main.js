import "./style.css";
import { loadItems, saveItem, deleteItem } from "./store.js";
import { getKey, setKey, checkKey, describePhoto, suggestOutfit } from "./ai.js";


// ---------- Fixed vocab ----------
const COLORS = [
  ["Schwarz", "#1c1c1c"], ["Weiß", "#f8f8f6"], ["Grau", "#9a9a9e"], ["Beige", "#d9c7a7"],
  ["Creme", "#f1e8d4"], ["Braun", "#7a5235"], ["Navy", "#1f2d52"], ["Blau", "#2f6fd1"],
  ["Hellblau", "#9cc7ef"], ["Türkis", "#2bb3b0"], ["Grün", "#3e9a52"], ["Oliv", "#6f7442"],
  ["Gelb", "#f2cc3b"], ["Orange", "#ee7d2f"], ["Rot", "#d3302f"], ["Bordeaux", "#6e1f33"],
  ["Rosa", "#f2a7bd"], ["Pink", "#e2408a"], ["Lila", "#8a5cc2"], ["Gold", "#c9a43a"], ["Silber", "#c4c7cc"]
];
const COLOR_HEX = Object.fromEntries(COLORS);
const CATEGORIES = ["Oberteil", "Pullover", "Hose", "Rock", "Kleid", "Jacke/Mantel", "Schuhe", "Tasche", "Accessoire"];
const STYLES = ["Lässig", "Sportlich", "Elegant", "Schick", "Business", "Verspielt", "Boho", "Streetwear", "Basic"];
const WARMTH = ["Leicht", "Mittel", "Warm"];
const OCCASIONS = ["Alltag", "Arbeit", "Date", "Party", "Treffen mit Freunden", "Sport", "Familienfeier", "Hochzeit", "Ausflug", "Zuhause chillen"];
const WEATHER = ["Kalt", "Kühl", "Mild", "Warm", "Heiß", "Regen"];

// ---------- Small helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of [].concat(kids)) if (c != null) n.append(c);
  return n;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let toastTimer;
function toast(msg) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = el("div", { class: "toast", role: "status", text: msg });
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 3200);
}
function colorDot(name) {
  const d = el("span", { class: "dot", title: name });
  d.style.background = COLOR_HEX[name] || "#999";
  return d;
}
function swatchFor(item) {
  const s = el("div", { class: "swatch", text: item.category || "" });
  const cs = (item.colors || []).map(c => COLOR_HEX[c]).filter(Boolean);
  s.style.background = cs.length > 1 ? `linear-gradient(135deg, ${cs[0]} 0 55%, ${cs[1]} 55% 100%)` : (cs[0] || "#bbb");
  return s;
}
function photoOrSwatch(item) {
  if (item.photo && /^data:image\/(jpeg|png|webp);base64,/.test(item.photo)) return el("img", { src: item.photo, alt: item.name || item.category || "Kleidungsstück", loading: "lazy" });
  return swatchFor(item);
}
const clean = (v, list, fallback) => list.includes(v) ? v : fallback;

$("#today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long" });

// ---------- Storage on the phone ----------
let items = [];
let loaded = false;
let banner = "";
const store = {
  async save(item) {
    await saveItem(item);
    const i = items.findIndex(x => x.id === item.id);
    if (i >= 0) items[i] = item; else items.unshift(item);
    renderAll();
  },
  async remove(id) { await deleteItem(id); items = items.filter(x => x.id !== id); renderAll(); }
};
async function initStore() {
  try { items = await loadItems(); }
  catch { banner = "Der Kleiderschrank konnte nicht geladen werden. Starte die App neu."; }
  loaded = true;
  renderAll();
}

// ---------- AI errors ----------
function errText(e) {
  const c = e && e.code;
  if (c === "no_key") return "Für die KI fehlt noch dein API-Schlüssel. Tippe oben auf das Zahnrad.";
  if (c === "bad_key") return "Der API-Schlüssel stimmt nicht. Prüfe ihn in den Einstellungen.";
  if (c === "no_credit") return "Auf deinem Anthropic-Konto ist kein Guthaben. Lade es unter console.anthropic.com auf.";
  if (c === "rate_limited") return "Gerade zu viele Anfragen. Versuch es in ein paar Minuten noch einmal.";
  if (c === "offline") return "Keine Internetverbindung. Prüfe WLAN oder mobile Daten.";
  if (c === "invalid_json") return "Die Antwort war unvollständig. Tippe noch einmal.";
  if (c === "refused") return "Dazu gab es keine Antwort. Ändere deine Wünsche etwas.";
  return "Das hat nicht geklappt. Bitte versuch es noch einmal.";
}

// ---------- Image compression ----------
function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
    img.src = url;
  });
}
async function compress(file, max, quality) {
  const img = await loadImage(file);
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  return { dataUrl: c.toDataURL("image/jpeg", quality) };
}

async function analyzePhoto(base64) {
  if (!getKey()) return null;
  const prompt =
`Das Bild zeigt ein Kleidungsstück (oder Schuhe/Accessoire) aus meinem Kleiderschrank. Beschreibe es für eine Outfit-App.
Antworte nur mit einem JSON-Objekt in genau dieser Form:
{"name": "kurzer deutscher Name, max. 4 Wörter, z. B. Weißes Leinenhemd", "category": eins von ${JSON.stringify(CATEGORIES)}, "colors": 1 bis 3 Einträge aus ${JSON.stringify(COLORS.map(c => c[0]))} (Hauptfarbe zuerst), "style": eins von ${JSON.stringify(STYLES)}, "warmth": eins von ${JSON.stringify(WARMTH)}, "notes": "Material/Muster/Schnitt in wenigen Wörtern"}`;
  const r = await describePhoto(base64, prompt);
  if (!r || typeof r !== "object") return null;
  return {
    name: String(r.name || "").slice(0, 60),
    category: clean(r.category, CATEGORIES, "Oberteil"),
    colors: (Array.isArray(r.colors) ? r.colors : []).filter(c => COLOR_HEX[c]).slice(0, 3),
    style: clean(r.style, STYLES, "Basic"),
    warmth: clean(r.warmth, WARMTH, "Mittel"),
    notes: String(r.notes || "").slice(0, 120)
  };
}

// ---------- Scanning ----------
async function handleFiles(files) {
  files = Array.from(files || []).filter(f => f.type.startsWith("image/"));
  if (!files.length) return;
  const status = $("#scanStatus");
  const single = files.length === 1;
  let added = 0, lastItem = null;
  for (let i = 0; i < files.length; i++) {
    status.replaceChildren(el("span", { class: "thinking" }, [el("span", { class: "spinner" }), el("span", { text: files.length > 1 ? `Erkenne Teil ${i + 1} von ${files.length} …` : "Erkenne dein Kleidungsstück …" })]));
    let thumb, aiB64;
    try {
      thumb = await compress(files[i], 520, 0.72);
      aiB64 = (await compress(files[i], 1100, 0.85)).dataUrl.split(",")[1];
    } catch { toast("Ein Bild konnte nicht geöffnet werden."); continue; }
    let tags = null;
    try { tags = await analyzePhoto(aiB64); }
    catch (e) { toast(errText(e)); }
    const item = {
      id: uid(), createdAt: Date.now(), photo: thumb.dataUrl,
      name: tags?.name || "", category: tags?.category || "Oberteil", colors: tags?.colors?.length ? tags.colors : [],
      style: tags?.style || "Basic", warmth: tags?.warmth || "Mittel", notes: tags?.notes || "", aiTagged: !!tags
    };
    if (single || !tags) { lastItem = item; break; }
    try { await store.save(item); added++; } catch (e) { toast(saveErr(e)); }
  }
  status.textContent = "";
  if (lastItem) openEditor(lastItem, true);
  else if (added) toast(`${added} ${added === 1 ? "Teil" : "Teile"} hinzugefügt. Tippe ein Teil an, um es zu ändern.`);
}
function saveErr(e) {
  if (e && e.code === "quota_exceeded") return "Der Speicher ist voll. Lösche ein paar alte Teile.";
  if (e && e.message === "local_full") return "Der Browser-Speicher ist voll.";
  return "Speichern hat nicht geklappt. Versuch es noch einmal.";
}
$("#camInput").addEventListener("change", e => { handleFiles(e.target.files); e.target.value = ""; });
$("#fileInput").addEventListener("change", e => { handleFiles(e.target.files); e.target.value = ""; });
$("#manualBtn").addEventListener("click", () => openEditor({ id: uid(), createdAt: Date.now(), photo: "", name: "", category: "Oberteil", colors: [], style: "Basic", warmth: "Mittel", notes: "" }, true));

// ---------- Editor sheet ----------
function openEditor(item, isNew) {
  const draft = { ...item, colors: [...(item.colors || [])] };
  const root = $("#sheetRoot");
  let confirmDelete = false;
  const close = () => { root.replaceChildren(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  const nameIn = el("input", { type: "text", id: "ed-name", value: draft.name, placeholder: "z. B. Blaue Jeans" });
  const catSel = el("select", { id: "ed-cat" }, CATEGORIES.map(c => el("option", { value: c, text: c, selected: c === draft.category })));
  const styleSel = el("select", { id: "ed-style" }, STYLES.map(c => el("option", { value: c, text: c, selected: c === draft.style })));
  const warmSel = el("select", { id: "ed-warm" }, WARMTH.map(c => el("option", { value: c, text: c, selected: c === draft.warmth })));
  const notesIn = el("input", { type: "text", id: "ed-notes", value: draft.notes || "", placeholder: "Material, Muster … (optional)" });
  const colorBox = el("div", { class: "chips" });
  const paintColors = () => colorBox.replaceChildren(...COLORS.map(([n]) => el("button", {
    type: "button", class: "chip", "aria-pressed": draft.colors.includes(n) ? "true" : "false",
    onclick: () => { draft.colors = draft.colors.includes(n) ? draft.colors.filter(c => c !== n) : [...draft.colors, n].slice(-3); paintColors(); }
  }, [colorDot(n), n])));
  paintColors();

  const delBtn = isNew ? null : el("button", { type: "button", class: "btn btn-ghost danger", text: "Löschen", onclick: async () => {
    if (!confirmDelete) { confirmDelete = true; delBtn.textContent = "Wirklich löschen?"; return; }
    try { await store.remove(draft.id); close(); toast("Gelöscht."); } catch { toast("Löschen hat nicht geklappt."); }
  }});
  const saveBtn = el("button", { type: "button", class: "btn btn-primary", text: isNew ? "In den Schrank legen" : "Speichern", onclick: async () => {
    draft.name = nameIn.value.trim().slice(0, 60);
    draft.category = catSel.value; draft.style = styleSel.value; draft.warmth = warmSel.value; draft.notes = notesIn.value.trim().slice(0, 120);
    if (!draft.colors.length) { toast("Wähle mindestens eine Farbe."); return; }
    saveBtn.disabled = true;
    try { await store.save(draft); close(); toast(isNew ? "Im Kleiderschrank gespeichert." : "Gespeichert."); }
    catch (e) { saveBtn.disabled = false; toast(saveErr(e)); }
  }});

  const preview = el("div", { class: "preview" }, [photoOrSwatch(draft)]);
  const sheet = el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "ed-title" }, [
    el("div", { class: "sheet-head" }, [
      el("h2", { id: "ed-title", text: isNew ? "Neues Teil" : "Teil bearbeiten" }),
      el("button", { type: "button", class: "x", "aria-label": "Schließen", text: "×", onclick: close })
    ]),
    isNew && item.photo ? el("p", { class: "note", style: "margin:0", text: item.aiTagged ? "Die KI hat das Teil erkannt. Prüfe kurz, ob alles stimmt." : "Trag kurz ein, was es ist." }) : null,
    el("div", { class: "top-row" }, [
      preview,
      el("div", { class: "fields" }, [
        el("div", {}, [el("label", { class: "label", for: "ed-name", text: "Name" }), nameIn]),
        el("div", {}, [el("label", { class: "label", for: "ed-cat", text: "Art" }), catSel])
      ])
    ]),
    el("div", {}, [el("p", { class: "label", text: "Farben (bis zu 3)" }), colorBox]),
    el("div", { class: "row" }, [
      el("div", {}, [el("label", { class: "label", for: "ed-style", text: "Stil" }), styleSel]),
      el("div", {}, [el("label", { class: "label", for: "ed-warm", text: "Wärme" }), warmSel])
    ]),
    el("div", {}, [el("label", { class: "label", for: "ed-notes", text: "Notiz" }), notesIn]),
    el("div", { class: "row" }, [delBtn, saveBtn])
  ]);
  const overlay = el("div", { class: "overlay", onclick: e => { if (e.target === overlay) close(); } }, [sheet]);
  root.replaceChildren(overlay);
  setTimeout(() => (isNew && !item.name ? nameIn : saveBtn).focus(), 30);
}

// ---------- Wardrobe view ----------
let filter = "Alle";
function renderWardrobe() {
  const box = $("#wardrobe");
  $("#count").textContent = items.length ? `(${items.length})` : "";
  const cats = ["Alle", ...CATEGORIES.filter(c => items.some(i => i.category === c))];
  if (!cats.includes(filter)) filter = "Alle";
  $("#filterChips").replaceChildren(...(items.length ? cats : []).map(c => el("button", { type: "button", class: "chip", "aria-pressed": c === filter ? "true" : "false", text: c, onclick: () => { filter = c; renderWardrobe(); } })));
  const kids = [];
  if (banner) kids.push(el("div", { class: "banner", text: banner }));
  if (!loaded) {
    kids.push(el("div", { class: "thinking" }, [el("span", { class: "spinner" }), el("span", { text: "Kleiderschrank wird geladen …" })]));
  } else if (!items.length) {
    kids.push(el("div", { class: "empty" }, [
      el("h2", { text: "Dein Schrank ist noch leer" }),
      el("p", { class: "note", text: "Fotografiere deine Lieblingsteile einzeln, am besten flach hingelegt oder auf einem Bügel vor einem ruhigen Hintergrund. Fünf bis zehn Teile reichen für die ersten Outfits." }),
      el("p", { class: "note", text: "Du willst es erst ausprobieren? Lade ein paar Beispielteile ohne Fotos, die du später wieder löschen kannst." }),
      el("button", { type: "button", class: "btn btn-ghost", text: "Beispielteile laden", onclick: loadExamples })
    ]));
  } else {
    const shown = items.filter(i => filter === "Alle" || i.category === filter);
    kids.push(el("div", { class: "grid" }, shown.map(i => el("button", { type: "button", class: "card", onclick: () => openEditor(i, false), "aria-label": (i.name || i.category) + " bearbeiten" }, [
      el("div", { class: "ph" }, [photoOrSwatch(i)]),
      el("div", { class: "meta" }, [
        el("b", { text: i.name || i.category }),
        el("div", { class: "sub" }, [el("span", { class: "dots" }, (i.colors || []).map(colorDot)), el("span", { text: i.category + (i.example ? " · Beispiel" : "") })])
      ])
    ]))));
  }
  box.replaceChildren(...kids);
}
async function loadExamples() {
  const ex = [
    ["Weißes T-Shirt", "Oberteil", ["Weiß"], "Basic", "Leicht"],
    ["Gestreiftes Langarmshirt", "Oberteil", ["Navy", "Weiß"], "Lässig", "Mittel"],
    ["Rosa Bluse", "Oberteil", ["Rosa"], "Schick", "Leicht"],
    ["Grauer Strickpulli", "Pullover", ["Grau"], "Lässig", "Warm"],
    ["Blaue Jeans", "Hose", ["Blau"], "Lässig", "Mittel"],
    ["Schwarze Stoffhose", "Hose", ["Schwarz"], "Business", "Mittel"],
    ["Beiger Faltenrock", "Rock", ["Beige"], "Elegant", "Leicht"],
    ["Grünes Sommerkleid", "Kleid", ["Grün"], "Verspielt", "Leicht"],
    ["Jeansjacke", "Jacke/Mantel", ["Hellblau"], "Lässig", "Mittel"],
    ["Camel-Mantel", "Jacke/Mantel", ["Braun"], "Elegant", "Warm"],
    ["Weiße Sneaker", "Schuhe", ["Weiß"], "Sportlich", "Mittel"],
    ["Schwarze Stiefeletten", "Schuhe", ["Schwarz"], "Schick", "Warm"],
    ["Rote Umhängetasche", "Tasche", ["Rot"], "Schick", "Mittel"],
    ["Goldkette", "Accessoire", ["Gold"], "Elegant", "Leicht"]
  ];
  const now = Date.now();
  try {
    for (let k = 0; k < ex.length; k++) {
      const [name, category, colors, style, warmth] = ex[k];
      await store.save({ id: "bsp-" + k + "-" + uid(), createdAt: now - k, photo: "", name, category, colors, style, warmth, notes: "", example: true });
    }
    toast("Beispielteile geladen.");
  } catch (e) { toast(saveErr(e)); }
}

// ---------- Today view ----------
const choice = { colors: [], occasion: "Alltag", weather: "Mild" };
const colorText = () => choice.colors.length ? choice.colors.join(" + ") : "freie Farbwahl";
function paintColorChoice() {
  $("#colorChips").replaceChildren(...["Egal", ...COLORS.map(c => c[0])].map(n => el("button", {
    type: "button", class: "chip",
    "aria-pressed": (n === "Egal" ? !choice.colors.length : choice.colors.includes(n)) ? "true" : "false",
    onclick: () => {
      if (n === "Egal") choice.colors = [];
      else choice.colors = choice.colors.includes(n) ? choice.colors.filter(c => c !== n) : [...choice.colors, n];
      paintColorChoice();
    }
  }, [COLOR_HEX[n] ? colorDot(n) : null, n])));
}
function paintChoice(boxId, key, list, withDots) {
  $(boxId).replaceChildren(...list.map(n => el("button", {
    type: "button", class: "chip", "aria-pressed": choice[key] === n ? "true" : "false",
    onclick: () => { choice[key] = n; paintChoice(boxId, key, list, withDots); }
  }, [withDots && COLOR_HEX[n] ? colorDot(n) : null, n])));
}
paintColorChoice();
paintChoice("#occasionChips", "occasion", OCCASIONS, false);
paintChoice("#weatherChips", "weather", WEATHER, false);
(() => { const m = new Date().getMonth(); choice.weather = [11, 0, 1].includes(m) ? "Kalt" : [2, 3, 9, 10].includes(m) ? "Kühl" : [5, 6, 7].includes(m) ? "Warm" : "Mild"; paintChoice("#weatherChips", "weather", WEATHER, false); })();

let lastIds = [];
async function makeOutfit(another) {
  const area = $("#resultArea");
  if (!items.length) {
    area.replaceChildren(el("div", { class: "empty" }, [
      el("h2", { text: "Erst ein paar Teile scannen" }),
      el("p", { class: "note", text: "Damit die KI ein Outfit aus deinen Sachen bauen kann, braucht sie deinen Kleiderschrank." }),
      el("button", { type: "button", class: "btn btn-ghost", text: "Zum Kleiderschrank", onclick: () => showTab("schrank") })
    ]));
    return;
  }
  if (!getKey()) { area.replaceChildren(keyNotice()); return; }
  const btn = $("#goBtn"); btn.disabled = true;
  area.replaceChildren(el("div", { class: "result" }, [el("div", { class: "thinking" }, [el("span", { class: "spinner" }), el("span", { text: "Ich stelle dein Outfit zusammen …" })])]));
  const lines = items.map(i => `${i.id} | ${i.category} | ${i.name || "-"} | Farben: ${(i.colors || []).join(", ")} | Stil: ${i.style} | Wärme: ${i.warmth}${i.notes ? " | " + i.notes : ""}`).join("\n");
  const wish = $("#wish").value.trim().slice(0, 200);
  const prompt =
`Du bist eine freundliche, stilsichere Modeberaterin. Stelle aus MEINEM Kleiderschrank ein schönes, stimmiges Outfit für heute zusammen.

Heute: ${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}
Wunschfarben: ${choice.colors.length ? choice.colors.join(", ") : "keine Vorgabe"}
Anlass: ${choice.occasion}
Wetter: ${choice.weather}
Extra-Wunsch: ${wish || "keiner"}
${another && lastIds.length ? "Mach bitte ein ANDERES Outfit als dieses (andere Hauptteile): " + lastIds.join(", ") : ""}

Mein Kleiderschrank (id | Art | Name | Farben | Stil | Wärme):
${lines}

Regeln:
- Nutze nur Teile aus der Liste, über ihre id.
- Entweder ein Kleid ODER ein Oberteil/Pullover plus Hose/Rock. Dazu Jacke, wenn das Wetter es braucht, Schuhe wenn vorhanden, höchstens zwei Accessoires/Tasche.
- Die Wunschfarben sollen klar im Outfit vorkommen, bei mehreren Farben möglichst alle, schön kombiniert. Gibt es eine Farbe nicht im Schrank, sag das ehrlich und schlag die beste Alternative vor.
- Achte auf Anlass, Wetter und Farbharmonie.

Antworte nur mit JSON in dieser Form:
{"titel": "kurzer, netter Name für das Outfit", "teile": ["id1", "id2"], "warum": "2-3 Sätze, warum das gut zusammenpasst", "tipp": "ein Styling-Tipp (z. B. Ärmel krempeln, Haare, Make-up)", "fehlt": "optional: was im Schrank noch fehlt, sonst leer"}`;
  try {
    const r = await suggestOutfit(prompt);
    const ids = (Array.isArray(r?.teile) ? r.teile : []).map(String).filter(id => items.some(i => i.id === id));
    if (!ids.length) throw { code: "invalid_json" };
    lastIds = ids;
    renderOutfit(r, ids);
  } catch (e) {
    area.replaceChildren(el("div", { class: "result" }, [el("p", { class: "why", text: errText(e) })]));
  } finally { btn.disabled = false; }
}
function renderOutfit(r, ids) {
  const order = ["Jacke/Mantel", "Kleid", "Oberteil", "Pullover", "Hose", "Rock", "Schuhe", "Tasche", "Accessoire"];
  const pieces = ids.map(id => items.find(i => i.id === id)).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const kids = [
    el("p", { class: "label", style: "margin:0", text: `${choice.occasion} · ${colorText()} ·${choice.weather}` }),
    el("h3", { text: String(r.titel || "Dein Outfit für heute").slice(0, 80) }),
    el("div", { class: "board" }, pieces.map(p => el("div", { class: "piece" }, [
      el("div", { class: "ph" }, [photoOrSwatch(p)]),
      el("div", { class: "cap" }, [el("b", { text: p.name || p.category }), el("span", { text: p.category })])
    ]))),
    r.warum ? el("p", { class: "why", text: String(r.warum) }) : null,
    r.tipp ? el("div", { class: "tip" }, [el("b", { text: "Styling-Tipp: " }), String(r.tipp)]) : null,
    r.fehlt && String(r.fehlt).trim() ? el("p", { class: "note", style: "margin:0", text: "Fehlt noch im Schrank: " + String(r.fehlt) }) : null,
    el("button", { type: "button", class: "btn btn-ghost", text: "Anderes Outfit zeigen", onclick: () => makeOutfit(true) })
  ];
  $("#resultArea").replaceChildren(el("div", { class: "result" }, kids));
}
$("#goBtn").addEventListener("click", () => makeOutfit(false));

// ---------- Tabs ----------
function showTab(t) {
  const heute = t === "heute";
  $("#view-heute").hidden = !heute; $("#view-schrank").hidden = heute;
  $("#tab-heute").setAttribute("aria-selected", heute); $("#tab-schrank").setAttribute("aria-selected", !heute);
  try { localStorage.setItem("outfit-heute-tab", t); } catch {}
}
$("#tab-heute").addEventListener("click", () => showTab("heute"));
$("#tab-schrank").addEventListener("click", () => showTab("schrank"));
try { if (localStorage.getItem("outfit-heute-tab") === "schrank") showTab("schrank"); } catch {}

// ---------- Settings: API key ----------
function keyNotice() {
  return el("div", { class: "keybox" }, [
    el("h2", { text: "Noch ein Schritt für die KI" }),
    el("p", { class: "note", text: "Damit die App Fotos erkennen und Outfits vorschlagen kann, braucht sie einmal deinen API-Schlüssel von Anthropic. Er wird nur auf diesem Handy gespeichert." }),
    el("button", { type: "button", class: "btn btn-primary", text: "Schlüssel eintragen", onclick: openSettings })
  ]);
}
function openSettings() {
  const root = $("#sheetRoot");
  const close = () => { root.replaceChildren(); document.removeEventListener("keydown", onKey); renderKeyHint(); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  const current = getKey();
  const keyIn = el("input", { type: "text", id: "set-key", value: current, placeholder: "sk-ant-…", autocomplete: "off", autocapitalize: "off", spellcheck: "false", class: "mono" });
  const status = el("p", { class: "note", "aria-live": "polite" });
  const saveBtn = el("button", { type: "button", class: "btn btn-primary", text: "Speichern und prüfen", onclick: async () => {
    const k = keyIn.value.trim();
    if (!k) { setKey(""); status.textContent = "Schlüssel entfernt."; return; }
    saveBtn.disabled = true; status.textContent = "Prüfe den Schlüssel …";
    try { await checkKey(k); setKey(k); status.textContent = "Passt! Der Schlüssel ist gespeichert."; setTimeout(close, 700); }
    catch (e) { status.textContent = errText(e); }
    finally { saveBtn.disabled = false; }
  }});
  const sheet = el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "set-title" }, [
    el("div", { class: "sheet-head" }, [
      el("h2", { id: "set-title", text: "Einstellungen" }),
      el("button", { type: "button", class: "x", "aria-label": "Schließen", text: "×", onclick: close })
    ]),
    el("div", {}, [el("label", { class: "label", for: "set-key", text: "Anthropic API-Schlüssel" }), keyIn]),
    status,
    saveBtn,
    el("div", { class: "keybox" }, [
      el("p", { class: "label", text: "So bekommst du einen Schlüssel" }),
      el("ol", { class: "steps" }, [
        el("li", { text: "Öffne console.anthropic.com im Browser und melde dich an." }),
        el("li", { text: "Lade unter „Billing“ etwas Guthaben auf (5 € reichen sehr lange)." }),
        el("li", { text: "Unter „API Keys“ auf „Create Key“ tippen und den Schlüssel kopieren." }),
        el("li", { text: "Hier einfügen und speichern." })
      ]),
      el("p", { class: "note", text: "Ein Outfit-Vorschlag oder ein erkanntes Foto kostet meist nur wenige Cent." })
    ]),
    el("p", { class: "note", text: "Dein Kleiderschrank und deine Fotos bleiben auf diesem Handy. Zur KI geschickt werden nur das Foto beim Scannen und die Liste deiner Teile beim Outfit-Vorschlag." })
  ]);
  const overlay = el("div", { class: "overlay", onclick: e => { if (e.target === overlay) close(); } }, [sheet]);
  root.replaceChildren(overlay);
}
function renderKeyHint() { $("#keyHint").replaceChildren(...(getKey() ? [] : [keyNotice()])); }
$("#settingsBtn").addEventListener("click", openSettings);

function renderAll() { renderWardrobe(); }
renderKeyHint();
renderWardrobe();
initStore();
