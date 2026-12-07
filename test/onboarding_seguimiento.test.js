// SPDX-License-Identifier: MIT
// Project Gina — Pruebas unitarias de Onboarding (bienvenida) y Seguimiento local de precio objetivo (Opción B)
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { JSDOM, VirtualConsole } = require("jsdom");

const EXT = path.join(__dirname, "..", "extension");
let pass = 0, total = 0;
function check(name, ok, detail) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail && !ok ? " → " + detail : ""}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const virtualConsole = new VirtualConsole();
virtualConsole.on("error", () => {});
virtualConsole.on("warn", () => {});

async function runTests() {
  console.log("Iniciando pruebas de Onboarding y Seguimiento de precio objetivo (test/onboarding_seguimiento.test.js)...\n");

  // ============================================================================
  // BLOQUE 1: Onboarding al instalar (30 segundos)
  // ============================================================================
  console.log("--- 1. Onboarding al instalar ---");

  // 1.1 Verificación de trigger en background.js
  {
    const bgCode = fs.readFileSync(path.join(EXT, "src/background.js"), "utf8");
    const hasOnInstalledCheck = bgCode.includes('details.reason === "install"') && bgCode.includes("options/bienvenida.html");
    check("1.1 background.js abre bienvenida.html al instalar (details.reason === 'install')", hasOnInstalledCheck);
  }

  // 1.2 Estructura y semántica de bienvenida.html
  {
    const bienvenidaHtmlPath = path.join(EXT, "options/bienvenida.html");
    check("1.2a bienvenida.html existe", fs.existsSync(bienvenidaHtmlPath));

    const bienvenidaHtml = fs.readFileSync(bienvenidaHtmlPath, "utf8");
    const dom = new JSDOM(bienvenidaHtml, { virtualConsole });
    const doc = dom.window.document;

    const hasDoctype = bienvenidaHtml.trim().toLowerCase().startsWith("<!doctype html>");
    const hasLang = doc.documentElement.getAttribute("lang") === "es";
    const h1Count = doc.querySelectorAll("h1").length;
    const step1 = doc.querySelector("#step1");
    const step2 = doc.querySelector("#step2");
    const step3 = doc.querySelector("#step3");
    const countrySelect = doc.querySelector("#country_select");
    const finishBtn = doc.querySelector("#btnFinish");

    check("1.2b bienvenida.html tiene DOCTYPE, lang='es' y exactamente un <h1>", hasDoctype && hasLang && h1Count === 1);
    check("1.2c bienvenida.html contiene los 3 pasos claramente estructurados", !!step1 && !!step2 && !!step3);
    check("1.2d Campos clave presentes (country_select, botón finalizar, etc.)", !!countrySelect && !!finishBtn);

    const profileAllRadio = doc.querySelector('input[type="radio"][name="userProfile"][value="todos"]');
    const checkedProfile = doc.querySelector('input[type="radio"][name="userProfile"]:checked');
    check("1.2f Perfil 'todos' existe y está marcado por defecto en bienvenida.html",
      !!profileAllRadio && !!checkedProfile && checkedProfile.value === "todos");

    const inputs = doc.querySelectorAll("input, select, textarea");
    let allLabeled = true;
    for (const input of inputs) {
      const parentLabel = input.closest("label");
      const hasAria = input.getAttribute("aria-label") || input.getAttribute("aria-labelledby");
      const id = input.id;
      const forLabel = id ? doc.querySelector(`label[for="${id}"]`) : null;
      if (!parentLabel && !hasAria && !forLabel) {
        allLabeled = false;
        break;
      }
    }
    check("1.2e Todos los inputs y selects tienen etiqueta accesible asociada", allLabeled);
  }

  // 1.3 Comportamiento de guardado en bienvenida.js
  {
    const mockStorage = {};
    const mockChrome = {
      storage: {
        local: {
          get: (keys, cb) => {
            const res = {};
            const arr = Array.isArray(keys) ? keys : [keys];
            for (const k of arr) if (mockStorage[k] !== undefined) res[k] = mockStorage[k];
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: (obj, cb) => {
            Object.assign(mockStorage, obj);
            if (cb) cb();
            return Promise.resolve();
          }
        }
      }
    };

    const html = fs.readFileSync(path.join(EXT, "options/bienvenida.html"), "utf8");
    const dom = new JSDOM(html, { virtualConsole, runScripts: "outside-only" });
    dom.window.chrome = mockChrome;
    dom.window.browser = mockChrome;

    const vmCtx = dom.getInternalVMContext();
    vmCtx.chrome = mockChrome;
    vmCtx.browser = mockChrome;

    for (const s of ["src/reputation.js", "src/i18n.js", "options/bienvenida.js"]) {
      vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), vmCtx);
    }

    await sleep(20);

    const doc = dom.window.document;
    const countrySel = doc.querySelector("#country_select");
    if (countrySel) countrySel.value = "México";
    const finishBtn = doc.querySelector("#btnFinish");
    if (finishBtn) finishBtn.click();

    await sleep(40);

    check("1.3a Guardado en storage.local registra 'onboarding' con completed: true",
      mockStorage.onboarding && mockStorage.onboarding.completed === true);
    check("1.3b Guardado registra 'gina_user_profile' ('todos' por defecto) y 'settings'",
      mockStorage.gina_user_profile === "todos" &&
      mockStorage.settings && (mockStorage.settings.country === "México" || mockStorage.settings.pais === "México"));
  }

  // ============================================================================
  // BLOQUE 2: Precio por unidad de medida destacado
  // ============================================================================
  console.log("\n--- 2. Precio por unidad de medida ---");

  {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", { virtualConsole, runScripts: "outside-only" });
    for (const s of ["src/semejanza.js", "src/i18n.js"]) {
      vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), dom.getInternalVMContext());
    }
    const calc = dom.window.QED.calculateUnitPrice;

    const u1 = calc(100, { valor: 1000, unidad: "g" }, 1);
    check("2.1a 1000g a $100 da $100.00/kg", u1 && u1.unitPrice === 100 && u1.unitLabel === "/kg");

    const u2 = calc(25, { valor: 100, unidad: "g" }, 1);
    check("2.1b 100g a $25 da $25.00/100 g", u2 && u2.unitPrice === 25 && u2.unitLabel === "/100 g");

    const u3 = calc(50, { valor: 1000, unidad: "ml" }, 1);
    check("2.1c 1000ml a $50 da $50.00/L", u3 && u3.unitPrice === 50 && u3.unitLabel === "/L");

    const u4 = calc(120, null, 6);
    check("2.1d Multipack 6 piezas a $120 da $20.00/pza", u4 && u4.unitPrice === 20 && u4.unitLabel === "/pza");
  }

  // 2.2 Renderizado visible en card.js
  {
    const cardDom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://www.walmart.com.mx/ip/test/123", runScripts: "outside-only" });
    cardDom.window.__GINA_SHADOW_OPEN__ = true;
    for (const s of ["src/matcher.js", "src/reputation.js", "src/alternativas.js", "src/semejanza.js", "src/i18n.js", "src/card.js"]) {
      vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), cardDom.getInternalVMContext());
    }

    cardDom.window.QED.showCard({
      found: true,
      brand: "Nutella",
      title: "Nutella Crema de Avellana 1 kg Frasco",
      reliabilityEval: {
        price: { amount: 160, currency: "MXN", formatted: "$160.00" },
        productId: { id: "NUT1000", type: "asin" }
      }
    }, {});

    const host = cardDom.window.document.getElementById("gina-tarjeta");
    const shadow = host && host.shadowRoot;
    const unitBadge = shadow && shadow.querySelector(".price-unit-badge");

    check("2.2a Tarjeta renderiza insignia destacada de precio por unidad (.price-unit-badge)",
      !!unitBadge && unitBadge.textContent.includes("/kg"));
  }

  // ============================================================================
  // BLOQUE 3: Botón y Seguimiento local de precio objetivo
  // ============================================================================
  console.log("\n--- 3. Seguimiento local de precio objetivo ---");

  {
    const mockStorage = {
      followedProducts: []
    };

    const mockChrome = {
      storage: {
        local: {
          get: (keys, cb) => {
            const res = {};
            const arr = Array.isArray(keys) ? keys : [keys];
            for (const k of arr) if (mockStorage[k] !== undefined) res[k] = mockStorage[k];
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: (obj, cb) => {
            Object.assign(mockStorage, obj);
            if (cb) cb();
            return Promise.resolve();
          }
        }
      }
    };

    const cardDom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://www.amazon.com.mx/dp/B00TEST01", runScripts: "outside-only" });
    cardDom.window.__GINA_SHADOW_OPEN__ = true;
    cardDom.window.chrome = mockChrome;
    cardDom.window.browser = mockChrome;

    const vmCtx = cardDom.getInternalVMContext();
    vmCtx.chrome = mockChrome;
    vmCtx.browser = mockChrome;

    for (const s of ["src/matcher.js", "src/reputation.js", "src/alternativas.js", "src/semejanza.js", "src/i18n.js", "src/card.js"]) {
      vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), vmCtx);
    }

    cardDom.window.QED.showCard({
      found: true,
      brand: "Sony",
      title: "Audífonos Inalámbricos Sony WH-1000XM5",
      store: { nombre: "Amazon México", dominio: "amazon.com.mx" },
      reliabilityEval: {
        price: { amount: 6500, currency: "MXN", formatted: "$6,500.00" },
        productId: { id: "B00TEST01", type: "asin" },
        targetPrice: 5850
      }
    }, {});

    const host = cardDom.window.document.getElementById("gina-tarjeta");
    const shadow = host && host.shadowRoot;
    const followBtn = shadow && shadow.querySelector(".btn-follow-target");

    check("3.1a Botón 'Seguir precio objetivo' (.btn-follow-target) está presente en la tarjeta", !!followBtn);

    if (followBtn) followBtn.click();
    await sleep(40);

    check("3.1b Clic en botón guarda producto en followedProducts de storage.local",
      mockStorage.followedProducts && mockStorage.followedProducts.length === 1 &&
      mockStorage.followedProducts[0].id === "B00TEST01" &&
      mockStorage.followedProducts[0].targetPrice === 5850);

    // Simular límite de 50 productos
    const fake55 = [];
    for (let i = 0; i < 55; i++) {
      fake55.push({ site: "amazon.com.mx", id: "P" + i, title: "Prod " + i, currentPrice: 100, targetPrice: 90, currency: "MXN", date: Date.now() });
    }
    mockStorage.followedProducts = fake55;

    if (followBtn) followBtn.click(); // unfollow
    await sleep(40);
    if (followBtn) followBtn.click(); // re-follow
    await sleep(40);

    check("3.1c Lista acotada a máximo 50 productos",
      mockStorage.followedProducts.length <= 50);

    // Revisita de producto con cambio de precio (Bug funcional 2)
    mockStorage.followedProducts = [{
      site: "amazon.com.mx",
      id: "B00TEST02",
      title: "Sony WH-1000XM5",
      currentPrice: 6500,
      targetPrice: 5850,
      currency: "MXN",
      date: Date.now() - 50000
    }];

    cardDom.window.QED.showCard({
      found: true,
      brand: "Sony",
      title: "Audífonos Inalámbricos Sony WH-1000XM5",
      store: { nombre: "Amazon México", dominio: "amazon.com.mx" },
      reliabilityEval: {
        price: { amount: 5400, currency: "MXN", formatted: "$5,400.00" },
        productId: { id: "B00TEST02", type: "asin" },
        targetPrice: 5850
      }
    }, {});
    await sleep(40);

    const revisitedItem = mockStorage.followedProducts.find((it) => it.id === "B00TEST02");
    const revisitShadow = cardDom.window.document.getElementById("gina-tarjeta").shadowRoot;
    const revisitBtn = revisitShadow && revisitShadow.querySelector(".btn-follow-target");

    check("3.1d Revisitando producto seguido actualiza currentPrice y fecha al bajar de precio",
      revisitedItem && revisitedItem.currentPrice === 5400 && revisitedItem.date >= Date.now() - 5000);
    check("3.1e Botón en producto ya seguido muestra estado activo",
      revisitBtn && revisitBtn.getAttribute("data-followed") === "true");
  }

  // ============================================================================
  // BLOQUE 4: Sección de productos seguidos en Popup y borrado en Opciones
  // ============================================================================
  console.log("\n--- 4. Integración en Popup y Opciones ---");

  {
    const popupHtml = fs.readFileSync(path.join(EXT, "popup/popup.html"), "utf8");
    const popDom = new JSDOM(popupHtml, { virtualConsole });
    const doc = popDom.window.document;

    const followedTabBtn = doc.querySelector('nav button[data-tab="followed"]');
    const followedSection = doc.querySelector('section#followed');
    const clearFollowedBtn = doc.querySelector('#btnClearFollowedPopup');

    check("4.1a Popup cuenta con pestaña 'Seguidos' y sección #followed",
      !!followedTabBtn && !!followedSection);
    check("4.1b Popup cuenta con botón para vaciar productos seguidos",
      !!clearFollowedBtn);

    const popupCountry = doc.querySelector("#popupCountry");
    const popupCountryLabeled = !!popupCountry && (
      !!popupCountry.closest("label") ||
      !!popupCountry.getAttribute("aria-label") ||
      !!popupCountry.getAttribute("aria-labelledby") ||
      !!doc.querySelector('label[for="popupCountry"]')
    );
    check("4.1c Popup incluye selector accesible #popupCountry con opciones de país/moneda",
      !!popupCountry && popupCountry.tagName === "SELECT" && popupCountry.options.length >= 5 && popupCountryLabeled);
  }

  // 4.1d Persistencia de #popupCountry en popup.js
  {
    const mockStorage = {
      settings: { pais: "México", country: "México" },
      enabled: true,
      followedProducts: []
    };
    const mockChrome = {
      runtime: {
        getURL: (p) => "ext://" + p,
        sendMessage: async () => ({}),
        getManifest: () => ({ version: "3.3.0" })
      },
      tabs: {
        query: async () => []
      },
      storage: {
        local: {
          get: (keys, cb) => {
            const res = {};
            const arr = Array.isArray(keys) ? keys : (typeof keys === "string" ? [keys] : Object.keys(mockStorage));
            for (const k of arr) if (mockStorage[k] !== undefined) res[k] = mockStorage[k];
            if (cb) cb(res);
            return Promise.resolve(res);
          },
          set: (obj, cb) => {
            Object.assign(mockStorage, obj);
            if (cb) cb();
            return Promise.resolve();
          }
        }
      }
    };

    const popupHtml = fs.readFileSync(path.join(EXT, "popup/popup.html"), "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
    const popDom = new JSDOM(popupHtml, { url: "chrome-extension://gina/popup/popup.html", virtualConsole, runScripts: "outside-only" });
    popDom.window.chrome = mockChrome;
    popDom.window.browser = mockChrome;
    popDom.window.fetch = async (u) => {
      const relPath = String(u).replace(/^ext:\/\//, "");
      const fullPath = path.join(EXT, relPath);
      if (fs.existsSync(fullPath)) {
        return { ok: true, json: async () => JSON.parse(fs.readFileSync(fullPath, "utf8")) };
      }
      return { ok: false, json: async () => ({}) };
    };
    const vmCtx = popDom.getInternalVMContext();
    vmCtx.chrome = mockChrome;
    vmCtx.browser = mockChrome;
    vmCtx.fetch = popDom.window.fetch;

    for (const s of ["src/matcher.js", "src/reputation.js", "src/alternativas.js", "src/i18n.js", "popup/popup.js"]) {
      vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), vmCtx);
    }

    await sleep(60);

    const sel = popDom.window.document.querySelector("#popupCountry");
    const targetVal = sel && Array.from(sel.options).some((o) => o.value === "España")
      ? "España"
      : (sel && sel.options.length > 1 ? sel.options[1].value : "");
    if (sel && targetVal) {
      sel.value = targetVal;
      sel.dispatchEvent(new popDom.window.Event("change", { bubbles: true }));
    }
    await sleep(40);

    const savedPais = mockStorage.settings && (mockStorage.settings.pais || mockStorage.settings.country);
    check("4.1d Cambiar #popupCountry persiste el país en storage.local.settings",
      !!sel && !!targetVal && savedPais === targetVal,
      `esperado=${targetVal}, guardado=${savedPais}`);
  }

  // ============================================================================
  // BLOQUE 5: Tarjeta (botón sugerir alternativa, eco-box y perfil 'todos')
  // ============================================================================
  console.log("\n--- 5. Tarjeta: sugerencia de alternativa, eco-box y perfil 'todos' ---");

  {
    const runCardEnv = (storageInit) => {
      const store = Object.assign({}, storageInit);
      const sent = [];
      const mockChrome = {
        runtime: { sendMessage: async (m) => { sent.push(m); return { ok: true, status: "enviada" }; } },
        storage: {
          local: {
            get: (keys, cb) => {
              const res = {};
              const arr = Array.isArray(keys) ? keys : [keys];
              for (const k of arr) if (store[k] !== undefined) res[k] = store[k];
              if (cb) cb(res);
              return Promise.resolve(res);
            },
            set: (obj, cb) => {
              Object.assign(store, obj);
              if (cb) cb();
              return Promise.resolve();
            }
          }
        }
      };
      const dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://www.amazon.com.mx/dp/B00PERSIL1",
        virtualConsole,
        runScripts: "outside-only"
      });
      dom.window.__GINA_SHADOW_OPEN__ = true;
      dom.window.chrome = mockChrome;
      dom.window.browser = mockChrome;
      const vmCtx = dom.getInternalVMContext();
      vmCtx.chrome = mockChrome;
      vmCtx.browser = mockChrome;
      for (const s of ["src/matcher.js", "src/reputation.js", "src/alternativas.js", "src/semejanza.js", "src/i18n.js", "src/card.js"]) {
        vm.runInContext(fs.readFileSync(path.join(EXT, s), "utf8"), vmCtx);
      }
      if (dom.window.QED && dom.window.QED.I18N && dom.window.QED.I18N.setLang) {
        dom.window.QED.I18N.setLang("es");
      }
      return { dom, store, sent };
    };

    // 5.1 Botón correcto en #sec-mkt cuando res.found === true vs false
    const envFound = runCardEnv({});
    envFound.dom.window.QED.showCard({
      found: true,
      brand: "Persil",
      title: "Detergente Persil 5L",
      group: { empresa: "Henkel", controlador: "Familia Henkel", pais: "Alemania", tipo: "Familia" },
      alternativas: { items: [], cat: "limpieza", label: "Limpieza", pais: "México" },
      store: { nombre: "Amazon México", pais: "México", d: "amazon.com.mx" }
    }, {});
    const shFound = envFound.dom.window.document.getElementById("gina-tarjeta").shadowRoot;
    const mktBtnFound = shFound.querySelector("#sec-mkt #card-suggest-btn");
    const mktBtnText = mktBtnFound ? mktBtnFound.textContent.trim() : "";
    if (mktBtnFound) mktBtnFound.click();
    await sleep(30);
    check("5.1a En #sec-mkt con res.found=true y sin alternativas, botón dice 'Sugerir alternativa local' y envía tipo='alternativa'",
      !!mktBtnFound && /alternativa local/i.test(mktBtnText) && !/esta marca/i.test(mktBtnText) &&
      envFound.sent[0] && envFound.sent[0].tipo === "alternativa",
      JSON.stringify({ mktBtnText, sent: envFound.sent[0] }));

    const envNotFound = runCardEnv({});
    envNotFound.dom.window.QED.showCard({
      found: false,
      brandText: "Marca Nueva X",
      title: "Producto X",
      store: { nombre: "Amazon México", pais: "México", d: "amazon.com.mx" }
    }, {});
    const shNotFound = envNotFound.dom.window.document.getElementById("gina-tarjeta").shadowRoot;
    const mktBtnNotFound = shNotFound.querySelector("#sec-mkt #card-suggest-btn");
    const mktBtnNotFoundText = mktBtnNotFound ? mktBtnNotFound.textContent.trim() : "";
    check("5.1b En #sec-mkt con !res.found, botón dice 'Sugerir esta marca al proyecto'",
      !!mktBtnNotFound && /esta marca/i.test(mktBtnNotFoundText), mktBtnNotFoundText);

    // 5.2 Apartado de Ecología e Impacto Ambiental (.eco-box) en #sec-own
    const envEcoEvents = runCardEnv({});
    envEcoEvents.dom.window.QED.showCard({
      found: true,
      brand: "MarcaEco",
      title: "Aceite de Oliva Orgánico",
      group: {
        empresa: "Grupo Eco SA",
        controlador: "Accionistas",
        pais: "España",
        rep: {
          nombre: "Grupo Eco SA",
          eventos: [{
            tema: "ambiente",
            titulo: "Sanción por vertido industrial",
            resumen: "Multa administrativa por incumplimiento ambiental en planta.",
            anio: 2023,
            estado: "multa",
            fuente: "Ministerio de Medio Ambiente",
            url: "https://ejemplo.gob.es/sancion-2023"
          }]
        }
      },
      productNotices: [{
        tipo: "oficial",
        categoria: "calidad",
        resultado: "positivo",
        titulo: "USDA Organic",
        texto: "Certificación oficial USDA Organic verificada",
        autoridad: "USDA",
        url: "https://www.usda.gov/organic"
      }]
    }, {});
    const ecoBox1 = envEcoEvents.dom.window.document.getElementById("gina-tarjeta").shadowRoot.querySelector("#sec-own .eco-box");
    const ecoTxt1 = ecoBox1 ? ecoBox1.textContent : "";
    const ecoLinks1 = ecoBox1 ? Array.from(ecoBox1.querySelectorAll("a")).map((a) => a.href) : [];
    check("5.2a .eco-box muestra eventos tema='ambiente' (resumen, año y enlace) y avisos orgánicos oficiales",
      !!ecoBox1 && ecoTxt1.includes("Multa administrativa") && ecoTxt1.includes("2023") &&
      ecoTxt1.includes("USDA Organic") && ecoLinks1.some((u) => u.includes("ejemplo.gob.es/sancion-2023")),
      ecoTxt1.slice(0, 160));

    const envEcoNoAlerts = runCardEnv({});
    envEcoNoAlerts.dom.window.QED.showCard({
      found: true,
      brand: "MarcaSinEco",
      group: {
        empresa: "Grupo Laboral SA",
        controlador: "Accionistas",
        rep: {
          nombre: "Grupo Laboral SA",
          eventos: [{ tema: "laboral", titulo: "Demanda laboral", anio: 2022, estado: "acuerdo", url: "https://ejemplo.com/1" }]
        }
      }
    }, {});
    const ecoBox2 = envEcoNoAlerts.dom.window.document.getElementById("gina-tarjeta").shadowRoot.querySelector("#sec-own .eco-box");
    check("5.2b .eco-box muestra 'eco_no_alerts' cuando hay reputación auditada sin eventos ambientales",
      !!ecoBox2 && /sin alertas ambientales/i.test(ecoBox2.textContent), ecoBox2 ? ecoBox2.textContent : "sin .eco-box");

    const envEcoNotAudited = runCardEnv({});
    envEcoNotAudited.dom.window.QED.showCard({
      found: true,
      brand: "MarcaSinAuditoria",
      group: { empresa: "Pyme Local", controlador: "Familia" }
    }, {});
    const ecoBox3 = envEcoNotAudited.dom.window.document.getElementById("gina-tarjeta").shadowRoot.querySelector("#sec-own .eco-box");
    check("5.2c .eco-box muestra 'eco_not_audited' cuando el grupo no tiene historial auditado",
      !!ecoBox3 && /sin auditor[ií]a ambiental/i.test(ecoBox3.textContent), ecoBox3 ? ecoBox3.textContent : "sin .eco-box");

    // 5.3 Perfil "todos" en getSavedSection
    const envTodosCompact = runCardEnv({ gina_user_profile: "todos" });
    envTodosCompact.dom.window.QED.showCard({
      found: true,
      brand: "Persil",
      group: { empresa: "Henkel", controlador: "Familia Henkel" },
      store: { id: "amazon-mx", nombre: "Amazon México" }
    }, {});
    await sleep(30);
    const shTodos1 = envTodosCompact.dom.window.document.getElementById("gina-tarjeta").shadowRoot;
    const expandedBtns1 = Array.from(shTodos1.querySelectorAll('.sec-btn[aria-expanded="true"]'));
    const vitalStrip1 = shTodos1.querySelector(".vital-strip");
    check("5.3a Perfil 'todos' sin sección guardada inicia compacto con .vital-strip visible",
      expandedBtns1.length === 0 && !!vitalStrip1);

    const envTodosSaved = runCardEnv({ gina_user_profile: "todos", "gina_sec_amazon-mx": "mkt" });
    envTodosSaved.dom.window.QED.showCard({
      found: true,
      brand: "Persil",
      group: { empresa: "Henkel", controlador: "Familia Henkel" },
      store: { id: "amazon-mx", nombre: "Amazon México" }
    }, {});
    await sleep(30);
    const shTodos2 = envTodosSaved.dom.window.document.getElementById("gina-tarjeta").shadowRoot;
    const mktExpanded = shTodos2.querySelector('.sec-btn[data-sec="mkt"]').getAttribute("aria-expanded") === "true";
    check("5.3b Perfil 'todos' respeta la última sección abierta guardada (gina_sec_<siteKey>)", mktExpanded);
  }

  {
    const optionsHtml = fs.readFileSync(path.join(EXT, "options/options.html"), "utf8");
    const optDom = new JSDOM(optionsHtml, { virtualConsole });
    const doc = optDom.window.document;

    const clearOptBtn = doc.querySelector('#clearFollowedProducts');
    const statsEl = doc.querySelector('#followedStats');

    check("4.2a Opciones incluye botón #clearFollowedProducts y contenedor de estado #followedStats",
      !!clearOptBtn && !!statsEl);
  }

  console.log(`\nResultado: ${pass}/${total} pruebas pasaron.`);
  process.exit(pass === total ? 0 : 1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
