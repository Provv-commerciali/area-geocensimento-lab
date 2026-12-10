import { PageHeader } from "@/components/ui";
import { parseGeoCensusFilters } from "@/domain/geocensus";
import { GeoCensusMap } from "@/features/geocensus/geocensus-map";
import { hasSupabaseEnvironment } from "@/lib/supabase/server";
import { listMapAddressAccesses } from "@/repositories/territory-repository";
import { getCadastralAccess } from "@/services/cadastral-data-service";
import { loadCensusData } from "@/services/census-data";
import { loadPrimaryContactPhotoUrls } from "@/services/contact-photo-data";

export default async function GeoCensimentoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const databaseMode = hasSupabaseEnvironment();
  const [params, data, paidAuthorized] = await Promise.all([
    searchParams,
    loadCensusData(["records", "zones", "streets", "complexes", "operators", "operationalSettings"]),
    getCadastralAccess(),
  ]);
  const [accesses, demo, photoUrls] = await Promise.all([
    databaseMode ? listMapAddressAccesses(data.zones.map(zone => zone.id)) : undefined,
    databaseMode ? undefined : loadCensusData(["civics"]),
    loadPrimaryContactPhotoUrls(data.records.map(record => record.id)),
  ]);

  return <>
    <PageHeader eyebrow="Censimento / Territorio" title="GeoCensimento" description="Civici delle Zone, contatti e complessi sulla cartografia catastale."/>
    <GeoCensusMap
      records={data.records.map(record => ({ ...record, photoUrl: photoUrls[record.id] }))}
      civics={demo?.civics ?? []}
      accesses={accesses}
      zones={data.zones}
      streets={data.streets}
      complexes={data.complexes}
      operators={data.operators}
      settings={data.operationalSettings}
      today={data.operationalToday}
      initialFilters={parseGeoCensusFilters(params)}
      paidAuthorized={paidAuthorized}
    />
  </>;
}
