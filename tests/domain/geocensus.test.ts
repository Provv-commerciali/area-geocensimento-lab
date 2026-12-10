import { describe, expect, it } from "vitest";
import { civics, complexes, operators, records, streets, zones } from "@/lib/demo-data";
import { dominantOperationalStatus, geoCensusHref, parseGeoCensusFilters, projectGeoCensus } from "@/domain/geocensus";

const settings = { staleNewsDays: 30 }; const today = "2026-09-11";

describe("GeoCensimento domain projection", () => {
  it("aggregates all contacts at one civic into one feature", () => {
    const result = projectGeoCensus({ records, civics, streets, complexes, filters: {}, settings, today });
    expect(result.features.length).toBeLessThan(result.visibleRecordCount);
    expect(result.features.find((feature) => feature.civicId === "cv-1")?.records.length).toBeGreaterThan(1);
  });

  it("reuses operational precedence for mixed civic states", () => {
    expect(dominantOperationalStatus([records[0], records[7]], settings, today)).toBe("RICONTATTO_SCADUTO");
  });

  it("filters real records by zone and operational activity", () => {
    const result = projectGeoCensus({ records, civics, streets, complexes, filters: { zoneId: "zone-1", operationalStatus: "never" }, settings, today });
    expect(result.features.every((feature) => feature.zoneId === "zone-1")).toBe(true);
    expect(result.features.flatMap((feature) => feature.records).every((record) => record.interviews.length === 0)).toBe(true);
  });

  it("counts records and civics that cannot be represented", () => {
    const result = projectGeoCensus({ records, civics, streets, complexes, filters: {}, settings, today });
    expect(result.notGeolocatedCivicCount).toBe(1);
    expect(result.notGeolocatedRecordCount).toBeGreaterThan(0);
    expect(result.firstMissingAddress).toMatch(/Via /);
  });

  it("distinguishes verified, automatic and missing civic locations",()=>{
    const result=projectGeoCensus({records,civics,streets,complexes,filters:{},settings,today});
    expect(result.verifiedCivicCount).toBeGreaterThan(0);expect(result.autoGeolocatedCivicCount).toBe(1);expect(result.notGeolocatedCivicCount).toBe(1);
    expect(result.features.find(feature=>feature.locationStatus==="AUTO_GEOLOCATED")).toBeDefined();
  });

  it("round-trips stable URL filters", () => {
    const href = geoCensusHref({ zoneId: zones[0].id, streetId: streets[0].id, operatorId: operators[0].id, operationalStatus: "actionRequired", onlyComplexes: true });
    const query = Object.fromEntries(new URL(`https://lab.test${href}`).searchParams);
    expect(parseGeoCensusFilters(query)).toMatchObject({ zoneId: zones[0].id, streetId: streets[0].id, operatorId: operators[0].id, operationalStatus: "actionRequired", onlyComplexes: true });
  });

  it("keeps all assigned ANNCSU accesses in the territory when contact filters exclude their overlays", () => {
    const zone = zones.find(item => item.id === records[0].zoneId)!;
    const base = { streetId: records[0].streetId, streetName: records[0].streetName, sourceKind: "OFFICIAL_ANNCSU" as const };
    const result = projectGeoCensus({
      records: [records[0]], civics, streets, complexes, zones, settings, today,
      filters: { zoneId: zone.id, operatorId: "no-matching-operator" },
      accesses: [
        { ...base, id: records[0].civicId, civic: "8", longitude: 10.321, latitude: 43.997, locationCrs: "EPSG:6706", locationSource: "ANNCSU" },
        { ...base, id: "without-contact", progressivoSnc: "12", longitude: 10.322, latitude: 43.998, locationCrs: "EPSG:4326", locationSource: "OPERATOR" },
        { ...base, id: "missing-position" },
        { ...base, id: "other-street", streetId: "not-in-zone", longitude: 10.323, latitude: 43.999, locationCrs: "EPSG:6706" },
      ],
    });
    expect(result).toMatchObject({ visibleRecordCount: 0, anncsuCivicCount: 1, verifiedCivicCount: 1, notGeolocatedCivicCount: 1 });
    expect(result.features).toMatchObject([
      { civicId: records[0].civicId, coordinateCrs: "EPSG:6706", locationStatus: "ANNCSU", records: [] },
      { civicId: "without-contact", address: `${base.streetName}, SNC 12`, coordinateCrs: "EPSG:4326", locationStatus: "VERIFIED", records: [] },
    ]);
  });
});
