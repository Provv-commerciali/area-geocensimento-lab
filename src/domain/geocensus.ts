import type { CensusRecord, CensusZone, Civic, Complex, Operator, Street } from "@/domain/census";
import { CENSUS_OPERATIONAL_STATUS_VISUALS, deriveCensusOperationalStatus, type CensusOperationalSettings, type CensusOperationalStatus } from "@/domain/census-operational-status";
import { filterCensusRecords, type CensusFilters } from "@/features/census/filters";
import { accessLabel, type AddressAccess } from "@/domain/territory";

export const MAP_STATUS_PRECEDENCE: CensusOperationalStatus[] = ["RICONTATTO_SCADUTO", "NOTIZIA_NON_AGGIORNATA", "MAI_CONTATTATO", "ORDINARIO"];

export interface GeoCensusFilters extends CensusFilters { onlyComplexes?: boolean }
export interface CivicMapFeature {
  civicId: string; longitude: number; latitude: number; address: string; zoneId: string; streetId: string;
  records: CensusRecord[]; status: CensusOperationalStatus; locationStatus: "ANNCSU" | "AUTO_GEOLOCATED" | "VERIFIED"; complexNames: string[];
  coordinateCrs?: "EPSG:6706" | "EPSG:4326";
}
export interface GeoCensusProjection { features: CivicMapFeature[]; visibleRecordCount: number; verifiedCivicCount: number; anncsuCivicCount: number; autoGeolocatedCivicCount: number; notGeolocatedCivicCount: number; notGeolocatedRecordCount: number; firstMissingAddress?: string }

export function dominantOperationalStatus(records: CensusRecord[], settings: CensusOperationalSettings, today: string): CensusOperationalStatus {
  const present = new Set(records.map((record) => deriveCensusOperationalStatus({ contactType: record.contactType, interviews: record.interviews, staleNewsDays: settings.staleNewsDays, today }).status));
  return MAP_STATUS_PRECEDENCE.find((status) => present.has(status)) ?? "ORDINARIO";
}

export function projectGeoCensus(input: {
  records: CensusRecord[]; civics: Civic[]; streets: Street[]; complexes: Complex[]; filters: GeoCensusFilters;
  accesses?: AddressAccess[]; zones?: CensusZone[];
  settings: CensusOperationalSettings; today: string;
}): GeoCensusProjection {
  const filtered = filterCensusRecords(input.records, input.filters, { ...input.settings, today: input.today })
    .filter((record) => !input.filters.onlyComplexes || Boolean(record.complexId));
  const byCivic = new Map<string, CensusRecord[]>();
  for (const record of filtered) {
    const records = byCivic.get(record.civicId);
    if (records) records.push(record);
    else byCivic.set(record.civicId, [record]);
  }

  if (input.accesses) return projectTerritory(input.accesses, input.zones ?? [], input.complexes, input.filters, byCivic, filtered.length, input.settings, input.today);
  let verifiedCivicCount = 0; let autoGeolocatedCivicCount = 0; let notGeolocatedCivicCount = 0; let notGeolocatedRecordCount = 0; let firstMissingAddress: string | undefined;
  const features: CivicMapFeature[] = [];
  byCivic.forEach((records, civicId) => {
    const civic = input.civics.find((item) => item.id === civicId);
    const street = input.streets.find((item) => item.id === (civic?.streetId ?? records[0].streetId));
    if (!civic?.location || civic.geocodingStatus === "NOT_GEOLOCATED" || !civic.geocodingStatus) { notGeolocatedCivicCount += 1; notGeolocatedRecordCount += records.length; firstMissingAddress ??= `${street?.name ?? records[0].streetName}, ${civic?.number ?? records[0].civicNumber}${civic?.extension ? `/${civic.extension}` : ""}`; return; }
    if (civic.geocodingStatus === "VERIFIED") verifiedCivicCount += 1; else autoGeolocatedCivicCount += 1;
    const complexNames = [...new Set(records.map((record) => record.complexName).filter((value): value is string => Boolean(value)))];
    features.push({ civicId, longitude: civic.location.longitude, latitude: civic.location.latitude, address: `${street?.name ?? "Via"}, ${civic.number}${civic.extension ? `/${civic.extension}` : ""}`, zoneId: records[0].zoneId, streetId: civic.streetId, records, status: dominantOperationalStatus(records, input.settings, input.today), locationStatus: civic.geocodingStatus, complexNames });
  });
  return { features, visibleRecordCount: filtered.length, verifiedCivicCount, anncsuCivicCount: 0, autoGeolocatedCivicCount, notGeolocatedCivicCount, notGeolocatedRecordCount, firstMissingAddress };
}

function projectTerritory(
  accesses: AddressAccess[], zones: CensusZone[], complexes: Complex[], filters: GeoCensusFilters,
  recordsByAccess: Map<string, CensusRecord[]>, visibleRecordCount: number, settings: CensusOperationalSettings, today: string,
): GeoCensusProjection {
  const projection: GeoCensusProjection = {
    features: [], visibleRecordCount, verifiedCivicCount: 0, anncsuCivicCount: 0,
    autoGeolocatedCivicCount: 0, notGeolocatedCivicCount: 0, notGeolocatedRecordCount: visibleRecordCount,
  };
  const zonesByStreet = new Map<string, string>();
  for (const zone of zones) {
    if (filters.zoneId && zone.id !== filters.zoneId) continue;
    for (const streetId of zone.streetIds) zonesByStreet.set(streetId, zone.id);
  }
  const complexNamesByAccess = new Map<string, Set<string>>();
  for (const complex of complexes) {
    if (filters.zoneId && complex.zoneId !== filters.zoneId) continue;
    for (const id of complex.civicIds) {
      const names = complexNamesByAccess.get(id) ?? new Set<string>();
      names.add(complex.name);
      complexNamesByAccess.set(id, names);
    }
  }
  for (const access of accesses) {
    const zoneId = zonesByStreet.get(access.streetId);
    if (!zoneId || (filters.streetId && access.streetId !== filters.streetId)) continue;
    const records = recordsByAccess.get(access.id) ?? [];
    const address = `${access.streetName}, ${accessLabel(access)}`;
    const { longitude, latitude, locationCrs, locationSource } = access;
    if (longitude === undefined || latitude === undefined || !Number.isFinite(longitude) || !Number.isFinite(latitude) ||
      (locationCrs !== "EPSG:6706" && locationCrs !== "EPSG:4326")) {
      projection.notGeolocatedCivicCount += 1;
      if (records.length) projection.firstMissingAddress ??= address;
      continue;
    }
    projection.notGeolocatedRecordCount -= records.length;
    const locationStatus = locationSource === "OPERATOR" ? "VERIFIED" : locationSource === "ANNCSU" ? "ANNCSU" : "AUTO_GEOLOCATED";
    if (locationStatus === "VERIFIED") projection.verifiedCivicCount += 1;
    if (locationStatus === "ANNCSU") projection.anncsuCivicCount += 1;
    if (locationStatus === "AUTO_GEOLOCATED") projection.autoGeolocatedCivicCount += 1;
    projection.features.push({
      civicId: access.id, longitude, latitude, coordinateCrs: locationCrs, address, zoneId, streetId: access.streetId,
      records, status: dominantOperationalStatus(records, settings, today), locationStatus,
      complexNames: [...(complexNamesByAccess.get(access.id) ?? [])],
    });
  }
  return projection;
}

export function markerColor(status: CensusOperationalStatus): string { return CENSUS_OPERATIONAL_STATUS_VISUALS[status].markerColor }

const allowedOperational = new Set(["never", "recallOverdue", "staleNews", "actionRequired"]);
export function parseGeoCensusFilters(params: Record<string, string | string[] | undefined>): GeoCensusFilters {
  const one = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  const operational = one("activity");
  return { zoneId: one("zone"), streetId: one("street"), contactType: one("type"), operatorId: one("operator"), appraised: one("appraised"), operationalStatus: operational && allowedOperational.has(operational) ? operational as GeoCensusFilters["operationalStatus"] : undefined, onlyComplexes: one("complex") === "true", query: one("q") };
}

export function geoCensusHref(filters: GeoCensusFilters): string {
  const params = new URLSearchParams();
  if (filters.zoneId) params.set("zone", filters.zoneId); if (filters.streetId) params.set("street", filters.streetId);
  if (filters.contactType) params.set("type", filters.contactType); if (filters.operatorId) params.set("operator", filters.operatorId);
  if (filters.appraised) params.set("appraised", filters.appraised); if (filters.operationalStatus) params.set("activity", filters.operationalStatus);
  if (filters.onlyComplexes) params.set("complex", "true"); if (filters.query) params.set("q", filters.query);
  const query = params.toString(); return `/geocensimento${query ? `?${query}` : ""}`;
}

export interface GeoCensusOptions { zones: CensusZone[]; streets: Street[]; operators: Operator[] }
