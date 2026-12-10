import { test, expect } from "@playwright/test";

async function isolateExternalMapServices(page: import("@playwright/test").Page) {
  await page.route("**/api/map/cadastral**", (route) => route.abort());
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
}

async function openContactFilters(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Mostra filtri" }).click();
}

test("login demo leads to census dashboard", async ({ page }) => { await page.goto("/login"); await page.getByRole("link",{name:/Entra nella demo LAB/}).click(); await expect(page.getByRole("heading",{name:"Censimento LAB"})).toBeVisible() });
test("performance dashboard exposes operational and commercial views",async({page})=>{await page.goto("/");await expect(page.getByRole("heading",{name:"Performance e attività"})).toBeVisible();await expect(page.getByLabel("Filtri dashboard")).toBeVisible();await expect(page.getByText("Gestite correttamente")).toBeVisible();await expect(page.getByRole("heading",{name:"Scadenze incarichi"})).toBeVisible();await expect(page.getByText(/Operatori · ultimi 12 mesi/)).toBeVisible()});
test("contacts can be filtered", async ({ page }) => { await page.goto("/censimento/contatti"); await openContactFilters(page); await page.getByLabel("Ricerca rapida").fill("Via Roma"); await expect(page.getByText(/risultati/).first()).toBeVisible() });
test("contacts list keeps open and adds direct edit",async({page})=>{await page.goto("/censimento/contatti");const firstRow=page.locator("tbody tr").first();await expect(firstRow.getByRole("link",{name:"Apri"})).toBeVisible();const edit=firstRow.getByRole("link",{name:"Modifica"});await expect(edit).toBeVisible();await expect(edit).toHaveAttribute("href",/\/modifica$/)});
test("contacts use a contained sticky table on desktop and cards on mobile",async({page})=>{await page.goto("/censimento/contatti");await expect(page.getByRole("button",{name:"Mostra filtri"})).toBeVisible();const table=page.getByLabel("Tabella contatti censimento");await expect(table).toBeVisible();expect(await table.evaluate(element=>getComputedStyle(element).overflowY)).toBe("auto");expect(await page.getByRole("columnheader",{name:"Contatto",exact:true}).evaluate(element=>getComputedStyle(element).position)).toBe("sticky");await page.setViewportSize({width:390,height:844});await expect(table).toBeHidden();const cards=page.getByLabel("Contatti censimento",{exact:true});await expect(cards).toBeVisible();await expect(cards.locator("article").first().getByRole("link",{name:"Apri"})).toBeVisible();expect(await cards.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true)});
test("operational filters and age are visible in the real contacts workflow", async ({ page }) => { await page.goto("/censimento/contatti"); await expect(page.getByRole("columnheader",{name:"Giorni dall'ultimo contatto"})).toBeVisible(); await openContactFilters(page); await page.getByLabel("Attività operativa").selectOption("never"); await expect(page.getByText(/risultati/).first()).toBeVisible(); await expect(page.getByText("Mai contattato").first()).toBeVisible() });
test("overdue and stale operational filters return matching contacts",async({page})=>{await page.goto("/censimento/contatti");await openContactFilters(page);await page.getByLabel("Attività operativa").selectOption("recallOverdue");await expect(page.getByText(/Ricontatto scaduto da/).first()).toBeVisible();await page.getByLabel("Attività operativa").selectOption("staleNews");await expect(page.getByText(/Non aggiornata da/).first()).toBeVisible()});
test("operational settings are reachable without changing the main navigation",async({page})=>{await page.goto("/censimento/contatti");await page.getByRole("link",{name:/Impostazioni operative/}).click();await expect(page.getByRole("heading",{name:"Impostazioni operative"})).toBeVisible();await expect(page.getByLabel("Giorni massimo senza aggiornamento di una Notizia")).toHaveValue("30")});
test("street view fixes geographic context", async ({ page }) => { await page.goto("/censimento/zone/zone-1/vie/st-1"); await expect(page.getByRole("heading",{name:"Civici, complessi e contatti"})).toBeVisible(); await expect(page.getByLabel("Cerca civico, contatto o complesso")).toBeVisible(); await expect(page.getByLabel("Zona")).toHaveCount(0) });
test("complex shows its primary address, interiors and doorbell workflow", async ({ page }) => { await page.goto("/censimento/complessi/cx-1"); await expect(page.getByRole("heading",{name:"Corte Mercanti"})).toBeVisible(); await expect(page.getByText("Indirizzo principale")).toBeVisible(); await expect(page.getByRole("heading",{name:"Campanelli e interni"})).toBeVisible(); await expect(page.getByRole("heading",{name:"Contatti associati al complesso"})).toBeVisible() });
test("new contact keeps manual fields and exposes civic location status", async ({ page }) => { await page.goto("/censimento/contatti/nuovo"); await page.getByRole("button",{name:"Non è presente? Crea nuova anagrafica"}).click();await page.getByLabel("Zona di censimento *").selectOption("zone-1");await page.getByLabel("Via *").selectOption("st-1");await page.getByLabel("Civico *").selectOption("cv-1");await page.getByLabel("Cognome *").fill("Test LAB"); await expect(page.getByText("Posizione geografica verificata")).toBeVisible();await expect(page.getByRole("heading",{name:"Dati catastali dell’unità"})).toBeVisible(); await expect(page.getByText("Prima intervista")).toHaveCount(0) });
test("engagement expiry calendar follows the selected assignment type",async({page})=>{await page.goto("/censimento/contatti/nuovo");const type=page.getByLabel("Tipo di incarico");const expiry=()=>page.getByRole("textbox",{name:"Scadenza incarico *",exact:true});await expect(expiry()).toHaveCount(0);await type.selectOption("In esclusiva");await expect(expiry()).toBeVisible();await expect(expiry()).toHaveAttribute("required","");await expiry().click();await expect(page.getByRole("dialog",{name:"Calendario Scadenza incarico *",exact:true})).toBeVisible();await type.selectOption("Verbale");await expect(expiry()).toHaveCount(0)});
test("new zone offers both save flows", async ({ page }) => { await page.goto("/censimento/zone/nuova"); await expect(page.getByText("Salva e torna all’elenco")).toBeVisible(); await expect(page.getByRole("button",{name:/Salva e gestisci le vie/})).toBeVisible() });
test("zone consultation keeps the address workflow simple",async({page})=>{await page.goto("/censimento/zone");const firstRow=page.locator("tbody tr").first();await expect(firstRow.getByRole("link",{name:"Apri"})).toBeVisible();await expect(page.getByRole("columnheader",{name:"Vie / indirizzi"})).toBeVisible();await page.goto("/censimento/zone/zone-1");await expect(page.getByRole("heading",{name:"Vie e indirizzi della zona"})).toBeVisible();await expect(page.getByText("Civici").first()).toBeVisible();await page.goto("/censimento/zone/zone-1/modifica");await expect(page.getByRole("heading",{name:"Modifica Centro Storico"})).toBeVisible();await expect(page.getByRole("heading",{name:"Vie e indirizzi della zona"})).toBeVisible();await expect(page.getByText("Cerca una via/indirizzo oppure scegli un’area/località per iniziare.")).toBeVisible();await page.getByText("Non trovi l’indirizzo?").click();await expect(page.getByText("Inserisci manualmente")).toBeVisible();await expect(page.getByText(/ANNCSU/)).toHaveCount(0)});
test("main navigation keeps the census contact workflow", async ({ page }) => { await page.goto("/"); const navigation=page.getByRole("navigation"); await expect(navigation.getByRole("link",{name:"Contatti"})).toBeVisible(); await expect(navigation.getByRole("link",{name:"Nuovo contatto"})).toBeVisible(); await expect(navigation.getByRole("link",{name:"Soggetti"})).toHaveCount(0); await expect(navigation.getByRole("link",{name:"Proprietà"})).toHaveCount(0) });
test("navigation never replaces the page with an empty loading card",async({page})=>{await page.goto("/");await page.evaluate(()=>{const state=window as Window&{__routeLoadingSeen?:boolean};state.__routeLoadingSeen=false;new MutationObserver(()=>{if(document.body.textContent?.includes("Caricamento dei dati in corso"))state.__routeLoadingSeen=true}).observe(document.body,{childList:true,subtree:true})});await page.getByRole("navigation").getByRole("link",{name:"Contatti",exact:true}).click();await expect(page.getByRole("heading",{name:"Contatti",exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as Window&{__routeLoadingSeen?:boolean}).__routeLoadingSeen)).toBe(false)});
test("contact profile keeps interviews scoped and exposes edit and delete actions", async ({ page }) => { await page.goto("/censimento/contatti/rec-1"); await expect(page.getByText("Scheda contatto")).toBeVisible(); await expect(page.getByRole("link",{name:"Modifica contatto"})).toBeVisible(); await expect(page.getByRole("button",{name:"Elimina contatto"})).toBeVisible(); await expect(page.getByRole("heading",{name:/immobile.*contesto collegato/i})).toBeVisible(); await expect(page.getByRole("heading",{name:"Interviste"})).toBeVisible();await expect(page.getByRole("heading",{name:"Non associati"})).toBeVisible();await expect(page.getByRole("button",{name:"Individua particella sulla mappa"})).toBeVisible();await expect(page.getByRole("textbox",{name:"Data intervista *"})).toBeVisible();await expect(page.getByLabel("Risposta")).toHaveValue("");await expect(page.getByLabel("Risposta").locator("option")).toHaveText(["Seleziona…","Risposto","Nessuna risposta"]) });
test("contact edit page preloads the contact and preserves geographic management",async({page})=>{await page.goto("/censimento/contatti/rec-1/modifica");await expect(page.getByRole("heading",{name:"Modifica contatto"})).toBeVisible();await expect(page.getByLabel("Cognome *")).toHaveValue("Ferri");await expect(page.getByLabel("Zona di censimento *")).toHaveValue("zone-1");await expect(page.getByText("Posizione geografica verificata")).toBeVisible();await expect(page.getByRole("button",{name:"Correggi sulla mappa"})).toBeVisible();await expect(page.getByRole("button",{name:"Salva modifiche"})).toBeVisible()});
test("GeoCensimento loads OpenLayers at full width below horizontal filters", async ({ page }) => { await isolateExternalMapServices(page); await page.goto("/geocensimento"); const filters=page.locator(".map-filters");const map=page.locator(".map-workspace");await expect(page.getByRole("heading",{name:"GeoCensimento"})).toBeVisible(); await expect(page.getByLabel("Mappa GeoCensimento")).toBeVisible(); await expect(page.getByText(/OpenStreetMap contributors/)).toBeVisible(); await expect(page.getByText(/da verificare.*non localizzati/)).toBeVisible(); await expect(page.locator(".service-state")).toContainText(/cartografia catastale|sovrapposizione catastale/i);const filterBox=await filters.boundingBox();const mapBox=await map.boundingBox();expect(filterBox).not.toBeNull();expect(mapBox).not.toBeNull();expect(mapBox!.y).toBeGreaterThan(filterBox!.y+filterBox!.height-2);expect(Math.abs(mapBox!.width-filterBox!.width)).toBeLessThan(3) });
test("cadastral click renders a structured territory-safe detail card",async({page})=>{await page.route("https://tile.openstreetmap.org/**",route=>route.abort());await page.route("**/api/map/cadastral**",route=>{const request=new URL(route.request().url()).searchParams.get("REQUEST")?.toLowerCase();if(request==="getfeatureinfo")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({feature:{municipalityCode:"A944",sheet:"12",parcel:"88",featureType:"PARTICELLA"}})});return route.abort()});await page.goto("/geocensimento");const map=page.getByLabel("Mappa GeoCensimento");await map.locator(".ol-viewport canvas").first().waitFor({state:"attached"});await map.click({position:{x:120,y:100}});const card=page.locator(".cadastral-detail-card");await expect(card).toBeVisible();await expect(card).toContainText("Catasto ufficiale");await expect(card).toContainText("Bologna");await expect(card).toContainText("A944");await expect(card).toContainText("PARTICELLA")});
test("street context opens GeoCensimento with stable URL filters", async ({ page }) => { await isolateExternalMapServices(page); await page.goto("/censimento/zone/zone-1/vie/st-1"); await page.getByRole("link",{name:"Apri in GeoCensimento"}).first().click(); await expect(page).toHaveURL(/geocensimento\?zone=zone-1&street=st-1/); await expect(page.getByLabel("Zona mappa")).toHaveValue("zone-1"); await expect(page.getByLabel("Via mappa")).toHaveValue("st-1") });
test("changing zone clears the dependent street filter", async ({ page }) => { await isolateExternalMapServices(page); await page.goto("/geocensimento?zone=zone-1&street=st-1"); await page.getByLabel("Zona mappa").selectOption("zone-2"); await expect(page.getByLabel("Via mappa")).toHaveValue(""); await expect(page).toHaveURL(/zone=zone-2/); await expect(page).not.toHaveURL(/street=/) });

test("Vista satellitare switches the background and keeps the cadastral lookup available in Piano di Mommio", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  await page.route("**/api/geocoding/search**", route => route.fulfill({
    json: { results: [{ longitude: 10.2729223, latitude: 43.9099429, label: "Piano di Mommio, Massarosa" }] },
  }));
  await page.route("**/api/map/cadastral**", route =>
    new URL(route.request().url()).searchParams.get("REQUEST") === "GetFeatureInfo"
      ? route.fulfill({ json: { feature: { municipalityCode: "F035", sheet: "1", parcel: "572" } } })
      : route.abort());
  const orthophotoRequests: URL[] = [];
  await page.route("https://www502.regione.toscana.it/ows_ofc/**", route => {
    orthophotoRequests.push(new URL(route.request().url()));
    return route.fulfill({
      contentType: "image/png",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=", "base64"),
    });
  });

  await page.goto("/geocensimento");
  await page.getByPlaceholder("es. Via Rizzoli 8, Bologna").fill("Piano di Mommio");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByText("Piano di Mommio, Massarosa")).toBeVisible();
  const toggle = page.getByRole("button", { name: "Vista satellitare", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(orthophotoRequests).toHaveLength(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => orthophotoRequests.some(url =>
    url.searchParams.get("LAYERS") === "rt_ofc.5k23.32bit" && url.searchParams.get("CRS") === "EPSG:3857",
  )).toBe(true);
  const opacity = page.getByRole("slider", { name: "Opacità catasto" });
  await expect(opacity).toHaveValue("55");
  await opacity.press("ArrowRight");
  await expect(opacity).toHaveValue("60");
  const cadastralToggle = page.getByRole("checkbox", { name: "Cartografia catastale" });
  await expect(cadastralToggle).toBeChecked();
  await cadastralToggle.uncheck();
  await expect(opacity).toHaveCount(0);
  await cadastralToggle.check();
  await expect(opacity).toHaveValue("60");

  await page.getByLabel("Mappa GeoCensimento").click({ position: { x: 260, y: 170 } });
  await expect(page.locator(".cadastral-detail-card").getByText("572", { exact: true })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(opacity).toHaveCount(0);
});
