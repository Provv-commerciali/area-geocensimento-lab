import { expect, test } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

test("the 3D pilot loads on demand and queries the same cadastral point", async ({ page }) => {
  const parcelQueries: URL[] = [];
  const satelliteSpans: number[] = [];
  const cadastralSpans: number[] = [];
  let latestMapCenter: number[] = [];
  let vectorRequests = 0;
  const centerFromBbox = (url: URL) => {
    const [south, west, north, east] = url.searchParams.get("BBOX")!.split(",").map(Number);
    return [(west + east) / 2, (south + north) / 2];
  };
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=", "base64");
  await page.route("https://www502.regione.toscana.it/ows_ofc/**", route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("WIDTH") === "512" && url.searchParams.get("CRS") === "EPSG:3857") {
      const [west, , east] = url.searchParams.get("BBOX")!.split(",").map(Number);
      satelliteSpans.push(east - west);
    }
    return route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: image });
  });
  await page.route("**/api/geocoding/search**", route => route.fulfill({
    json: { results: [{ longitude: 10.2729223, latitude: 43.9099429, label: "Piano di Mommio, Massarosa" }] },
  }));
  await page.route("https://tiles.openfreemap.org/**", route => {
    vectorRequests += 1;
    const url = new URL(route.request().url());
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (url.pathname === "/planet") {
      return route.fulfill({ headers, json: {
        tilejson: "2.2.0", minzoom: 0, maxzoom: 14,
        tiles: ["https://tiles.openfreemap.org/lab-fixture/{z}/{x}/{y}.pbf"],
        vector_layers: [{ id: "building", fields: {} }],
      } });
    }
    return route.fulfill({ headers, contentType: "application/vnd.mapbox-vector-tile", body: Buffer.alloc(0) });
  });
  await page.route("**/api/map/cadastral**", route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("REQUEST") === "GetFeatureInfo") {
      parcelQueries.push(url);
      return route.fulfill({ json: { feature: { municipalityCode: "F035", sheet: "1", parcel: "786" } } });
    }
    latestMapCenter = centerFromBbox(url);
    if (url.searchParams.get("WIDTH") === "1800") {
      const [, west, , east] = url.searchParams.get("BBOX")!.split(",").map(Number);
      cadastralSpans.push(east - west);
    }
    return route.fulfill({
      contentType: "image/png",
      body: image,
    });
  });

  await page.goto("/geocensimento");
  const map2D = page.getByLabel("Mappa GeoCensimento", { exact: true });
  const toggle = page.getByRole("button", { name: "Vista 3D", exact: true });
  const map3D = page.getByRole("region", { name: "Mappa 3D di Piano di Mommio" });
  await expect(map2D).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(vectorRequests).toBe(0);

  await page.getByPlaceholder("es. Via Rizzoli 8, Bologna").fill("Piano di Mommio");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByText("Piano di Mommio, Massarosa")).toBeVisible();
  await expect.poll(() => latestMapCenter[0]).toBeCloseTo(10.2729223, 5);
  await expect.poll(() => latestMapCenter[1]).toBeCloseTo(43.9099429, 5);
  await expect(page.getByText("Cartografia catastale disponibile")).toBeVisible();
  await map2D.click();
  await expect(page.locator(".cadastral-detail-card").getByText("786", { exact: true })).toBeVisible();

  await toggle.click();
  await expect(map3D).toBeVisible({ timeout: 15000 });
  await expect(map2D).toBeHidden();
  expect(vectorRequests).toBeGreaterThan(0);
  await map3D.click();
  await expect.poll(() => parcelQueries.length).toBe(2);
  await expect(page.locator(".cadastral-detail-card").getByText("786", { exact: true })).toBeVisible();

  const centers = parcelQueries.map(centerFromBbox);
  expect(centers[0][0]).toBeCloseTo(10.2729223, 4);
  expect(centers[0][1]).toBeCloseTo(43.9099429, 4);
  expect(centers[1][0]).toBeCloseTo(centers[0][0], 4);
  expect(centers[1][1]).toBeCloseTo(centers[0][1], 4);

  await page.getByRole("button", { name: "Vista satellitare", exact: true }).click();
  const volumes = page.getByRole("button", { name: "Volumi edifici", exact: true });
  await expect(volumes).toHaveAttribute("aria-pressed", "false");
  await volumes.click();
  await expect(volumes).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => satelliteSpans.length).toBeGreaterThan(0);
  await expect.poll(() => cadastralSpans.length).toBeGreaterThan(0);
  const initialSatelliteSpan = Math.min(...satelliteSpans);
  const initialCadastralSpan = Math.min(...cadastralSpans);
  const zoomIn = map3D.locator(".maplibregl-ctrl-zoom-in");
  await zoomIn.click();
  await expect.poll(() => Math.min(...satelliteSpans)).toBeLessThan(initialSatelliteSpan * 0.6);
  await expect.poll(() => Math.min(...cadastralSpans)).toBeLessThan(initialCadastralSpan * 0.75);

  await toggle.click();
  await expect(map3D).toHaveCount(0);
  await expect(map2D).toBeVisible();
});
