/**
 * Responsibility:
 *   Imperative React wrapper around Leaflet + OpenStreetMap for picking store coordinates and
 *   previewing the live geofence coverage circle.
 *
 * Data / Control Flow:
 *   - Mount effect (runs once): Creates `L.Map` + OSM `L.TileLayer`, binds click/tileerror/resize
 *     listeners, and tears everything down cleanly on unmount (React 19 StrictMode safe).
 *   - Prop-sync effect (`[point, radiusMeters, geofenceEnabled]`): Reconciles Leaflet's imperative
 *     `L.Circle` and draggable `L.Marker` layers with React props without recreating the map.
 *   - Drag flow: `marker.on("drag")` moves the circle directly inside Leaflet at 60fps (zero React
 *     re-renders); `marker.on("dragend")` snaps to 6-decimal precision and notifies parent once.
 *
 * Key Invariants / Edge Cases:
 *   - Sole import boundary for `leaflet` and `leaflet/dist/leaflet.css` so Vite isolates all map
 *     code/styles into a lazy chunk never loaded by Guest QR table pages.
 *   - Uses inline SVG `L.divIcon` instead of Leaflet's default PNG marker so production Vite asset
 *     hashing never breaks marker icons.
 *   - Latest callbacks/point are mirrored into refs so the mount effect never tears down the map
 *     when parent props or callbacks change.
 */
import type { GeoPoint } from "@ordering-at-table/shared";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  PINNED_MAP_MAX_ZOOM,
  normalizeMapCoordinate,
} from "../../lib/geofenceMap.js";

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

export interface AdminGeofenceMapPickerProps {
  /** Validated store coordinates to pin on the map, or null when unset/incomplete. */
  point: GeoPoint | null;
  /** Safe bounded radius in meters (20..5000) drawn as a live coverage circle. */
  radiusMeters: number;
  /** Switches circle styling between active enforcement (solid amber) and reference-only (dashed stone). */
  geofenceEnabled: boolean;
  /** Incrementing signal triggered by the "Căn giữa vùng phủ" button to re-fit the circle bounds. */
  recenterTrigger: number;
  /** Fired on map click or marker dragend with normalized 6-decimal coordinates. */
  onSelectCoordinate: (coordinate: GeoPoint) => void;
  /** Reports non-blocking OSM tile load failures and recovery when tiles load again. */
  onTileErrorChange?: (hasTileError: boolean) => void;
}

/**
 * Creates a custom inline-SVG pin icon via L.divIcon so Vite builds never break on
 * Leaflet's default external PNG marker asset paths.
 */
function createStorePinIcon(): L.DivIcon {
  return L.divIcon({
    className: "admin-geofence-pin",
    iconSize: [32, 42],
    iconAnchor: [16, 42],
    html: [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 42" width="32" height="42" aria-hidden="true" style="display:block;filter:drop-shadow(0 2px 4px rgba(12,10,9,0.35));">',
      '<path d="M16 1C7.716 1 1 7.716 1 16c0 10.5 15 25 15 25s15-14.5 15-25C31 7.716 24.284 1 16 1z" fill="#d97706" stroke="#ffffff" stroke-width="2"/>',
      '<circle cx="16" cy="16" r="5.5" fill="#ffffff"/>',
      "</svg>",
    ].join(""),
  });
}

/**
 * Returns Leaflet circle path options reflecting whether geofencing enforcement is enabled.
 */
function getCircleStyle(geofenceEnabled: boolean): L.PathOptions {
  if (geofenceEnabled) {
    return {
      color: "#d97706",
      weight: 2,
      opacity: 0.9,
      fillColor: "#f59e0b",
      fillOpacity: 0.18,
      // Explicitly pass empty string so Leaflet removes stroke-dasharray when toggling back on.
      dashArray: "",
    };
  }
  return {
    color: "#78716c",
    weight: 2,
    opacity: 0.85,
    fillColor: "#a8a29e",
    fillOpacity: 0.14,
    dashArray: "6 6",
  };
}

/**
 * Fits the map viewport around the active coverage circle with comfortable padding and a zoom cap.
 */
function fitCircleInView(map: L.Map, circle: L.Circle): void {
  map.fitBounds(circle.getBounds().pad(0.25), { maxZoom: PINNED_MAP_MAX_ZOOM });
}

function pointsEqual(a: GeoPoint | null, b: GeoPoint | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

/**
 * Renders the Leaflet map instance, draggable store pin, and live geofence coverage circle.
 * Manages imperative Leaflet lifecycle safely under React 19 StrictMode and container resizes.
 */
export function AdminGeofenceMapPicker({
  point,
  radiusMeters,
  geofenceEnabled,
  recenterTrigger,
  onSelectCoordinate,
  onTileErrorChange,
}: AdminGeofenceMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  // Store latest callbacks/state in refs so the mount effect never tears down the map on prop changes.
  const onSelectCoordinateRef = useRef(onSelectCoordinate);
  const onTileErrorChangeRef = useRef(onTileErrorChange);
  const latestPointRef = useRef<GeoPoint | null>(point);

  const shouldInitialFitRef = useRef(point !== null);
  const prevPointRef = useRef<GeoPoint | null>(null);

  // Synchronize refs after commit rather than mutating during render (React 19 strict ref rule).
  useEffect(() => {
    onSelectCoordinateRef.current = onSelectCoordinate;
    onTileErrorChangeRef.current = onTileErrorChange;
    latestPointRef.current = point;
  }, [onSelectCoordinate, onTileErrorChange, point]);

  // Mount-only lifecycle effect:
  //   Step 1: Initialize Leaflet map & OSM tile layer centered on existing pin (or default HCMC).
  //   Step 2: Wire edge-triggered tileerror/tileload notifications so transient tile blips self-heal.
  //   Step 3: Wire map click -> normalize coordinates (6 decimals, antimeridian wrap) -> notify parent.
  //   Step 4: Observe container resizes so responsive/tab layout shifts never leave grey tile gaps.
  //   Step 5: Tear down all observers/listeners/map instance on unmount for React 19 StrictMode safety.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    // Step 1: Create map instance centered on the current pin (or fallback city center if unset).
    const initialCenter = latestPointRef.current ?? DEFAULT_MAP_CENTER;
    const map = L.map(container, {
      center: [initialCenter.latitude, initialCenter.longitude],
      zoom: DEFAULT_MAP_ZOOM,
      worldCopyJump: true,
    });

    const tileLayer = L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    });

    // Step 2: Track tile failure transitions so parent is notified only on state edges (fail / recover),
    // preventing spam callbacks when multiple tiles fail simultaneously.
    let tileErrorReported = false;
    tileLayer.on("tileerror", () => {
      if (!tileErrorReported) {
        tileErrorReported = true;
        onTileErrorChangeRef.current?.(true);
      }
    });
    tileLayer.on("tileload", () => {
      if (tileErrorReported) {
        tileErrorReported = false;
        onTileErrorChangeRef.current?.(false);
      }
    });
    tileLayer.addTo(map);

    // Step 3: Clicking anywhere on the map places/moves the pin via normalized WGS-84 coordinates.
    map.on("click", (event: L.LeafletMouseEvent) => {
      const normalized = normalizeMapCoordinate(event.latlng.lat, event.latlng.lng);
      onSelectCoordinateRef.current(normalized);
    });

    // Step 4: Recompute tile coverage whenever responsive CSS changes the container dimensions.
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(container);
    }

    mapRef.current = map;

    // Step 5: Full teardown on unmount so React 19 StrictMode's dev remount never leaks a duplicate map.
    return () => {
      resizeObserver?.disconnect();
      tileLayer.off();
      map.off();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
      prevPointRef.current = null;
      // Restore initial-fit intent so the StrictMode remount still zooms cleanly to an existing pin.
      shouldInitialFitRef.current = latestPointRef.current !== null;
    };
  }, []);

  // Imperative layer reconciliation effect:
  //   Step 1: If `point` is cleared/invalid (`null`), tear down both marker and coverage circle.
  //   Step 2: Upsert the non-interactive coverage circle (radius + solid/dashed style).
  //   Step 3: Upsert the draggable store pin and bind 60fps drag sync + dragend commit.
  //   Step 4: Adjust map viewport (initial fitBounds on first pinned load, or panTo only if offscreen).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    // Step 1: Unset or incomplete coordinates -> remove existing layers and reset tracking refs.
    if (point === null) {
      markerRef.current?.remove();
      circleRef.current?.remove();
      markerRef.current = null;
      circleRef.current = null;
      prevPointRef.current = null;
      shouldInitialFitRef.current = false;
      return;
    }

    const latLng: L.LatLngTuple = [point.latitude, point.longitude];
    const circleStyle = getCircleStyle(geofenceEnabled);

    // Step 2: Create or update the geofence coverage circle (non-interactive so clicks pass to map).
    if (!circleRef.current) {
      circleRef.current = L.circle(latLng, {
        radius: radiusMeters,
        interactive: false,
        ...circleStyle,
      }).addTo(map);
    } else {
      circleRef.current.setLatLng(latLng);
      circleRef.current.setRadius(radiusMeters);
      circleRef.current.setStyle(circleStyle);
    }

    // Step 3: Create or reposition the draggable pin; drag updates circle imperatively without React
    // re-renders, while dragend snaps to 6 decimals and commits back to parent form state.
    if (!markerRef.current) {
      const marker = L.marker(latLng, {
        draggable: true,
        icon: createStorePinIcon(),
        title: "Vị trí quán (kéo để chỉnh)",
        alt: "Ghim vị trí quán",
      }).addTo(map);

      marker.on("drag", () => {
        circleRef.current?.setLatLng(marker.getLatLng());
      });

      marker.on("dragend", () => {
        const position = marker.getLatLng();
        const normalized = normalizeMapCoordinate(position.lat, position.lng);
        const snapped: L.LatLngTuple = [normalized.latitude, normalized.longitude];
        marker.setLatLng(snapped);
        circleRef.current?.setLatLng(snapped);
        onSelectCoordinateRef.current(normalized);
      });

      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(latLng);
    }

    // Step 4: Viewport adjustment — fit the entire coverage circle on initial load; on subsequent
    // coordinate updates, pan smoothly ONLY if the new pin fell outside the visible bounds (so
    // clicking inside the current viewport never causes jarring camera jumps).
    const pointChanged = !pointsEqual(prevPointRef.current, point);
    prevPointRef.current = point;

    if (shouldInitialFitRef.current) {
      shouldInitialFitRef.current = false;
      fitCircleInView(map, circleRef.current);
      return;
    }

    if (pointChanged && !map.getBounds().contains(latLng)) {
      map.panTo(latLng);
    }
  }, [point, radiusMeters, geofenceEnabled]);

  // Explicit recenter effect: triggered when Admin clicks "Căn giữa vùng phủ".
  useEffect(() => {
    if (recenterTrigger === 0) {
      return;
    }
    const map = mapRef.current;
    const circle = circleRef.current;
    if (map && circle) {
      fitCircleInView(map, circle);
    }
  }, [recenterTrigger]);

  return (
    <div className="relative isolate z-0 overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
      <div
        ref={containerRef}
        role="region"
        className="h-72 w-full sm:h-80"
        aria-label="Bản đồ chọn tọa độ quán OpenStreetMap"
      />
    </div>
  );
}
