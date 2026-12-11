"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { AttributionControl, Map as MapLibre, NavigationControl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { italianRevenueCadastralProvider, pianoDiMommioScene, tuscanyOrthophotoProvider } from "@/services/map-providers";

export type SceneCamera = { center: [number, number]; zoom: number };
export type SceneMarker = { id: string; coordinates: [number, number]; color: string; stroke: string; count: number };
type Layers = { markers: SceneMarker[]; satellite: boolean; cadastre: boolean; opacity: number };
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

function rasterSource(url: string, layer: string, format: string): StyleSpecification["sources"][string] {
  // Keep the pilot image below AdE's maximum display scale for building footprints.
  const search = new URLSearchParams({
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", CRS: "EPSG:4258",
    BBOX: [south, west, north, east].join(","), WIDTH: "1800", HEIGHT: "1750",
    LAYERS: layer, STYLES: "", FORMAT: format, TRANSPARENT: format === "image/png" ? "TRUE" : "FALSE",
  });
  return {
    type: "image", url: `${url}${url.includes("?") ? "&" : "?"}${search}`,
    coordinates: [[west, north], [east, north], [east, south], [west, south]],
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

function syncLayers(map: MapLibre, { markers, satellite, cadastre, opacity }: Layers) {
  if (satellite && !map.getLayer("satellite")) {
    map.addSource("satellite", rasterSource(tuscanyOrthophotoProvider.url, tuscanyOrthophotoProvider.layer, "image/jpeg"));
    map.addLayer({ id: "satellite", type: "raster", source: "satellite" }, map.getLayer("cadastre") ? "cadastre" : buildings);
  }
  if (cadastre && !map.getLayer("cadastre")) {
    map.addSource("cadastre", rasterSource(italianRevenueCadastralProvider.proxyUrl, italianRevenueCadastralProvider.layer, "image/png"));
    map.addLayer({ id: "cadastre", type: "raster", source: "cadastre" }, buildings);
  }
  if (map.getLayer("satellite")) map.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
  if (map.getLayer("cadastre")) {
    map.setLayoutProperty("cadastre", "visibility", cadastre ? "visible" : "none");
    map.setPaintProperty("cadastre", "raster-opacity", opacity);
  }
  map.setPaintProperty(buildings, "fill-extrusion-opacity", cadastre ? 0.38 : 0.78);
  const source = map.getSource<GeoJSONSource>(civics);
  source?.setData({
    type: "FeatureCollection",
    features: markers.map(({ id, coordinates, ...properties }) => ({
      type: "Feature", id, geometry: { type: "Point", coordinates }, properties,
    })),
  });
}

export default function GeoCensusScene({ camera, markers, satellite, cadastre, opacity, onMove, onSelect, onReady, onUnavailable }: Props) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const getLayers = useEffectEvent(() => ({ markers, satellite, cadastre, opacity }));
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
        center: camera.center, zoom: camera.zoom, pitch: 52, maxPitch: 65,
        maxBounds: pianoDiMommioScene.bounds, minZoom: 15.5, maxZoom: 19,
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
    map.once("style.load", () => syncLayers(map, getLayers()));
    const showFirstFrame = () => {
      if (!map.getSource("street") || !map.isSourceLoaded("street")) return;
      map.off("render", showFirstFrame);
      window.clearTimeout(timer);
      notifyReady();
    };
    map.on("render", showFirstFrame);
    map.on("webglcontextlost", () => notifyUnavailable());
    map.on("moveend", () => notifyMove({ center: map.getCenter().toArray(), zoom: map.getZoom() }));
    map.on("click", event => {
      const marker = map.queryRenderedFeatures(event.point, { layers: [civics] })[0];
      const civicId = typeof marker?.id === "string" ? marker.id : undefined;
      notifySelect(event.lngLat.toArray(), map.getZoom(), civicId);
    });
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
    };
  }, [camera]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer(civics)) syncLayers(map, { markers, satellite, cadastre, opacity });
  }, [markers, satellite, cadastre, opacity]);

  return <div ref={targetRef} className="geocensus-scene" role="region" aria-label="Mappa 3D di Piano di Mommio"/>;
}
