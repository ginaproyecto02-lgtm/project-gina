// SPDX-License-Identifier: MIT
const api = typeof browser !== "undefined" ? browser : chrome;
const QED = globalThis.QED;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let proj = {}, pageRes = null;
// Ajustes guardados (antes se llamaba a settings() sin definirla y el modo GitHub nunca se activaba aquí).
async function settings() { try { return (await api.storage.local.get("settings")).settings || {}; } catch (_) { return {}; } }
let db, index, custom = [], extra = { verified: {}, patches: {} }, registry = { sitios: [] }, corpus = [];

const I18N = () => QED.I18N || {
  t: (k, p) => k,
  tipoLabel: (t) => t,
  tipoInfo: () => "",
  estadoLabel: (s) => s,
  temaLabel: (t) => t,
  repLevel: (i) => i >= 75 ? "Pocas controversias registradas" : i >= 50 ? "Controversias moderadas" : i >= 25 ? "Controversias relevantes" : "Historial de sanciones serio",
  getLang: () => "es"
};
const t = (k, p) => I18N().t(k, p);

function card(brand, g, extraLabel) {
  const src = /^https?:\/\//i.test(g.url || "") ? `<a href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">${esc(g.fuente || t("view_source"))}</a>` : esc(g.fuente || "");
  const tipoLbl = g.tipo ? I18N().tipoLabel(g.tipo) : "";
  return `<div class="res">
    <div class="k">${t("brand_detected")}</div><div><b>${esc(brand)}</b>${extraLabel ? ` <span class="small">${esc(extraLabel)}</span>` : ""}</div>
    <div class="emp">${esc(g.empresa)}</div>
    <div class="k">${t("who_controls")}</div><div>${esc(g.controlador || "—")}</div>
    ${g.pais ? `<span class="chip">🌎 ${esc(g.pais)}</span>` : ""}${tipoLbl ? `<span class="chip">${esc(tipoLbl)}</span>` : ""}${g.confianza ? `<span class="chip">${esc(g.confianza)}</span>` : ""}
    ${g.fondos ? `<div class="k">${t("major_funds")}</div><div>${esc(g.fondos)}</div>` : ""}
    ${g.gobierno ? `<div class="k">${t("gov_ties")}</div><div>${esc(g.gobierno)}</div>` : ""}
    ${g.nota ? `<div class="note">${esc(g.nota)}</div>` : ""}
    ${src ? `<div class="k">${t("source")}</div><div>${src}</div>` : ""}
    ${repLine(g.rep)}
  </div>`;
}

// Resumen de reputación (el detalle completo está en la tarjeta de la página).
function repLine(rec, title) {
  if (!rec || !QED.REP) return "";
  const sc = QED.REP.score(rec);
  const factWord = sc.n === 1 ? t("fact_singular") : t("fact_plural");
  const factsText = t("rep_facts_with_source", { n: sc.n, facts: factWord });
  const top = sc.eventos.slice(0, 2).map((e) => {
    const rawTema = (QED.REP.TEMAS[e.tema] || { icon: "•", label: e.tema });
    const stLbl = I18N().estadoLabel(e.estado) || e.estado;
    return `<div class="small">${esc(rawTema.icon)} ${esc(e.titulo)} · ${esc(stLbl)} ${esc(e.anio || "")} · <a href="${/^https?:\/\//i.test(e.url || "") ? esc(e.url) : "#"}" target="_blank" rel="noopener noreferrer">${t("source").toLowerCase()}</a></div>`;
  }).join("");
  const lvlText = I18N().repLevel(sc.indice);
  return `<div class="k">${esc(title || t("rep_general"))}</div><div>${sc.parcial ? t("rep_investigating") : `<b>${sc.indice}/100</b> · ${esc(lvlText)} (${factsText})`}</div>${top}`;
}

function fundCard(id) {
  const rec = index.rep && index.rep[id];
  const f = QED.REP.FONDOS.find((x) => x.id === id);
  return `<div class="res"><div class="k">${t("funds_reputation")}</div><div class="emp">${esc(f ? f.nombre : id)}</div>${rec ? repLine(rec) : "<div class='small'>Aún sin historial.</div>"}</div>`;
}

function applyI18nLabels() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (!k) return;
    const val = t(k);
    if (val && val !== k) el.textContent = val;
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    const k = el.getAttribute("data-i18n-ph");
    if (!k) return;
    const val = t(k);
    if (val && val !== k) el.placeholder = val;
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    if (!k) return;
    const val = t(k);
    if (val && val !== k) el.title = val;
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const k = el.getAttribute("data-i18n-aria");
    if (!k) return;
    const val = t(k);
    if (val && val !== k) el.setAttribute("aria-label", val);
  });
  const q = $("#q");
  if (q) {
    const ph = t("search_placeholder");
    if (ph && ph !== "search_placeholder") q.placeholder = ph;
  }
}

const POPUP_COUNTRY_CURRENCY = {
  "México": "MXN",
  "EE.UU.": "USD",
  "España": "EUR",
  "Alemania": "EUR",
  "Francia": "EUR",
  "Italia": "EUR",
  "Reino Unido": "GBP",
  "Canadá": "CAD",
  "Brasil": "BRL",
  "Argentina": "ARS",
  "Colombia": "COP",
  "Chile": "CLP",
  "Japón": "JPY",
  "India": "INR",
  "Singapur": "SGD",
  "Corea del Sur": "KRW",
  "China": "CNY"
};

async function syncPopupCountry() {
  const sel = $("#popupCountry");
  if (!sel) return;
  try {
    const data = await api.storage.local.get(["settings", "gina_country", "gina_lang"]);
    if (data && data.gina_lang && I18N().setLang) {
      I18N().setLang(data.gina_lang);
      applyI18nLabels();
    }
    const curSettings = (data && data.settings) || {};
    const savedCountry = String(curSettings.pais || curSettings.country || (data && data.gina_country) || "México").trim();
    if (Array.from(sel.options).some((o) => o.value === savedCountry)) {
      sel.value = savedCountry;
    } else if (savedCountry) {
      const opt = document.createElement("option");
      opt.value = savedCountry;
      opt.innerHTML = esc(savedCountry);
      sel.appendChild(opt);
      sel.value = savedCountry;
    }
  } catch (_) {}
}

const keyFor = (brand, title) => {
  const b = QED.cleanBrandField(brand || "");
  return b ? "b:" + b : "t:" + QED.norm(title || "").slice(0, 70);
};

function baseDateText(v) {
  const bDate = formatBaseDate(v);
  const age = QED.baseAgeDays ? QED.baseAgeDays(v) : null;
  if (bDate && age != null && age > (QED.BASE_STALE_DAYS || 21)) return t("base_stale", { fecha: bDate });
  return bDate ? t("base_date", { date: bDate }) : `Base ${v}`;
}

function formatBaseDate(v) {
  if (!v) return "";
  const m = String(v).match(/^(\d{4})[-.](\d{2})[-.](\d{2})/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!isNaN(d.getTime())) {
      const lang = I18N().getLang ? I18N().getLang() : "es";
      return d.toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" });
    }
  }
  return String(v);
}

async function checkForNewerBase() {
  if (proj && proj.remoteUrl) {
    try {
      const res = await fetch(proj.remoteUrl, { cache: "no-store" });
      if (res.ok) {
        const remoteData = await res.json();
        if (remoteData && remoteData.version && String(remoteData.version) > String(db.version)) {
          const banner = $("#updateBanner");
          if (banner) banner.hidden = false;
        }
      }
    } catch (_) {}
  }
}

async function init() {
  applyI18nLabels();
  await syncPopupCountry();
  db = await (await fetch(api.runtime.getURL("data/brands.json"))).json();
  const st = await api.storage.local.get(["customBrands", "enabled", "remoteBase", "verified", "groupPatches", "pending", "repPatches"]);
  custom = st.customBrands || [];
  const remote = st.remoteBase && st.remoteBase.data;
  if (remote && String(remote.version) > String(db.version)) { if (!remote.reputacion) remote.reputacion = db.reputacion; db = remote; }
  extra = { verified: st.verified || {}, patches: st.groupPatches || {}, rep: st.repPatches || {} };
  index = QED.buildIndex(db, custom, extra.verified, extra.patches, extra.rep || {});
  try { registry = await (await fetch(api.runtime.getURL("data/sites.json"))).json(); } catch (e) {}
  try { proj = await (await fetch(api.runtime.getURL("data/proyecto.json"))).json(); } catch (e) {}
  $("#altSuggest").hidden = !(proj.issuesUrl || proj.contacto);
  buildCorpus();
  const pend = Object.values(st.pending || {}).filter((x) => ["por_investigar", "por_verificar", "reintentar", "sin_fuentes"].includes(x.status)).length;
  $("#aiInfo").textContent = `${Object.keys(extra.verified).length} marcas verificadas · ${pend} pendientes`;
  $("#count").textContent = `${db.marcas.length + custom.length} marcas · ${Object.keys(db.grupos).length} grupos · base ${db.version}`;
  const baseDateEl = $("#baseDate");
  if (baseDateEl) baseDateEl.textContent = baseDateText(db.version);
  $("#enabled").checked = st.enabled !== false;
  renderCustom();
  renderFollowedProducts();
  renderBatchSection(st.pending || {});
  checkForNewerBase();
  loadPage();
}

// Todo lo que se puede buscar: marcas, aerolíneas y tiendas/agencias.
function buildCorpus() {
  corpus = [];
  const seen = new Set();
  const push = (name, gid, label) => {
    const key = QED.norm(name);
    const k = key + "|" + gid;
    if (!key || seen.has(k) || !index.groups[gid]) return;
    seen.add(k);
    corpus.push({ key, name, gid, label });
  };
  for (const it of index.list) push(it.e.n, it.e.g, "Marca");
  for (const a of db.aerolineas || []) push(a.n, a.g, "Aerolínea");
  for (const f of QED.REP ? QED.REP.FONDOS : []) if (index.rep[f.id]) corpus.push({ key: QED.norm(f.nombre), name: f.nombre, gid: f.id, label: "Fondo de inversión", fund: true });
  for (const e of registry.sitios || []) push(e.nombre, e.g, e.tipo === "tienda" ? "Tienda" : e.tipo === "aerolinea" ? "Aerolínea" : e.tipo === "hospedaje" ? "Hospedaje" : "Agencia de viajes");
}

async function activeTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function travelHtml(res) {
  let h = "";
  if (res.mode === "hospedaje" && res.agency) return card(res.agency.nombre, res.agency.group, "Hospedaje");
  if (res.airline) h += card(res.airline.nombre, res.airline.group, "Aerolínea");
  if (res.agency) h += card(res.agency.nombre, res.agency.group, "Agencia");
  for (const a of res.airlines || []) {
    const timeWord = a.count === 1 ? t("time_singular") : t("time_plural");
    const seenText = t("times_seen", { count: a.count, times: timeWord });
    h += card(a.n, a.group, `Aerolínea · ${seenText}`);
  }
  return h || "Aún no se detectan aerolíneas en esta página.";
}

function altHtml(a) {
  if (!a || !a.items || !a.items.length) return "";
  const head = t("alt_header", { cat: esc(a.label.toLowerCase()), pais: esc(a.pais) });
  return `<div class="res"><div class="k">${head}</div>${a.items.map((it) =>
    `<div><b>${esc(it.marcas.join(", "))}</b> <span class="small">· ${esc(it.motivo)} · ${esc(it.group.empresa)}</span></div>`).join("")}</div>`;
}

async function loadPage() {
  const tab = await activeTab();
  if (!tab || !tab.id) return;
  try {
    const r = await api.tabs.sendMessage(tab.id, { type: "qed:get" });
    if (!r || !r.result) {
      $("#pageOut").textContent = "Esta página no es de un producto, vuelo u hospedaje, o aún se está leyendo.";
      $("#suggest").hidden = true;
      return;
    }
    const res = r.result;
    pageRes = Object.assign({ site: r.site, pageUrl: r.url || "" }, res);
    if (res.mode) {
      $("#pageOut").innerHTML = travelHtml(res);
      $("#suggest").hidden = true;
      return;
    }
    const brandToSuggest = res.brandText || res.title || "";
    let isUnknownProductBrand = !res.found && !!brandToSuggest;
    if (isUnknownProductBrand && index && res.brandText && QED.isKnownBrand && QED.isKnownBrand(index, res.brandText)) {
      isUnknownProductBrand = false;
    }
    const { userSuggestions = [] } = await api.storage.local.get("userSuggestions");
    const isAlreadySuggested = userSuggestions.some((s) => s && (QED.norm(s.brand) === QED.norm(brandToSuggest) || (s.brand && brandToSuggest && s.brand.toLowerCase() === brandToSuggest.toLowerCase())));

    if (isAlreadySuggested && isUnknownProductBrand) {
      $("#suggest").hidden = true;
      const fb = $("#suggestFeedback");
      fb.hidden = false;
      fb.innerHTML = `<div class="sug-already" style="color:#0284c7;font-size:11px;margin-top:6px;font-weight:500;">${t("suggest_already_submitted")}</div>`;
    } else {
      $("#suggest").hidden = !isUnknownProductBrand;
    }
    const storeLine = res.store && res.store.group ? `<div class="note">${t("shopping_at", { store: esc(res.store.nombre), empresa: esc(res.store.group.empresa), controlador: esc(res.store.group.controlador) })}</div>` : "";
    $("#pageOut").innerHTML = (res.found
      ? card(res.brand, res.group, `(${res.source})`)
      : `<div class="emp">${t("not_found_title")}</div><div>${res.brandText ? t("not_found_desc", { brand: esc(res.brandText) }) : t("not_found_unreadable")}</div>`) + altHtml(res.alternativas) + storeLine;
    if (!res.found && res.brandText) $("#addForm").marca.value = res.brandText;
  } catch (e) {
    $("#pageOut").textContent = "Abre un producto en una tienda, o una búsqueda de vuelos u hospedaje (si ya está abierta, recarga la página).";
    $("#suggest").hidden = true;
  }
}

function renderBatchSection(pending) {
  const unrecognized = Object.values(pending || {}).filter(
    (p) => (p.brand || p.title) && p.status !== "verificada" && p.status !== "enviada"
  ).sort((a, b) => (b.count || 0) - (a.count || 0));

  const batchSec = $("#batchSection");
  if (!batchSec) return;
  if (!unrecognized.length) {
    batchSec.hidden = true;
    return;
  }

  $("#batchCount").textContent = `${unrecognized.length} marcas sin reconocer`;
  batchSec.hidden = false;

  const topItems = unrecognized.slice(0, 40);
  const listEl = $("#batchList");
  listEl.innerHTML = topItems.map((it, idx) => {
    const bName = it.brand || it.title || "";
    const extra = [it.site, it.title && it.brand ? it.title : ""].filter(Boolean).join(" · ");
    return `<label class="batch-item">
      <input type="checkbox" checked data-idx="${idx}">
      <span class="batch-item-label"><b>${esc(bName)}</b>${extra ? ` <small class="small">(${esc(extra)})</small>` : ""}</span>
    </label>`;
  }).join("");

  $("#btnBatchToggle").onclick = () => {
    $("#batchBox").hidden = !$("#batchBox").hidden;
  };

  $("#btnBatchSend").onclick = async () => {
    const checkedBoxes = Array.from(listEl.querySelectorAll('input[type="checkbox"]:checked'));
    const chosen = checkedBoxes.map((cb) => topItems[parseInt(cb.dataset.idx, 10)]).filter(Boolean);
    if (!chosen.length) return;

    $("#btnBatchSend").disabled = true;
    const itemsPayload = chosen.map((c) => ({
      marca: c.brand || c.title || "",
      tienda: c.site || "",
      producto: c.title || ""
    }));

    let useGh = false;
    try { useGh = !!(await settings()).useGitHubIssues; } catch (_) {}
    if (useGh) {
      const ghUrl = (QED.ALT && QED.ALT.suggestionLink) ? QED.ALT.suggestionLink(proj, "marca", itemsPayload) : "";
      if (ghUrl) {
        if (api.tabs && api.tabs.create) await api.tabs.create({ url: ghUrl });
        else window.open(ghUrl, "_blank");
      }
    } else {
      // A la hoja, una por una (el fondo resuelve el dominio por el nombre de la tienda; lo que pase del límite queda en cola).
      for (const c of chosen) {
        try { await api.runtime.sendMessage({ type: "qed:suggest_brand", brand: c.brand || "", title: c.title || "", site: c.site || "", pais: "" }); } catch (_) {}
      }
    }

    const { pending: curPending = {} } = await api.storage.local.get("pending");
    for (const c of chosen) {
      const k = keyFor(c.brand, c.title);
      if (curPending[k]) {
        curPending[k].status = "enviada";
      }
    }
    await api.storage.local.set({ pending: curPending });

    $("#batchBox").hidden = true;
    renderBatchSection(curPending);
  };
}

function search(text) {
  const k = QED.norm(text);
  if (!k) { $("#searchOut").innerHTML = ""; return; }
  const hits = corpus.filter((c) => c.key.includes(k) || (k.includes(c.key) && c.key.length >= 3));
  hits.sort((a, b) => (a.key.startsWith(k) ? 0 : 1) - (b.key.startsWith(k) ? 0 : 1) || a.key.length - b.key.length);
  const seenG = new Set();
  const top = hits.filter((h) => { const kk = h.gid + h.label; if (seenG.has(kk)) return false; seenG.add(kk); return true; }).slice(0, 6);
  $("#searchOut").innerHTML = top.length
    ? top.map((h) => (h.fund ? fundCard(h.gid) : card(h.name, index.groups[h.gid], h.label))).join("")
    : `<div class="small">No está en la base. Puedes agregar una marca en «Agregar una marca».</div>`;
}

function renderCustom() {
  const ul = $("#customList");
  ul.innerHTML = custom.length ? "" : `<li class="small">Aún no agregas marcas.</li>`;
  custom.forEach((c, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span><b>${esc(c.marca)}</b> → ${esc(c.empresa)}</span><button title="Eliminar">Eliminar</button>`;
    li.querySelector("button").onclick = async () => { custom.splice(i, 1); await api.storage.local.set({ customBrands: custom }); index = QED.buildIndex(db, custom, extra.verified, extra.patches, extra.rep || {}); renderCustom(); };
    ul.appendChild(li);
  });
}

async function renderFollowedProducts() {
  const listEl = $("#followedList");
  if (!listEl) return;
  let items = [];
  try {
    const data = await api.storage.local.get("followedProducts");
    items = data.followedProducts || [];
  } catch (_) {}

  if (!items.length) {
    listEl.innerHTML = `<div class="small" style="color:#64748b;padding:8px 0;">${esc(t("followed_empty"))}</div>`;
    return;
  }

  listEl.innerHTML = items.map((it, idx) => {
    const reached = typeof it.currentPrice === "number" && typeof it.targetPrice === "number" && it.currentPrice <= it.targetPrice;
    const badgeHtml = reached
      ? `<span style="background:#dcfce7;color:#166534;font-size:10.5px;font-weight:700;padding:2px 6px;border-radius:4px;display:inline-block;margin-top:3px;">${esc(t("target_reached_badge"))}</span>`
      : "";
    const priceTxt = it.currency && QED.formatMoney ? QED.formatMoney(it.currentPrice, it.currency) : `$${it.currentPrice}`;
    const targetTxt = it.currency && QED.formatMoney ? QED.formatMoney(it.targetPrice, it.currency) : `$${it.targetPrice}`;
    const link = (it.url && /^https?:\/\//i.test(it.url))
      ? `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" style="font-weight:650;color:#1f6fb2;text-decoration:none;">${esc(it.title || it.site || "Producto")} ↗</a>`
      : `<b>${esc(it.title || it.site || "Producto")}</b>`;
    return `
      <div class="res" style="margin-bottom:8px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;position:relative;">
        <div style="padding-right:24px;">
          <div>${link}</div>
          <div class="small" style="color:#64748b;margin-top:2px;">${esc(it.site || "")} · ${esc(t("followed_badge_current", { price: priceTxt }))} · <b>${esc(t("followed_badge_target", { target: targetTxt }))}</b></div>
          ${badgeHtml}
        </div>
        <button type="button" class="btn-del-followed" data-idx="${idx}" aria-label="${esc(t("btn_unfollow_target"))}" style="position:absolute;top:6px;right:6px;background:transparent;border:0;color:#94a3b8;font-size:16px;cursor:pointer;padding:2px 6px;line-height:1;">&times;</button>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll(".btn-del-followed").forEach((btn) => {
    btn.onclick = async () => {
      const idx = parseInt(btn.getAttribute("data-idx"), 10);
      items.splice(idx, 1);
      await api.storage.local.set({ followedProducts: items });
      renderFollowedProducts();
    };
  });
}

const clearFollowedPopBtn = $("#btnClearFollowedPopup");
if (clearFollowedPopBtn) {
  clearFollowedPopBtn.onclick = async () => {
    await api.storage.local.set({ followedProducts: [] });
    renderFollowedProducts();
  };
}

document.querySelectorAll("nav button").forEach((b) => b.onclick = () => {
  document.querySelectorAll("nav button, .tab").forEach((x) => x.classList.remove("on"));
  b.classList.add("on"); $("#" + b.dataset.tab).classList.add("on");
  if (b.dataset.tab === "search") $("#q").focus();
  if (b.dataset.tab === "followed") renderFollowedProducts();
});
$("#q").addEventListener("input", (e) => search(e.target.value));
$("#enabled").addEventListener("change", (e) => api.storage.local.set({ enabled: e.target.checked }));
if ($("#popupCountry")) {
  $("#popupCountry").addEventListener("change", async (e) => {
    const nextPais = String((e.target && e.target.value) || "México").trim();
    const nextMoneda = POPUP_COUNTRY_CURRENCY[nextPais] || (QED && QED.currencyForCountry ? QED.currencyForCountry(nextPais) : "") || "";
    try {
      const curSettings = await settings();
      const updatedSettings = Object.assign({}, curSettings, {
        pais: nextPais,
        country: nextPais
      });
      if (nextMoneda) {
        updatedSettings.moneda = nextMoneda;
        updatedSettings.currency = nextMoneda;
      }
      await api.storage.local.set({
        settings: updatedSettings,
        gina_country: nextPais
      });
    } catch (_) {}
  });
}
$("#showCard").onclick = async () => { const t = await activeTab(); try { await api.tabs.sendMessage(t.id, { type: "qed:show" }); window.close(); } catch (e) {} };

$("#addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const item = { confianza: "Agregada por ti" };
  for (const [k, v] of f.entries()) if (String(v).trim()) item[k] = String(v).trim();
  if (item.url && !/^https?:\/\//i.test(item.url)) delete item.url;
  custom = custom.filter((c) => QED.norm(c.marca) !== QED.norm(item.marca)).concat([item]);
  await api.storage.local.set({ customBrands: custom });
  index = QED.buildIndex(db, custom, extra.verified, extra.patches, extra.rep || {});
  e.target.reset(); renderCustom();
});

// Sugerencia de marca: envío directo al proyecto
$("#suggest").onclick = async () => {
  if (!pageRes) return;
  const brand = pageRes.brandText || "";
  const title = pageRes.title || "";
  // Dominio real de la página (la hoja exige dominio, no el nombre de la tienda).
  let site = "";
  try { site = new URL(pageRes.pageUrl).hostname; } catch (_) { site = pageRes.site ? (pageRes.site.d || "") : ""; }
  const pais = pageRes.site ? pageRes.site.pais : "";

  let showGh = false;
  try {
    const s = await settings();
    showGh = !!s.useGitHubIssues;
  } catch (_) {}

  if (showGh) {
    const projectObj = (typeof PROJ !== "undefined" ? PROJ : QED.PROJECT) || {};
    const sugData = (QED.ALT && QED.ALT.suggestionMailData)
      ? QED.ALT.suggestionMailData(projectObj, "marca", [{ marca: brand, tienda: site, producto: title }])
      : { gh: "" };
    if (sugData.gh) {
      $("#suggest").hidden = true;
      const fb = $("#suggestFeedback");
      fb.hidden = false;
      fb.innerHTML = `
        <div style="font-size:11px;color:#64748b;margin-bottom:6px;">${t("sug_privacy_notice_drive")}</div>
        <a href="${esc(sugData.gh)}" id="pop-gh" class="btn ghost" style="text-align:left;" target="_blank" rel="noopener noreferrer">${t("sug_opt_github")}</a>
      `;
      return;
    }
  }

  $("#suggest").disabled = true;
  $("#suggest").style.opacity = "0.5";
  try {
    const r = await api.runtime.sendMessage({
      type: "qed:suggest_brand",
      brand: brand,
      title: title,
      site: site,
      pais: pais
    });
    const st = (r && r.status) || "";
    const fb = $("#suggestFeedback");
    fb.hidden = false;
    if (st === "rechazada") {
      $("#suggest").disabled = false;
      $("#suggest").style.opacity = "1";
      fb.innerHTML = `<div style="color:#b91c1c;font-size:12px;margin-top:6px;">${t("suggest_rejected")}</div>`;
      return;
    }
    $("#suggest").hidden = true;
    const sent = st === "enviada" || st === "github";
    const projCfg = (typeof PROJ !== "undefined" ? PROJ : QED.PROJECT) || {};
    const hasSvc = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(projCfg.sugerencias_url || "");
    let backup = "";
    if (!sent && !hasSvc) {
      try {
        const sd = (QED.ALT && QED.ALT.suggestionMailData)
          ? QED.ALT.suggestionMailData(projCfg, "marca", [{ marca: brand, tienda: site, producto: title }])
          : { gh: "" };
        const href = sd.gh || sd.mailto || "";
        if (/^https?:\/\/|^mailto:/i.test(href)) {
          backup = `<a href="${esc(href)}" class="btn ghost" style="text-align:left;margin-top:6px;display:inline-block;" target="_blank" rel="noopener noreferrer">${esc(t(sd.gh ? "sug_opt_github" : "sug_opt_mailto"))}</a>`;
        }
      } catch (_) {}
    }
    const msgKey = sent ? "suggest_sent_thanks" : (hasSvc ? "suggest_queued" : "suggest_queued_local");
    fb.innerHTML = `
      <div role="status" style="color:#166534;font-size:12px;font-weight:600;margin-top:6px;">${esc(t(msgKey))}</div>${backup}
    `;
  } catch (_) {
    $("#suggest").disabled = false;
    $("#suggest").style.opacity = "1";
  }
};

// Sugerencia de alternativa local: 1 clic sin forzar GitHub
$("#altForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries());
  // Va directo a la hoja del proyecto (sin correo ni texto para copiar).
  let r = null;
  try { r = await api.runtime.sendMessage({ type: "qed:suggest_alternative", alternative: f }); } catch (_) {}
  const st = (r && r.status) || "";
  const fb = $("#altFeedback");
  fb.hidden = false;
  if (st === "rechazada") {
    fb.innerHTML = `<div style="color:#b91c1c;">${esc(t("suggest_rejected"))}</div>`;
    return;
  }
  e.target.reset();
  fb.innerHTML = `<div><b>${esc(st === "enviada" ? t("suggest_sent_thanks") : t("suggest_queued"))}</b></div>`;
});

if ($("#btnUpdateBase")) {
  $("#btnUpdateBase").onclick = async () => {
    $("#btnUpdateBase").disabled = true;
    $("#btnUpdateBase").textContent = "Actualizando…";
    try {
      const res = await api.runtime.sendMessage({ type: "qed:updateBase" });
      if (res && res.ok) {
        $("#updateBanner").hidden = true;
        db = await (await fetch(api.runtime.getURL("data/brands.json"))).json();
        const st = await api.storage.local.get("remoteBase");
        if (st.remoteBase && st.remoteBase.data) db = st.remoteBase.data;
        if ($("#baseDate")) $("#baseDate").textContent = baseDateText(db.version);
        $("#count").textContent = `${db.marcas.length + custom.length} marcas · ${Object.keys(db.grupos).length} grupos · base ${db.version}`;
      }
    } catch (e) {
      $("#btnUpdateBase").disabled = false;
      $("#btnUpdateBase").textContent = "Actualizar";
    }
  };
}

$("#openOptions").onclick = () => api.runtime.openOptionsPage();
init();
