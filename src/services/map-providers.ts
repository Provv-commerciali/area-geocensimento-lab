export interface BasemapProvider { id: string; attribution: string; tileUrl: string }
export interface CadastralMapProvider { id: string; title: string; proxyUrl: string; layer: string; queryLayer: string; version: "1.3.0"; attribution: string }

export const osmBasemapProvider: BasemapProvider = {
  id: "osm-standard", tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "© OpenStreetMap contributors",
};

export const tuscanyOrthophotoProvider = {
  url: "https://www502.regione.toscana.it/ows_ofc/com.rt.wms.RTmap/wms?map=owsofc_rt",
  layer: "rt_ofc.5k23.32bit",
  attribution: '<a href="https://www.regione.toscana.it/-/geoscopio-wms" target="_blank" rel="noopener noreferrer">Ortofoto 2023 © Regione Toscana</a> · <a href="https://creativecommons.org/licenses/by/4.0/deed.it" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>',
  maxResolution: 12,
};

export const pianoDiMommioScene = {
  center: [10.273, 43.910] as [number, number],
  bounds: [10.263, 43.902, 10.283, 43.918] as [number, number, number, number],
  vectorTiles: "https://tiles.openfreemap.org/planet",
};

export const italianRevenueCadastralProvider: CadastralMapProvider = {
  id: "ade-inspire-wms", title: "Fabbricati catastali — Agenzia delle Entrate", proxyUrl: "/api/map/cadastral",
  layer: "fabbricati", queryLayer: "CP.CadastralParcel", version: "1.3.0", attribution: "Agenzia delle Entrate — CC BY 4.0",
};
