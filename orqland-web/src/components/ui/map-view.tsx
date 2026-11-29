'use client';

import 'mapbox-gl/dist/mapbox-gl.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapboxMap, Marker } from 'mapbox-gl';
import { cn } from '@/lib/utils';

export type MapPointKind = 'pickup' | 'dropoff' | 'agent' | 'agent-stale' | 'me';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  kind: MapPointKind;
  label?: string;
  selected?: boolean;
}

export interface MapViewProps {
  points: MapPoint[];
  /** Planned leg (pickup → drop-off). With a Mapbox token the road route is fetched from Mapbox Directions. */
  plannedRoute?: [number, number][];
  /** Recorded GPS trace, drawn solid. */
  trace?: [number, number][];
  onSelect?: (id: string) => void;
  className?: string;
  ariaLabel: string;
  /** Used when there are no points yet (defaults to Chennai). [lat, lng] */
  fallbackCenter?: [number, number];
  interactive?: boolean;
}

/** NEXT_PUBLIC_MAPBOX_TOKEN (public, URL-restricted token) and an optional style URL. */
const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
const MAPBOX_STYLE = process.env.NEXT_PUBLIC_MAPBOX_STYLE ?? 'mapbox://styles/mapbox/light-v11';

/**
 * Map-focused view for live deliveries, bookings at the customer's location and rentals (guide §7, §11), on Mapbox GL.
 * Points are [lat, lng]; Mapbox itself uses [lng, lat]. Without NEXT_PUBLIC_MAPBOX_TOKEN the same markers and lines
 * are drawn on a plain grid so the screen stays usable in development.
 */
export function MapView(props: MapViewProps) {
  return MAPBOX_TOKEN ? <MapboxView {...props} token={MAPBOX_TOKEN} /> : <GridMapView {...props} />;
}

function MapboxView({ points, plannedRoute, trace, onSelect, className, ariaLabel, fallbackCenter = [13.0827, 80.2707], interactive = true, token }: MapViewProps & { token: string }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const lib = useRef<typeof import('mapbox-gl') | null>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const road = useDirections(plannedRoute, token);

  useEffect(() => {
    let disposed = false;
    void import('mapbox-gl').then((mod) => {
      const mapboxgl = mod.default ?? mod;
      if (disposed || !host.current || map.current) return;
      lib.current = mapboxgl as never;
      mapboxgl.accessToken = token;
      const m = new mapboxgl.Map({
        container: host.current,
        style: MAPBOX_STYLE,
        center: [fallbackCenter[1], fallbackCenter[0]],
        zoom: 12,
        interactive,
        cooperativeGestures: interactive,
        attributionControl: true,
      });
      if (interactive) m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
      m.on('load', () => {
        m.addSource('planned', { type: 'geojson', data: line([]) });
        m.addSource('trace', { type: 'geojson', data: line([]) });
        m.addLayer({ id: 'planned', type: 'line', source: 'planned', paint: { 'line-color': '#0b0b0b', 'line-width': 2.5, 'line-opacity': 0.55, 'line-dasharray': [1.5, 2] } });
        m.addLayer({ id: 'trace', type: 'line', source: 'trace', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b0b0b', 'line-width': 3.5, 'line-opacity': 0.9 } });
        setReady(true);
      });
      map.current = m;
    });
    return () => {
      disposed = true;
      markers.current.forEach((mk) => mk.remove());
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const mapboxgl = lib.current;
    const m = map.current;
    if (!mapboxgl || !m || !ready) return;
    (m.getSource('planned') as GeoJSONSource | undefined)?.setData(line(road ?? plannedRoute ?? []));
    (m.getSource('trace') as GeoJSONSource | undefined)?.setData(line(trace ?? []));
    markers.current.forEach((mk) => mk.remove());
    markers.current = points.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'ops-marker';
      el.innerHTML = markerHtml(p);
      el.setAttribute('aria-label', `${KIND_LABEL[p.kind]}${p.label ? `: ${p.label}` : ''}`);
      el.tabIndex = onSelect ? 0 : -1;
      if (onSelect) el.addEventListener('click', () => onSelect(p.id));
      const marker = new mapboxgl.Marker({ element: el }).setLngLat([p.lng, p.lat]);
      if (p.label) marker.setPopup(new mapboxgl.Popup({ offset: 14, closeButton: false }).setText(p.label));
      return marker.addTo(m);
    });
    const all: [number, number][] = [...points.map((p) => [p.lat, p.lng] as [number, number]), ...(trace ?? []), ...(road ?? plannedRoute ?? [])];
    const signature = all.map((c) => c.join(',')).join('|');
    if (all.length && signature !== fitted.current) {
      fitted.current = signature;
      if (all.length === 1) m.easeTo({ center: [all[0][1], all[0][0]], zoom: 14, duration: 0 });
      else {
        const lngs = all.map((c) => c[1]);
        const lats = all.map((c) => c[0]);
        m.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: 40, maxZoom: 15, duration: 0 });
      }
    }
  }, [points, trace, plannedRoute, road, ready, onSelect]);

  return (
    <div className={cn('relative isolate overflow-hidden rounded-lg border border-border', className)}>
      <div ref={host} role="application" aria-label={ariaLabel} className="ops-map size-full min-h-[220px]" />
      <ScreenReaderPoints points={points} />
      <MapLegend kinds={[...new Set(points.map((p) => p.kind))]} />
    </div>
  );
}

/** Road geometry for a planned leg from Mapbox Directions (cached per leg). */
const directionsCache = new Map<string, [number, number][]>();
function useDirections(planned: [number, number][] | undefined, token: string) {
  const key = planned && planned.length === 2 ? planned.map((c) => c.map((n) => n.toFixed(5)).join(',')).join(';') : '';
  const [route, setRoute] = useState<[number, number][] | null>(key ? (directionsCache.get(key) ?? null) : null);
  useEffect(() => {
    if (!key || !planned) return setRoute(null);
    if (directionsCache.has(key)) return setRoute(directionsCache.get(key)!);
    const ctrl = new AbortController();
    const coords = planned.map(([lat, lng]) => `${lng},${lat}`).join(';');
    fetch(`https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?geometries=geojson&overview=full&access_token=${encodeURIComponent(token)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { routes?: { geometry: { coordinates: [number, number][] } }[] } | null) => {
        const coordinates = body?.routes?.[0]?.geometry.coordinates;
        if (!coordinates) return;
        const latLng = coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
        directionsCache.set(key, latLng);
        setRoute(latLng);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, token]);
  return route;
}

function line(latLngs: [number, number][]) {
  return { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: latLngs.map(([lat, lng]) => [lng, lat]) } };
}

/** No Mapbox token: the same markers and lines projected onto a quiet grid. */
function GridMapView({ points, plannedRoute, trace, onSelect, className, ariaLabel, fallbackCenter = [13.0827, 80.2707] }: MapViewProps) {
  const W = 600;
  const H = 360;
  const project = useMemo(() => {
    const all: [number, number][] = [...points.map((p) => [p.lat, p.lng] as [number, number]), ...(trace ?? []), ...(plannedRoute ?? [])];
    const coords = all.length ? all : [fallbackCenter];
    const lats = coords.map((c) => c[0]);
    const lngs = coords.map((c) => c[1]);
    const pad = 0.004;
    let [minLat, maxLat, minLng, maxLng] = [Math.min(...lats) - pad, Math.max(...lats) + pad, Math.min(...lngs) - pad, Math.max(...lngs) + pad];
    const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
    const spanX = (maxLng - minLng) * k;
    const spanY = maxLat - minLat;
    const ratio = W / H;
    if (spanX / spanY > ratio) {
      const extra = (spanX / ratio - spanY) / 2;
      minLat -= extra;
      maxLat += extra;
    } else {
      const extra = (spanY * ratio - spanX) / 2 / k;
      minLng -= extra;
      maxLng += extra;
    }
    return ([lat, lng]: [number, number]) => [((lng - minLng) / (maxLng - minLng)) * W, H - ((lat - minLat) / (maxLat - minLat)) * H] as const;
  }, [points, trace, plannedRoute, fallbackCenter]);
  const path = (cs: [number, number][]) => cs.map((c, i) => `${i ? 'L' : 'M'}${project(c).join(',')}`).join(' ');

  return (
    <div className={cn('relative isolate overflow-hidden rounded-lg border border-border bg-[#f4f4f2]', className)}>
      <svg role="img" aria-label={ariaLabel} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="size-full min-h-[220px]">
        <defs>
          <pattern id="ops-grid" width="30" height="30" patternUnits="userSpaceOnUse">
            <path d="M30 0H0V30" fill="none" stroke="#e2e1dc" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#ops-grid)" />
        {plannedRoute && plannedRoute.length > 1 && <path d={path(plannedRoute)} fill="none" stroke="#0b0b0b" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="5 7" />}
        {trace && trace.length > 1 && <path d={path(trace)} fill="none" stroke="#0b0b0b" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
        {points.map((p) => {
          const [x, y] = project([p.lat, p.lng]);
          return (
            <g key={p.id} transform={`translate(${x},${y})`} onClick={onSelect ? () => onSelect(p.id) : undefined} className={onSelect ? 'cursor-pointer' : undefined}>
              {p.kind === 'pickup' && <rect x="-11" y="-11" width="22" height="22" rx="4" fill="#0b0b0b" stroke="#fff" strokeWidth="2" />}
              {p.kind === 'pickup' && <text textAnchor="middle" dy="4" fontSize="11" fontWeight="600" fill="#fff">P</text>}
              {p.kind === 'dropoff' && <circle r="11" fill="#fff" stroke="#0b0b0b" strokeWidth="2" />}
              {p.kind === 'dropoff' && <text textAnchor="middle" dy="4" fontSize="11" fontWeight="600" fill="#0b0b0b">D</text>}
              {(p.kind === 'agent' || p.kind === 'me') && <circle r="13" fill="#0b8a0b" opacity="0.25" className="ops-ping-svg" />}
              {(p.kind === 'agent' || p.kind === 'me') && <circle r="8" fill="#0b0b0b" stroke="#fff" strokeWidth="2" />}
              {p.kind === 'agent-stale' && <circle r="8" fill="#a3a29c" stroke="#fff" strokeWidth="2" />}
              {p.selected && <circle r="16" fill="none" stroke="#0b0b0b" strokeWidth="2" />}
              {p.label && (
                <text y="-17" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0b0b0b" paintOrder="stroke" stroke="#f4f4f2" strokeWidth="3">
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ScreenReaderPoints points={points} />
      <MapLegend kinds={[...new Set(points.map((p) => p.kind))]} />
      <p className="absolute right-2 top-2 rounded bg-card/90 px-2 py-0.5 text-[10.5px] text-muted-foreground shadow-sm">Map tiles: set NEXT_PUBLIC_MAPBOX_TOKEN</p>
    </div>
  );
}

const KIND_LABEL: Record<MapPointKind, string> = {
  pickup: 'Pickup',
  dropoff: 'Drop-off',
  agent: 'Agent (live)',
  'agent-stale': 'Agent (stale location)',
  me: 'You',
};

function ScreenReaderPoints({ points }: { points: MapPoint[] }) {
  return (
    <ul className="sr-only">
      {points.map((p) => (
        <li key={p.id}>
          {KIND_LABEL[p.kind]}: {p.label ?? ''} ({p.lat.toFixed(4)}, {p.lng.toFixed(4)})
        </li>
      ))}
    </ul>
  );
}

function markerHtml(p: MapPoint): string {
  const ring = p.selected ? 'box-shadow:0 0 0 3px #fff,0 0 0 5px #0b0b0b;' : 'box-shadow:0 0 0 2px #fff;';
  switch (p.kind) {
    case 'pickup':
      return `<span style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;background:#0b0b0b;color:#fff;font:600 11px/1 Inter,sans-serif;border-radius:4px;${ring}">P</span>`;
    case 'dropoff':
      return `<span style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;background:#fff;color:#0b0b0b;border:2px solid #0b0b0b;font:600 11px/1 Inter,sans-serif;border-radius:999px;${ring}">D</span>`;
    case 'agent-stale':
      return `<span style="display:block;width:16px;height:16px;background:#a3a29c;border-radius:999px;${ring}"></span>`;
    default:
      return `<span style="position:relative;display:block;width:16px;height:16px"><span class="ops-ping" style="position:absolute;inset:0;border-radius:999px;background:#0b8a0b"></span><span style="position:relative;display:block;width:16px;height:16px;background:#0b0b0b;border-radius:999px;${ring}"></span></span>`;
  }
}

function MapLegend({ kinds }: { kinds: MapPointKind[] }) {
  if (!kinds.length) return null;
  return (
    <div className="pointer-events-none absolute bottom-2 left-2 z-[5] flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-card/95 px-2 py-1 text-[11px] text-muted-foreground shadow-sm">
      {kinds.map((k) => (
        <span key={k} className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className={cn(
              'inline-block size-2.5',
              k === 'pickup' && 'rounded-[2px] bg-foreground',
              k === 'dropoff' && 'rounded-full border-2 border-foreground bg-card',
              (k === 'agent' || k === 'me') && 'rounded-full bg-foreground',
              k === 'agent-stale' && 'rounded-full bg-muted-foreground/60',
            )}
          />
          {KIND_LABEL[k]}
        </span>
      ))}
    </div>
  );
}
