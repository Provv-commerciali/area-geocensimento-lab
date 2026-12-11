"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { AttributionControl, Map as MapLibre, NavigationControl, type GeoJSONSource, type ImageSource, type ImageSourceSpecification, type RasterSourceSpecification, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { italianRevenueCadastralProvider, pianoDiMommioScene, tuscanyOrthophotoProvider } from "@/services/map-providers";

export type SceneCamera = { center: [number, number]; zoom: number };
export type SceneMarker = { id: string; coordinates: [number, number]; color: string; stroke: string; count: number };
type Layers = { markers: SceneMarker[]; satellite: boolean; volumes: boolean; cadastre: boolean; opacity: number };
type Props = Layers & {
  camera: SceneCamera;
  onMove: (camera: SceneCamera) => void;
  onSelect: (coordinates: [number, number], zoom: number, civicId?: string) => void;
  onReady: () => void;
  onUnavailable: () => void;
};

const buildings = "buildings";
const civics = "civics";
const [west, south, east, north] = pianoDiMommioScene.bounds;

function satelliteSource(): RasterSourceSpecification {
  const search = new URLSearchParams({
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", CRS: "EPSG:3857",
    WIDTH: "512", HEIGHT: "512", LAYERS: tuscanyOrthophotoProvider.layer, STYLES: "", FORMAT: "image/jpeg",
  });
  return {
    type: "raster", tileSize: 512, bounds: pianoDiMommioScene.bounds, minzoom: 15, maxzoom: 19,
    tiles: [`${tuscanyOrthophotoProvider.url}&${search}&BBOX={bbox-epsg-3857}`],
  };
}

function cadastralImage(map: MapLibre): ImageSourceSpecification | undefined {
  const bounds = map.getBounds();
  const lonPadding = (bounds.getEast() - bounds.getWest()) * 0.1;
  const latPadding = (bounds.getNorth() - bounds.getSouth()) * 0.1;
  const left = Math.max(west, bounds.getWest() - lonPadding);
  const bottom = Math.max(south, bounds.getSouth() - latPadding);
  const right = Math.min(east, bounds.getEast() + lonPadding);
  const top = Math.min(north, bounds.getNorth() + latPadding);
  if (left >= right || bottom >= top) return;

  // Snap outward so small movements can reuse the same bounded WMS image.
  const w = Math.floor(left * 100000) / 100000;
  const s = Math.floor(bottom * 100000) / 100000;
  const e = Math.ceil(right * 100000) / 100000;
  const n = Math.ceil(top * 100000) / 100000;
  const search = new URLSearchParams({
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", CRS: "EPSG:4258",
    BBOX: [s, w, n, e].join(","), WIDTH: "1800", HEIGHT: "1750",
    LAYERS: italianRevenueCadastralProvider.layer, STYLES: "", FORMAT: "image/png", TRANSPARENT: "TRUE",
  });
  return {
    type: "image", url: `${italianRevenueCadastralProvider.proxyUrl}?${search}`,
    coordinates: [[w, n], [e, n], [e, s], [w, s]],
  };
}

function createStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      street: { type: "vector", url: pianoDiMommioScene.vectorTiles },
      [civics]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": "#edf0e7" } },
      { id: "woods", type: "fill", source: "street", "source-layer": "landcover", paint: { "fill-color": "#d4e4cb" } },
      { id: "water", type: "fill", source: "street", "source-layer": "water", paint: { "fill-color": "#a5cfe3" } },
      { id: "road-edge", type: "line", source: "street", "source-layer": "transportation", paint: { "line-color": "#d5d9d1", "line-width": 5 } },
      { id: "roads", type: "line", source: "street", "source-layer": "transportation", paint: { "line-color": "#fcfcfa", "line-width": 3 } },
      {
        id: buildings, type: "fill-extrusion", source: "street", "source-layer": "building",
        filter: ["all", ["!=", ["get", "hide_3d"], true], [">", ["get", "render_height"], 0]],
        paint: {
          "fill-extrusion-color": "#d5dce1",
          "fill-extrusion-height": ["get", "render_height"],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.78,
        },
      },
      {
        id: civics, type: "circle", source: civics,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["get", "count"], 0, 5, 6, 11],
          "circle-color": ["get", "color"], "circle-stroke-color": ["get", "stroke"], "circle-stroke-width": 2,
          "circle-pitch-alignment": "viewport",
        },
      },
    ],
  };
}

function syncLayers(map: MapLibre, { markers, satellite, volumes, cadastre, opacity }: Layers) {
  if (satellite && !map.getLayer("satellite")) {
    map.addSource("satellite", satelliteSource());
    map.addLayer({ id: "satellite", type: "raster", source: "satellite", paint: { "raster-fade-duration": 120 } }, map.getLayer("cadastre") ? "cadastre" : buildings);
  }
  if (map.getLayer("satellite")) map.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
  map.setLayoutProperty(buildings, "visibility", volumes ? "visible" : "none");
  map.setPaintProperty(buildings, "fill-extrusion-opacity", satellite || cadastre ? 0.38 : 0.78);
  if (map.getLayer("cadastre")) {
    map.setLayoutProperty("cadastre", "visibility", cadastre ? "visible" : "none");
    map.setPaintProperty("cadastre", "raster-opacity", opacity);
  }
  const source = map.getSource<GeoJSONSource>(civics);
  source?.setData({
    type: "FeatureCollection",
    features: markers.map(({ id, coordinates, ...properties }) => ({
      type: "Feature", id, geometry: { type: "Point", coordinates }, properties,
    })),
  });
}

export default function GeoCensusScene({ camera, markers, satellite, volumes, cadastre, opacity, onMove, onSelect, onReady, onUnavailable }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const previousCadastreUrl = useRef<string | null>(null);
  const getLayers = useEffectEvent(() => ({ markers, satellite, volumes, cadastre, opacity }));
  const syncCadastre = useEffectEvent((map: MapLibre) => {
    if (!cadastre || !map.getLayer(buildings)) return;
    const image = cadastralImage(map);
    if (!image || image.url === previousCadastreUrl.current) return;
    previousCadastreUrl.current = image.url;
    const source = map.getSource<ImageSource>("cadastre");
    if (source) {
      source.updateImage(image);
    } else {
      map.addSource("cadastre", image);
      map.addLayer({ id: "cadastre", type: "raster", source: "cadastre", paint: { "raster-opacity": opacity, "raster-fade-duration": 0 } }, buildings);
    }
  });
  const notifyMove = useEffectEvent(onMove);
  const notifySelect = useEffectEvent(onSelect);
  const notifyReady = useEffectEvent(onReady);
  const notifyUnavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    if (!targetRef.current) return;
    let map: MapLibre;
    try {
      map = new MapLibre({
        container: targetRef.current, style: createStyle(),
        center: camera.center, zoom: camera.zoom, pitch: 42, maxPitch: 55,
        maxBounds: pianoDiMommioScene.bounds, minZoom: 15.5, maxZoom: 18.5,
        attributionControl: false, renderWorldCopies: false,
        locale: {
          "NavigationControl.ZoomIn": "Aumenta zoom",
          "NavigationControl.ZoomOut": "Diminuisci zoom",
          "NavigationControl.ResetBearing": "Ripristina orientamento a nord",
        },
      });
    } catch {
      notifyUnavailable();
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new AttributionControl({
      compact: true, customAttribution: [tuscanyOrthophotoProvider.attribution, italianRevenueCadastralProvider.attribution],
    }), "bottom-right");
    const timer = window.setTimeout(() => notifyUnavailable(), 20_000);
    map.once("style.load", () => {
      syncCadastre(map);
      syncLayers(map, getLayers());
    });
    const showFirstFrame = () => {
      if (!map.getSource("street") || !map.isSourceLoaded("street")) return;
      map.off("render", showFirstFrame);
      window.clearTimeout(timer);
      notifyReady();
    };
    map.on("render", showFirstFrame);
    map.on("webglcontextlost", () => notifyUnavailable());
    map.on("moveend", () => {
      syncCadastre(map);
      notifyMove({ center: map.getCenter().toArray(), zoom: map.getZoom() });
    });
    map.on("resize", () => syncCadastre(map));
    map.on("click", event => {
      const marker = map.queryRenderedFeatures(event.point, { layers: [civics] })[0];
      const civicId = typeof marker?.id === "string" ? marker.id : undefined;
      notifySelect(event.lngLat.toArray(), map.getZoom(), civicId);
    });
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      previousCadastreUrl.current = null;
    };
  }, [camera]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer(civics)) {
      syncCadastre(map);
      syncLayers(map, { markers, satellite, volumes, cadastre, opacity });
    }
  }, [markers, satellite, volumes, cadastre, opacity]);

  return <div ref={targetRef} className="geocensus-scene" role="region" aria-label="Mappa 3D di Piano di Mommio"/>;
}
