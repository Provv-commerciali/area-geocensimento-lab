import nextEnv from "@next/env";
import { expect, test } from "@playwright/test";
import { forwardLabAuth } from "./lab-auth-proxy";

nextEnv.loadEnvConfig(process.cwd());

test("authenticated LAB restores the cadastral map over ANNCSU territory", async ({ page }) => {
  test.setTimeout(90000);
  const email = process.env.ANNCSU_TEST_EMAIL;
  const password = process.env.ANNCSU_TEST_PASSWORD;
  expect(email, "ANNCSU_TEST_EMAIL required").toBeTruthy();
  expect(password, "ANNCSU_TEST_PASSWORD required").toBeTruthy();
  await forwardLabAuth(page);
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  const mapRequests: URL[] = [];
  await page.route("**/api/map/cadastral**", async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("REQUEST") === "GetFeatureInfo") {
      await route.fulfill({ json: { feature: { municipalityCode: "A944", sheet: "12", parcel: "88" } } });
      return;
    }
    mapRequests.push(url);
    await route.fulfill({
      contentType: "image/png",
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=", "base64"),
    });
  });

  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Accedi" }).click();
  await expect(page.getByRole("heading", { name: "Performance e attività", exact: true })).toBeVisible({ timeout: 30000 });
  await page.goto("/geocensimento");

  const map = page.getByLabel("Mappa GeoCensimento", { exact: true });
  await expect(map).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/[1-9]\d* civici con posizione ANNCSU/)).toBeVisible();
  await expect.poll(() => mapRequests.length).toBeGreaterThan(0);
  expect(mapRequests.every(url => url.searchParams.get("CRS") === "EPSG:4258")).toBe(true);

  const featureInfo = page.waitForRequest(request => new URL(request.url()).searchParams.get("REQUEST") === "GetFeatureInfo");
  await map.click({ position: { x: 120, y: 100 } });
  await featureInfo;
  const card = page.locator(".cadastral-detail-card");
  await expect(card).toBeVisible();
  await expect(card.getByText("88", { exact: true })).toBeVisible();
});
