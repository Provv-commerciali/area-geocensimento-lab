import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import GeoCensimentoPage from "@/app/(lab)/geocensimento/page";
import { zones } from "@/lib/demo-data";
import { listMapAddressAccesses } from "@/repositories/territory-repository";
import { loadCensusData } from "@/services/census-data";

vi.mock("@/lib/supabase/server", () => ({ hasSupabaseEnvironment: () => true }));
vi.mock("@/services/census-data", async () => {
  const { zones } = await import("@/lib/demo-data");
  return { loadCensusData: vi.fn().mockResolvedValue({ records: [], zones }) };
});
vi.mock("@/services/cadastral-data-service", () => ({ getCadastralAccess: async () => false }));
vi.mock("@/services/contact-photo-data", () => ({ loadPrimaryContactPhotoUrls: async () => ({}) }));
vi.mock("@/repositories/territory-repository", () => ({
  listMapAddressAccesses: vi.fn().mockResolvedValue([{ id: "anncsu-access" }]),
}));
vi.mock("@/features/geocensus/geocensus-map", () => ({
  GeoCensusMap: ({ accesses, initialFilters }: { accesses: { id: string }[]; initialFilters: { zoneId?: string } }) =>
    <div aria-label="Mappa GeoCensimento">{accesses[0].id} · {initialFilters.zoneId}</div>,
}));

it("mounts the map with assigned ANNCSU accesses in database mode even without contacts", async () => {
  const zone = zones[0].id;
  render(await GeoCensimentoPage({ searchParams: Promise.resolve({ zone }) }));
  expect(screen.getByLabelText("Mappa GeoCensimento")).toHaveTextContent(`anncsu-access · ${zone}`);
  expect(listMapAddressAccesses).toHaveBeenCalledWith(zones.map(item => item.id));
  expect(loadCensusData).toHaveBeenCalledTimes(1);
});
