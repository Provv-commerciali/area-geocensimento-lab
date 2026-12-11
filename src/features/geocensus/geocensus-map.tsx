/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Satellite } from "lucide-react";
import Map from "ol/Map.js";
import View from "ol/View.js";
import Feature from "ol/Feature.js";
import Point from "ol/geom/Point.js";
import ImageLayer from "ol/layer/Image.js";
import TileLayer from "ol/layer/Tile.js";
import VectorLayer from "ol/layer/Vector.js";
import ImageWMS from "ol/source/ImageWMS.js";
import { createCadastralImageSource } from "@/services/cadastral-image-source";
import OSM from "ol/source/OSM.js";
import VectorSource from "ol/source/Vector.js";
import Cluster from "ol/source/Cluster.js";
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from "ol/style.js";
import { fromLonLat, toLonLat } from "ol/proj.js";
import { boundingExtent } from "ol/extent.js";
import type { CensusRecord, CensusZone, Civic, Complex, Operator, Street } from "@/domain/census";
import type { AddressAccess } from "@/domain/territory";
import { CENSUS_OPERATIONAL_STATUS_VISUALS, deriveCensusOperationalStatus, operationalStatusLabel, type CensusOperationalSettings } from "@/domain/census-operational-status";
import { geoCensusHref, MAP_STATUS_PRECEDENCE, markerColor, projectGeoCensus, type CivicMapFeature, type GeoCensusFilters } from "@/domain/geocensus";
import { italianRevenueCadastralProvider, osmBasemapProvider, pianoDiMommioScene, tuscanyOrthophotoProvider } from "@/services/map-providers";
import { ensureEtrs89Projection, ETRS89_CODE } from "@/services/map-projections";
import { anncsuToWebMercator } from "@/services/anncsu-projection";
import { resolveCadastralTerritory, type CadastralFeatureInfo } from "@/services/cadastral-feature";
import { CadastralServicesPanel } from "@/features/cadastral/cadastral-services-panel";
import type { SceneCamera, SceneMarker } from "./geocensus-scene";

type Props = { records: CensusRecord[]; civics: Civic[]; accesses?: AddressAccess[]; zones: CensusZone[]; streets: Street[]; complexes: Complex[]; operators: Operator[]; settings: CensusOperationalSettings; today: string; initialFilters: GeoCensusFilters; paidAuthorized:boolean };
function mapCoordinate({ longitude, latitude, coordinateCrs }: CivicMapFeature) {
  return coordinateCrs === "EPSG:6706" ? anncsuToWebMercator(longitude, latitude) : fromLonLat([longitude, latitude]);
}

type GeocodingResponse = { results?: Array<{ label: string; longitude: number; latitude: number }>; error?: string };

export function GeoCensusMap({ records, civics, accesses, zones, streets, complexes, operators, settings, today, initialFilters, paidAuthorized }: Props) {
  const targetRef = useRef<HTMLDivElement>(null); const mapRef = useRef<Map | null>(null); const sourceRef = useRef(new VectorSource()); const cadastralSourceRef=useRef<ImageWMS|null>(null);
  const imageLayersRef = useRef<{ orthophoto: ImageLayer<ImageWMS>; cadastral: ImageLayer<ImageWMS> } | null>(null);
  const parcelSourceRef = useRef<ImageWMS | null>(null);
  const parcelRequestRef = useRef<AbortController | null>(null);
  const latestSceneCamera = useRef<SceneCamera | null>(null);
  const [Scene, setScene] = useState<typeof import("./geocensus-scene").default>();
  const [sceneCamera, setSceneCamera] = useState<SceneCamera | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState(false);
  const [satelliteVolumes, setSatelliteVolumes] = useState(false);
  const [filters, setFilters] = useState(initialFilters); const [filtersOpen, setFiltersOpen] = useState(true); const [cadastralVisible, setCadastralVisible] = useState(true);
  const [orthophotoVisible, setOrthophotoVisible] = useState(false);
  const [orthophotoAtScale, setOrthophotoAtScale] = useState(false);
  const [orthophotoState, setOrthophotoState] = useState<"loading" | "ready" | "error">("loading");
  const [cadastralOpacity, setCadastralOpacity] = useState(55);
  const [selected, setSelected] = useState<CivicMapFeature[]>([]); const [cadastralInfo, setCadastralInfo] = useState<CadastralFeatureInfo | "loading" | "empty" | "error" | null>(null); const [cadastralState, setCadastralState] = useState<"loading" | "ready" | "error">("loading");
  const [search, setSearch] = useState(initialFilters.query ?? ""); const [searchMessage, setSearchMessage] = useState("");
  const [contextState, setContextState] = useState<"idle" | "locating" | "centered" | "error">("idle");
  const projection = useMemo(() => projectGeoCensus({ records, civics, accesses, zones, streets, complexes, filters, settings, today }), [records, civics, accesses, zones, streets, complexes, filters, settings, today]);
  const sceneMarkers = useMemo<SceneMarker[]>(() => sceneCamera ? projection.features.map(feature => {
    const [lon, lat] = toLonLat(mapCoordinate(feature));
    return {
      id: feature.civicId, coordinates: [lon, lat], count: feature.records.length,
      color: feature.records.length ? markerColor(feature.status) : "#64748b",
      stroke: feature.complexNames.length ? "#6f46a5" : feature.locationStatus === "AUTO_GEOLOCATED" ? "#f2a93b" : "#ffffff",
    };
  }) : [], [sceneCamera, projection.features]);

  const loadParcel = useCallback(async (coordinate: number[], resolution: number) => {
    const url = parcelSourceRef.current?.getFeatureInfoUrl(coordinate, resolution, "EPSG:3857", { INFO_FORMAT: "text/html" });
    if (!url) return;
    parcelRequestRef.current?.abort();
    const controller = new AbortController();
    parcelRequestRef.current = controller;
    setCadastralInfo("loading");
    try {
      const response = await fetch(url, { signal: controller.signal });
      const body = await response.json() as { feature: CadastralFeatureInfo | null };
      if (!controller.signal.aborted) setCadastralInfo(response.ok ? body.feature ?? "empty" : "error");
    } catch {
      if (!controller.signal.aborted) setCadastralInfo("error");
    }
  }, []);

  useEffect(() => {
    if (!targetRef.current || mapRef.current) return;
    ensureEtrs89Projection();
    const cadastral = createCadastralImageSource();
    parcelSourceRef.current = new ImageWMS({ url: italianRevenueCadastralProvider.proxyUrl, projection: ETRS89_CODE, params: { LAYERS: italianRevenueCadastralProvider.queryLayer }, hidpi:false, ratio: 1 });
    cadastralSourceRef.current = cadastral;
    cadastral.on("imageloadstart", () => setCadastralState("loading")); cadastral.on("imageloadend", () => setCadastralState("ready")); cadastral.on("imageloaderror", () => setCadastralState("error"));
    const cluster = new Cluster({ distance: 48, minDistance: 18, source: sourceRef.current });
    const vector = new VectorLayer({ source: cluster, style: (feature) => {
      const children = feature.get("features") as Feature<Point>[]; const count = children.reduce((total, child) => total + (child.get("payload") as CivicMapFeature).records.length, 0);
      const payloads = children.map((child) => child.get("payload") as CivicMapFeature);
      const status = MAP_STATUS_PRECEDENCE.find(value => payloads.some(payload => payload.records.length && payload.status === value));
      const hasComplex = payloads.some((payload) => payload.complexNames.length > 0);const onlyAutomatic=payloads.every(payload=>payload.locationStatus==="AUTO_GEOLOCATED");
      return new Style({ image: new CircleStyle({ radius: Math.min(24, 10 + Math.sqrt(count) * 3), fill: new Fill({ color: status ? markerColor(status) : "#64748b" }), stroke: new Stroke({ color: hasComplex ? "#6f46a5" : onlyAutomatic ? "#f2a93b" : "white", width: hasComplex ? 4 : onlyAutomatic ? 3 : 2, lineDash: onlyAutomatic&&!hasComplex?[4,3]:undefined }) }), text: new Text({ text: count ? String(count) : "", fill: new Fill({ color: "white" }), font: "700 12px sans-serif" }) });
    } });
    const orthophotoSource = new ImageWMS({
      url: tuscanyOrthophotoProvider.url, projection: "EPSG:3857",
      params: { LAYERS: tuscanyOrthophotoProvider.layer, FORMAT: "image/png", TRANSPARENT: true },
      attributions: tuscanyOrthophotoProvider.attribution, crossOrigin: "anonymous", ratio: 1, hidpi: false,
    });
    orthophotoSource.on("imageloadstart", () => setOrthophotoState("loading"));
    orthophotoSource.on("imageloadend", () => setOrthophotoState("ready"));
    orthophotoSource.on("imageloaderror", () => setOrthophotoState("error"));
    const orthophoto = new ImageLayer({ source: orthophotoSource, visible: false, maxResolution: tuscanyOrthophotoProvider.maxResolution });
    const cadastralLayer = new ImageLayer({ source: cadastral, opacity: 0.92 });
    imageLayersRef.current = { orthophoto, cadastral: cadastralLayer };
    const view = new View({ center: fromLonLat([12.5, 42]), zoom: 6, minZoom: 5, maxZoom: 20 });
    view.on("change:resolution", () => setOrthophotoAtScale(view.getResolution()! < tuscanyOrthophotoProvider.maxResolution));
    const map = new Map({
      target: targetRef.current, view,
      layers: [new TileLayer({ source: new OSM({ url: osmBasemapProvider.tileUrl, attributions: osmBasemapProvider.attribution }) }), orthophoto, cadastralLayer, vector],
    });
    map.on("singleclick", (event) => {
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature);
      if (hit) {
        const children = hit.get("features") as Feature<Point>[]; const payloads = children.map((child) => child.get("payload") as CivicMapFeature);
        if (children.length > 1 && (map.getView().getZoom() ?? 0) < 17) { map.getView().fit(boundingExtent(children.map((child) => (child.getGeometry() as Point).getCoordinates())), { padding: [80, 80, 80, 80], maxZoom: 17, duration: 250 }); }
        setSelected(payloads); setCadastralInfo(null);
      } else setSelected([]);
      void loadParcel(event.coordinate, view.getResolution()!);
    });
    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
      cadastralSourceRef.current = null;
      imageLayersRef.current = null;
      parcelSourceRef.current = null;
      parcelRequestRef.current?.abort();
    };
  }, [loadParcel]);

  useEffect(() => {
    const features = projection.features.map((payload) => {
      return new Feature({ geometry: new Point(mapCoordinate(payload)), payload });
    });
    sourceRef.current.clear(); sourceRef.current.addFeatures(features);
    if (features.length && mapRef.current) mapRef.current.getView().fit(boundingExtent(features.map((feature) => (feature.getGeometry() as Point).getCoordinates())), { padding: [80, 80, 80, 80], maxZoom: 16, duration: 200 });
  }, [projection]);

  useEffect(() => {
    const layers = imageLayersRef.current;
    if (!layers || sceneReady) return;
    layers.orthophoto.setVisible(orthophotoVisible);
    layers.cadastral.setVisible(cadastralVisible);
    layers.cadastral.setOpacity(orthophotoVisible && orthophotoAtScale && orthophotoState === "ready" ? cadastralOpacity / 100 : 0.92);
  }, [cadastralVisible, orthophotoVisible, orthophotoAtScale, orthophotoState, cadastralOpacity, sceneReady]);
  useEffect(() => { window.history.replaceState(null, "", geoCensusHref(filters)); }, [filters]);

  useEffect(() => {
    if (projection.features.length > 0 || (accesses && !filters.zoneId && !filters.streetId && !projection.firstMissingAddress)) return;
    const zone = zones.find((item) => item.id === filters.zoneId) ?? zones.find((item) => item.id === records[0]?.zoneId) ?? zones[0]; if (!zone) return;
    const street = streets.find((item) => item.id === filters.streetId);
    const query = `${projection.firstMissingAddress ?? street?.name ?? zone.name}, ${zone.municipality}, Italia`;
    const controller = new AbortController();
    void (async () => {
      setContextState("locating");
      try {
        const response = await fetch(`/api/geocoding/search?q=${encodeURIComponent(query)}`, { signal: controller.signal }); const body = await response.json() as GeocodingResponse; const first = body.results?.[0];
        if (!response.ok || !first) throw new Error();
        mapRef.current?.getView().animate({ center: fromLonLat([first.longitude, first.latitude]), zoom: projection.firstMissingAddress ? 18 : 16, duration: 350 }); setContextState("centered");
      } catch (error) { if ((error as Error).name !== "AbortError") setContextState("error"); }
    })();
    return () => controller.abort();
  }, [accesses, filters.streetId, filters.zoneId, projection.features.length, projection.firstMissingAddress, records, streets, zones]);

  function closeScene(keepCamera = false) {
    const camera = latestSceneCamera.current;
    const view = mapRef.current?.getView();
    if (keepCamera && sceneReady && view && camera) {
      view.setCenter(fromLonLat(camera.center));
      view.setZoom(camera.zoom + 1);
    }
    setSceneCamera(null);
    setSceneReady(false);
  }

  function sceneUnavailable() {
    closeScene();
    setSceneError(true);
  }

  async function toggleScene() {
    if (sceneCamera) {
      closeScene(true);
      return;
    }
    const view = mapRef.current?.getView();
    if (!view?.getCenter()) return;
    const [lon, lat] = toLonLat(view.getCenter()!);
    const [west, south, east, north] = pianoDiMommioScene.bounds;
    const inside = lon >= west && lon <= east && lat >= south && lat <= north;
    const camera: SceneCamera = {
      center: inside ? [lon, lat] : pianoDiMommioScene.center,
      zoom: inside ? Math.min(18.5, Math.max(15.5, (view.getZoom() ?? 17) - 1)) : 16.4,
    };
    latestSceneCamera.current = camera;
    setSceneError(false);
    setSceneCamera(camera);
    if (Scene) return;
    try {
      const { default: SceneComponent } = await import("./geocensus-scene");
      setScene(() => SceneComponent);
    } catch {
      sceneUnavailable();
    }
  }

  const update = (key: keyof GeoCensusFilters, value: string | boolean) => {
    if (key === "zoneId" || key === "streetId") closeScene();
    setSelected([]); setContextState("idle");
    setFilters((current) => ({ ...current, [key]: value || undefined, ...(key === "zoneId" ? { streetId: undefined } : {}) }));
  };
  async function runSearch(event: React.FormEvent) {
    event.preventDefault(); const needle = search.trim().toLocaleLowerCase("it"); if (!needle) return;
    closeScene();
    const internal = projection.features.find((feature) => feature.address.toLocaleLowerCase("it").includes(needle));
    if (internal && mapRef.current) {
      mapRef.current.getView().animate({ center: mapCoordinate(internal), zoom: 18, duration: 250 });
      setSearchMessage("Civico trovato nei dati Censimento.");
      return;
    }
    setSearchMessage("Ricerca esterna in corso…");
    try { const response = await fetch(`/api/geocoding/search?q=${encodeURIComponent(search)}`); const body = await response.json() as GeocodingResponse; const first = body.results?.[0]; if (!response.ok || !first) throw new Error(); mapRef.current?.getView().animate({ center: fromLonLat([first.longitude, first.latitude]), zoom: 17, duration: 300 }); setSearchMessage(first.label); }
    catch { setSearchMessage("Località non trovata o provider non disponibile."); }
  }
  const cadastralZone=cadastralInfo&&typeof cadastralInfo==="object"?resolveCadastralTerritory(zones,cadastralInfo.municipalityCode):undefined;const selectedPhoto=selected.flatMap(feature=>feature.records).find(record=>record.photoUrl)?.photoUrl;

  return <div className="geocensus-layout">
    <aside className={`map-filters ${filtersOpen ? "" : "collapsed"}`}><button className="button secondary full" onClick={() => setFiltersOpen((value) => !value)}>{filtersOpen ? "Nascondi filtri" : "Mostra filtri"}</button>{filtersOpen && <>
      <form className="map-search" onSubmit={runSearch}><label>Ricerca indirizzo, località o civico<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="es. Via Rizzoli 8, Bologna"/></label><button className="button primary" type="submit">Cerca</button>{searchMessage && <small>{searchMessage}</small>}</form>
      <label>Zona<select aria-label="Zona mappa" value={filters.zoneId ?? ""} onChange={(event) => update("zoneId", event.target.value)}><option value="">Tutte</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
      <label>Via<select aria-label="Via mappa" value={filters.streetId ?? ""} onChange={(event) => update("streetId", event.target.value)}><option value="">Tutte</option>{streets.filter((street) => !filters.zoneId || zones.find((zone) => zone.id === filters.zoneId)?.streetIds.includes(street.id)).map((street) => <option key={street.id} value={street.id}>{street.name}</option>)}</select></label>
      <label>Tipologia<select aria-label="Tipologia mappa" value={filters.contactType ?? ""} onChange={(event) => update("contactType", event.target.value)}><option value="">Tutte</option>{["Generico", "Informatore", "Informazione", "Notizia"].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Responsabile<select aria-label="Responsabile mappa" value={filters.operatorId ?? ""} onChange={(event) => update("operatorId", event.target.value)}><option value="">Tutti</option>{operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select></label>
      <label>Attività<select aria-label="Attività mappa" value={filters.operationalStatus ?? ""} onChange={(event) => update("operationalStatus", event.target.value)}><option value="">Tutte</option><option value="never">Mai contattati</option><option value="staleNews">Notizie non aggiornate</option><option value="recallOverdue">Ricontatti scaduti</option><option value="actionRequired">Solo attività da fare</option></select></label>
      <label>Perizia<select aria-label="Perizia mappa" value={filters.appraised ?? ""} onChange={(event) => update("appraised", event.target.value)}><option value="">Tutte</option><option value="true">Sì</option><option value="false">No</option></select></label>
      <label className="map-checkbox"><input type="checkbox" checked={Boolean(filters.onlyComplexes)} onChange={(event) => update("onlyComplexes", event.target.checked)}/> Solo contatti in Complessi</label>
      <button className="text-button" onClick={() => { closeScene(); setSelected([]); setContextState("idle"); setFilters({}); }}>Reimposta filtri</button>
    </>}</aside>
    <section className="map-workspace">
      <div className="map-toolbar"><strong>{projection.visibleRecordCount} contatti · {projection.verifiedCivicCount} civici verificati</strong>{accesses && <span>{projection.anncsuCivicCount} civici con posizione ANNCSU</span>}<span>{projection.autoGeolocatedCivicCount} da verificare · {projection.notGeolocatedCivicCount} non localizzati</span><label><input type="checkbox" checked={cadastralVisible} onChange={(event) => setCadastralVisible(event.target.checked)}/> Cartografia catastale</label><small className={`service-state ${cadastralState}`}>{cadastralState === "ready" ? "Cartografia catastale disponibile" : cadastralState === "error" ? "Cartografia non caricata" : "Caricamento cartografia catastale"}</small>{cadastralState==="error"&&<button type="button" className="text-button" onClick={()=>{setCadastralState("loading");cadastralSourceRef.current?.refresh()}}>Riprova</button>}</div>
      <div className={`map-canvas ${sceneReady ? "show-geocensus-scene" : ""}`}>
        <div ref={targetRef} className="geocensus-map" aria-label="Mappa GeoCensimento"/>
        {sceneCamera && Scene && <Scene
          camera={sceneCamera} markers={sceneMarkers} satellite={orthophotoVisible} volumes={!orthophotoVisible || satelliteVolumes} cadastre={cadastralVisible}
          opacity={orthophotoVisible ? cadastralOpacity / 100 : 0.92}
          onMove={camera => { latestSceneCamera.current = camera; }}
          onReady={() => setSceneReady(true)}
          onUnavailable={sceneUnavailable}
          onSelect={(coordinates, zoom, civicId) => {
            const feature = projection.features.find(point => point.civicId === civicId);
            setSelected(feature ? [feature] : []);
            const resolution = mapRef.current?.getView().getResolutionForZoom(zoom + 1);
            if (resolution) void loadParcel(fromLonLat(coordinates), resolution);
          }}
        />}
        <div className="map-basemap-controls">
          <div className="map-view-buttons">
            <button type="button" className={`button ${orthophotoVisible ? "primary" : "secondary"}`} aria-pressed={orthophotoVisible} onClick={() => {
              if (!orthophotoVisible && orthophotoState === "error") {
                imageLayersRef.current?.orthophoto.getSource()?.refresh();
                setOrthophotoState("loading");
              }
              setOrthophotoVisible(!orthophotoVisible);
            }}>
              <Satellite size={16} aria-hidden="true"/> Vista satellitare
            </button>
            <button type="button" className={`button ${sceneCamera ? "primary" : "secondary"}`} aria-pressed={Boolean(sceneCamera)} onClick={() => void toggleScene()}>
              <Box size={16} aria-hidden="true"/> Vista 3D
            </button>
          </div>
          {sceneCamera && !sceneReady && <small className="service-state" role="status">Caricamento vista 3D…</small>}
          {sceneError && <small className="service-state error" role="status">Vista 3D non disponibile. Mappa 2D attiva.</small>}
          {sceneReady && <small className="service-state">Piano di Mommio{(!orthophotoVisible || satelliteVolumes) && " · altezze indicative"}</small>}
          {sceneReady && orthophotoVisible && <button type="button" className={`button ${satelliteVolumes ? "primary" : "secondary"}`} aria-pressed={satelliteVolumes} onClick={() => setSatelliteVolumes(!satelliteVolumes)}>Volumi edifici</button>}
          {!sceneReady && orthophotoVisible && !orthophotoAtScale && <small className="service-state" role="status">Ingrandisci la mappa per vedere l’ortofoto.</small>}
          {!sceneReady && orthophotoVisible && orthophotoAtScale && orthophotoState === "loading" && <small className="service-state" role="status">Caricamento ortofoto…</small>}
          {!sceneReady && orthophotoVisible && orthophotoAtScale && orthophotoState === "error" && <small className="service-state error" role="status">Ortofoto non disponibile. Riprova riattivandola.</small>}
          {orthophotoVisible && cadastralVisible && (sceneReady || (orthophotoAtScale && orthophotoState === "ready")) && <label className="map-opacity">
            Opacità catasto
            <input type="range" min={10} max={100} step={5} value={cadastralOpacity} onChange={(event) => setCadastralOpacity(event.currentTarget.valueAsNumber)}/>
          </label>}
        </div>
      </div>
      {projection.visibleRecordCount > 0 && projection.features.length === 0 && <div className="map-empty-notice"><strong>{filters.zoneId ? "Filtro applicato" : "Risultati caricati"}: i civici non hanno ancora coordinate persistenti.</strong><span>{contextState === "locating" ? "Centro la vista sul primo indirizzo…" : contextState === "centered" ? "Vista centrata sull’indirizzo. I fabbricati catastali ufficiali sono evidenziati in arancione; il civico resta da verificare e salvare." : contextState === "error" ? "Non è stato possibile centrare automaticamente il contesto." : "I record restano conteggiati e non vengono nascosti."}</span></div>}
      <div className="map-legend"><strong>Legenda</strong>{accesses && <span><i style={{ background: "#64748b" }}/> Civico senza contatti nei risultati</span>}{Object.entries(CENSUS_OPERATIONAL_STATUS_VISUALS).map(([status, visual]) => <span key={status}><i style={{ background: visual.markerColor }}/>{visual.label}</span>)}<span><i className="automatic-ring"/> Posizione da verificare</span><span><i className="complex-ring"/> Complesso</span></div>{selectedPhoto&&<img className="map-contact-photo" src={selectedPhoto} alt="Foto del contatto censito"/>}
      {(selected.length > 0 || cadastralInfo) && <aside className="map-detail">{selected.map(feature=><article className="building-detail-card" key={feature.civicId}><header><span>Edificio / civico</span><strong>{feature.address}</strong><small>{feature.records.length} contatti nei risultati</small></header><div className="building-unit-list">{feature.records.map(record=>{const status=deriveCensusOperationalStatus({contactType:record.contactType,interviews:record.interviews,staleNewsDays:settings.staleNewsDays,today});return <div key={record.id}><strong>{record.unitIdentifier?`Interno ${record.unitIdentifier}`:record.subaltern?`Sub. ${record.subaltern}`:"Unità censita"} · {record.lastName} {record.firstName}</strong><small>{record.floorLabel??"Piano non indicato"} · {operationalStatusLabel(status)}</small><Link href={`/censimento/contatti/${record.id}`}>Apri contatto</Link></div>})}</div></article>)}{cadastralInfo && <article className="cadastral-detail-card"><header><span>Catasto ufficiale</span><strong>Dati catastali dell’edificio</strong></header>{typeof cadastralInfo === "object" ? <><dl><div className="territory-field"><dt>Provincia</dt><dd>{cadastralZone?.province ? `${cadastralZone.province}${cadastralZone.provinceCode?` (${cadastralZone.provinceCode})`:""}` : "Non determinabile"}</dd></div><div className="territory-field"><dt>Comune</dt><dd>{cadastralZone?.municipality??cadastralInfo.municipalityName??"Non determinabile"}</dd></div><div><dt>Codice catastale</dt><dd>{cadastralInfo.municipalityCode}</dd></div><div><dt>Sezione</dt><dd>{cadastralInfo.section ?? "Non restituita"}</dd></div><div><dt>Foglio</dt><dd>{cadastralInfo.sheet}</dd></div><div><dt>Particella</dt><dd>{cadastralInfo.parcel}</dd></div><div><dt>Tipologia immobile</dt><dd>{cadastralInfo.featureType ?? "Non restituita"}</dd></div></dl>{cadastralZone?.provinceCode&&<CadastralServicesPanel compact authorized={paidAuthorized} censusedRecords={selected.flatMap(feature=>feature.records)} context={{provinceCode:cadastralZone.provinceCode,municipality:cadastralZone.municipality,municipalityCode:cadastralInfo.municipalityCode,section:cadastralInfo.section,sheet:cadastralInfo.sheet,parcel:cadastralInfo.parcel}}/>}</> : <p>{cadastralInfo === "loading" ? "Interrogazione particella…" : cadastralInfo === "empty" ? "Nessuna particella disponibile in questo punto." : "Servizio catastale temporaneamente non disponibile."}</p>}<footer>Il click usa solo la cartografia gratuita. I servizi a consumo partono esclusivamente dopo conferma.</footer></article>}</aside>}
    </section>
  </div>;
}
