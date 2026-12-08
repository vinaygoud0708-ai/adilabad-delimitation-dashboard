import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import { BarChart3, Brush, Crosshair, Maximize2, Minimize2 } from 'lucide-react'
import type { PaintLevel, PaintState, PaintTool } from '../lib/paint'
import type { ExportLabel } from '../lib/paintExport'
import type { Aggregate } from '../lib/aggregate'
import type { BasemapMode, LayerVisibility, MixedTab, SelectionMode, Workspace } from '../types'
import { acById, acColors, acGeo, acTints, data, districtGeo, mandalById, mandalParts, mandalsGeo, partById, partsGeo, partsOn, regionBounds, villageById, villagesGeo } from '../lib/data'
import { cx, fmt, pct } from '../lib/format'

const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
type Bounds = [number, number, number, number]

interface Props {
  ws: Workspace
  wsIds: Set<string>
  clickTarget: 'mandal' | 'village'
  focusBounds: Bounds | null
  focusKey: string
  highlightMandal: string
  highlightAc: string
  layers: LayerVisibility
  basemap: BasemapMode
  onBasemap: (b: BasemapMode) => void
  onMandalClick: (id: string) => void
  onPartClick: (id: string) => void
  onVillageClick: (id: string) => void
  scopeKicker: string
  scopeName: string
  stats: Aggregate
  mode: SelectionMode
  onMode: (m: SelectionMode) => void
  mixedTab: MixedTab
  onMixedTab: (t: MixedTab) => void
  paint: PaintState
  paintOn: boolean
  paintTool: PaintTool
  paintLevel: PaintLevel
  onPaintStart: () => void
  onPaintKey: (key: string) => void
  onTogglePaint: () => void
  paintPanel: ReactNode
  paintLegend: ReactNode
  onMap?: (m: maplibregl.Map, labels: () => ExportLabel[]) => void
}

const acColorExpr = (prop: string, table: Record<string, string>, fallback = '#94a3b8'): ExpressionSpecification =>
  ['match', ['get', prop], ...Object.entries(table).flat(), fallback] as unknown as ExpressionSpecification

const OSM_LAYERS: Record<'highways' | 'roads' | 'forest' | 'rivers' | 'lakes', string[]> = {
  forest: ['osm-forest', 'osm-reserve'],
  lakes: ['osm-lakes', 'osm-lakes-line'],
  rivers: ['osm-river-area', 'osm-waterway', 'osm-waterway-label'],
  roads: ['osm-roads-casing', 'osm-roads', 'osm-road-label'],
  highways: ['osm-highway-casing', 'osm-highway', 'osm-highway-ref'],
}
const OSM_ORDER = [...OSM_LAYERS.forest, ...OSM_LAYERS.lakes, ...OSM_LAYERS.rivers, ...OSM_LAYERS.roads, ...OSM_LAYERS.highways]
const HIGHWAY = ['motorway', 'trunk', 'primary']
const ROAD = ['secondary', 'tertiary', 'minor']

function baseStyle(): StyleSpecification {
  const sources: StyleSpecification['sources'] = {
    light: {
      type: 'raster',
      tiles: ['a', 'b', 'c'].map((s) => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`),
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors © CARTO',
    },
    satellite: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 18,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    osm: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution: '© OpenMapTiles © OpenStreetMap contributors',
    },
  }
  const inList = (prop: string, list: string[]) => ['in', ['get', prop], ['literal', list]] as unknown as ExpressionSpecification
  const hidden = { visibility: 'none' as const }
  const layers: StyleSpecification['layers'] = [
    { id: 'bg', type: 'background', paint: { 'background-color': '#e6edf4' } },
    { id: 'light', type: 'raster', source: 'light' },
    { id: 'satellite', type: 'raster', source: 'satellite', layout: hidden, paint: { 'raster-contrast': 0.08, 'raster-saturation': 0.12, 'raster-resampling': 'linear' } },
    // OpenStreetMap overlays (OpenMapTiles schema)
    { id: 'osm-forest', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'], layout: hidden, paint: { 'fill-color': '#2f855a', 'fill-opacity': 0.38 } },
    { id: 'osm-reserve', type: 'line', source: 'osm', 'source-layer': 'park', layout: hidden, paint: { 'line-color': '#166534', 'line-width': 1.6, 'line-dasharray': [4, 2], 'line-opacity': 0.85 } },
    { id: 'osm-lakes', type: 'fill', source: 'osm', 'source-layer': 'water', filter: ['!=', ['get', 'class'], 'river'], layout: hidden, paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.6 } },
    { id: 'osm-lakes-line', type: 'line', source: 'osm', 'source-layer': 'water', filter: ['!=', ['get', 'class'], 'river'], layout: hidden, paint: { 'line-color': '#1d4ed8', 'line-width': 0.8 } },
    { id: 'osm-river-area', type: 'fill', source: 'osm', 'source-layer': 'water', filter: ['==', ['get', 'class'], 'river'], layout: hidden, paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.6 } },
    {
      id: 'osm-waterway', type: 'line', source: 'osm', 'source-layer': 'waterway', layout: { ...hidden, 'line-cap': 'round', 'line-join': 'round' },
      filter: inList('class', ['river', 'canal', 'stream']),
      paint: {
        'line-color': '#2563eb',
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, ['match', ['get', 'class'], 'river', 1.4, 0.4], 12, ['match', ['get', 'class'], 'river', 4, 'canal', 2.2, 1.1]] as unknown as ExpressionSpecification,
        'line-opacity': ['match', ['get', 'class'], 'stream', 0.7, 0.95] as unknown as ExpressionSpecification,
      },
    },
    { id: 'osm-roads-casing', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 9, filter: inList('class', ROAD), layout: { ...hidden, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#334155', 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 14, 6] } },
    { id: 'osm-roads', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 9, filter: inList('class', ROAD), layout: { ...hidden, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], 'secondary', '#fde68a', '#f8fafc'] as unknown as ExpressionSpecification, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 14, 4] } },
    { id: 'osm-highway-casing', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: inList('class', HIGHWAY), layout: { ...hidden, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7c2d12', 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.6, 10, 4, 14, 9] } },
    { id: 'osm-highway', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: inList('class', HIGHWAY), layout: { ...hidden, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], 'primary', '#fbbf24', '#f97316'] as unknown as ExpressionSpecification, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.9, 10, 2.6, 14, 6.5] } },
    {
      id: 'osm-waterway-label', type: 'symbol', source: 'osm', 'source-layer': 'waterway', minzoom: 9, filter: ['==', ['get', 'class'], 'river'],
      layout: { ...hidden, 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']] as unknown as ExpressionSpecification, 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'symbol-spacing': 400 },
      paint: { 'text-color': '#1e3a8a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    },
    {
      id: 'osm-road-label', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 12.5, filter: inList('class', ROAD),
      layout: { ...hidden, 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']] as unknown as ExpressionSpecification, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
      paint: { 'text-color': '#1f2937', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
    },
    {
      id: 'osm-highway-ref', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 7, filter: ['all', inList('class', HIGHWAY), ['has', 'ref']] as unknown as ExpressionSpecification,
      layout: { ...hidden, 'symbol-placement': 'line', 'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'symbol-spacing': 350 },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#9a3412', 'text-halo-width': 2.2 },
    },
  ]
  return { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources, layers }
}

// Official Google Map Tiles API (2D satellite). Needs a key restricted to this site with "Map Tiles API" enabled.
async function addGoogleSatellite(map: maplibregl.Map): Promise<boolean> {
  if (!GOOGLE_KEY) return false
  try {
    const r = await fetch(`https://tile.googleapis.com/v1/createSession?key=${GOOGLE_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapType: 'satellite', language: 'en-IN', region: 'IN', scale: 'scaleFactor2x', highDpi: true }),
    })
    if (!r.ok) throw new Error(`createSession ${r.status}`)
    const { session } = (await r.json()) as { session: string }
    map.addSource('google', {
      type: 'raster',
      tiles: [`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${GOOGLE_KEY}`],
      tileSize: 256,
      maxzoom: 21,
      attribution: 'Imagery © Google',
    })
    map.addLayer({ id: 'google', type: 'raster', source: 'google', layout: { visibility: 'none' } }, 'satellite')
    return true
  } catch (e) {
    // Fallback for keys without Map Tiles API: the classic satellite tile endpoint
    console.warn('Google Map Tiles session unavailable, using classic tiles', e)
    map.addSource('google', {
      type: 'raster',
      tiles: [0, 1, 2, 3].map((n) => `https://mt${n}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2&key=${GOOGLE_KEY}`),
      tileSize: 256,
      maxzoom: 20,
      attribution: 'Imagery © Google',
    })
    map.addLayer({ id: 'google', type: 'raster', source: 'google', layout: { visibility: 'none' } }, 'satellite')
    return true
  }
}

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const [ready, setReady] = useState(false)
  const [googleOk, setGoogleOk] = useState(false)
  const [full, setFull] = useState(false)
  const [hover, setHover] = useState<{ x: number; y: number; html: { kicker: string; title: string; lines: string[]; status?: string } } | null>(null)
  const markers = useRef<{ ac: maplibregl.Marker[]; mandal: maplibregl.Marker[] }>({ ac: [], mandal: [] })
  const prevState = useRef<{ v: Map<string, string>; m: Set<string> }>({ v: new Map(), m: new Set() })
  const propsRef = useRef(p)
  propsRef.current = p
  const endStrokeRef = useRef<() => void>(() => undefined)
  const paintPrev = useRef<Record<string, Map<string, string>>>({ district: new Map(), acs: new Map(), mandals: new Map(), villages: new Map() })

  // init
  useEffect(() => {
    const map = new maplibregl.Map({
      container: box.current!,
      style: baseStyle(),
      bounds: regionBounds,
      fitBoundsOptions: { padding: 30 },
      attributionControl: { compact: true },
      maxZoom: 18,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    mapRef.current = map
    // visible HTML labels, so the PNG export can draw them
    p.onMap?.(map, () => [...markers.current.ac, ...markers.current.mandal]
      .filter((mk) => mk.getElement().style.display !== 'none')
      .map((mk) => ({ at: mk.getLngLat().toArray() as [number, number], text: mk.getElement().textContent ?? '', bold: mk.getElement().classList.contains('map-label--ac') })))
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    map.on('load', () => {
      map.addSource('mandals', { type: 'geojson', data: mandalsGeo, promoteId: 'id' })
      map.addSource('villages', { type: 'geojson', data: villagesGeo, promoteId: 'id' })
      map.addSource('acs', { type: 'geojson', data: acGeo, promoteId: 'id' })
      map.addSource('district', { type: 'geojson', data: districtGeo, promoteId: 'name' })
      map.addSource('parts', { type: 'geojson', data: partsGeo, promoteId: 'id' })
      map.addLayer({
        id: 'mandal-fill', type: 'fill', source: 'mandals',
        paint: {
          'fill-color': acColorExpr('a', acTints),
          'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.12, ['boolean', ['feature-state', 'hl'], false], 0.5, 0.32],
        },
      })
      map.addLayer({
        id: 'village-fill', type: 'fill', source: 'villages',
        paint: {
          'fill-color': ['match', ['coalesce', ['feature-state', 'st'], 'none'], 'ws', '#d6a93b', 'add', '#e7bf5a', 'ex', '#64748b', 'rgba(0,0,0,0)'] as unknown as ExpressionSpecification,
          'fill-opacity': ['match', ['coalesce', ['feature-state', 'st'], 'none'], 'ws', 0.55, 'add', 0.7, 'ex', 0.35, 0] as unknown as ExpressionSpecification,
        },
      })
      map.addLayer({
        id: 'village-line', type: 'line', source: 'villages', minzoom: 8.2,
        paint: { 'line-color': '#334155', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 8.2, 0.12, 11, 0.45], 'line-width': 0.5 },
      })
      map.addLayer({ id: 'village-hover', type: 'line', source: 'villages', paint: { 'line-color': '#0b1220', 'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2, 0] } })
      map.addLayer({ id: 'mandal-line', type: 'line', source: 'mandals', paint: { 'line-color': '#1e293b', 'line-width': 2.6, 'line-opacity': 0.55 } })
      map.addLayer({ id: 'part-fill', type: 'fill', source: 'parts', paint: { 'fill-color': '#000000', 'fill-opacity': 0 } })
      map.addLayer({ id: 'part-sel', type: 'line', source: 'parts', paint: { 'line-color': '#b8860b', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3.6, 0] } })
      map.addLayer({ id: 'mandal-sel', type: 'line', source: 'mandals', paint: { 'line-color': '#b8860b', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3.6, 0] } })
      map.addLayer({ id: 'ac-line', type: 'line', source: 'acs', paint: { 'line-color': acColorExpr('id', acColors), 'line-width': ['case', ['boolean', ['feature-state', 'hl'], false], 4.5, 2.6], 'line-dasharray': [3, 1.5] } })
      map.addLayer({ id: 'district-line', type: 'line', source: 'district', paint: { 'line-color': '#0b1220', 'line-width': 3.2 } })
      // paint mode: invisible hit layers for whole ACs / districts, then colour layers (finer on top)
      map.addLayer({ id: 'ac-fill', type: 'fill', source: 'acs', paint: { 'fill-color': '#000000', 'fill-opacity': 0 } }, 'mandal-line')
      map.addLayer({ id: 'district-fill', type: 'fill', source: 'district', paint: { 'fill-color': '#000000', 'fill-opacity': 0 } }, 'mandal-line')
      const hasPaint = ['to-boolean', ['coalesce', ['feature-state', 'pc'], '']] as unknown as ExpressionSpecification
      const paintColor = ['coalesce', ['feature-state', 'pc'], '#000000'] as unknown as ExpressionSpecification
      for (const [lvl, src] of [['district', 'district'], ['ac', 'acs'], ['mandal', 'mandals'], ['village', 'villages']] as const) {
        map.addLayer({ id: `paint-${lvl}`, type: 'fill', source: src, paint: { 'fill-color': paintColor, 'fill-opacity': ['case', hasPaint, 0.7, 0] as unknown as ExpressionSpecification } }, 'mandal-line')
      }
      for (const [lvl, src] of [['district', 'district'], ['ac', 'acs'], ['mandal', 'mandals'], ['village', 'villages']] as const) {
        map.addLayer({ id: `paint-${lvl}-line`, type: 'line', source: src, paint: { 'line-color': paintColor, 'line-width': ['case', hasPaint, 1.6, 0] as unknown as ExpressionSpecification } }, 'mandal-line')
      }
      // overlays sit above the tinted fills but below boundary lines
      for (const id of OSM_ORDER) map.moveLayer(id, 'village-line')
      addGoogleSatellite(map).then((ok) => {
        setGoogleOk(ok)
        if (ok && propsRef.current.basemap === 'google') map.setLayoutProperty('google', 'visibility', 'visible')
      })

      // labels as HTML markers (raster basemaps carry no glyphs)
      for (const c of data.constituencies) {
        const el = document.createElement('div')
        el.className = 'map-label map-label--ac'
        el.innerHTML = `<span class="map-label__dot" style="background:${acColors[c.id]}"></span>${c.name}`
        markers.current.ac.push(new maplibregl.Marker({ element: el }).setLngLat(c.labelPoint).addTo(map))
      }
      for (const [mid, parts] of mandalParts) {
        const m = mandalById.get(mid)!
        for (const part of parts) {
          const el = document.createElement('div')
          el.className = 'map-label map-label--mandal'
          el.dataset.id = part.id
          el.textContent = `${m.name} ${part.id.slice(-1)}`
          markers.current.mandal.push(new maplibregl.Marker({ element: el }).setLngLat(part.labelPoint).addTo(map))
        }
      }
      for (const m of data.mandals) {
        if (!m.labelPoint || mandalParts.has(m.id)) continue
        const el = document.createElement('div')
        el.className = 'map-label map-label--mandal'
        el.dataset.id = m.id
        el.textContent = m.name
        markers.current.mandal.push(new maplibregl.Marker({ element: el }).setLngLat(m.labelPoint).addTo(map))
      }
      const zoomLabels = () => {
        const z = map.getZoom()
        for (const mk of markers.current.mandal) mk.getElement().style.display = z >= 8.3 && propsRef.current.layers.labels ? '' : 'none'
        for (const mk of markers.current.ac) mk.getElement().style.display = z < 9.6 && propsRef.current.layers.labels ? '' : 'none'
      }
      map.on('zoom', zoomLabels)
      zoomLabels()

      let hovered: string | null = null
      // ---- paint brush
      const PAINT_LAYER = { district: 'district-fill', pc: 'ac-fill', ac: 'ac-fill', mandal: 'mandal-fill', village: 'village-fill' } as const
      const paintKeyAt = (pt: maplibregl.PointLike): { key: string; name: string } | null => {
        const t = propsRef.current.paintLevel
        const f = map.queryRenderedFeatures(pt, { layers: [PAINT_LAYER[t]] })[0]
        if (!f) return null
        if (t === 'district') { const n = String(f.properties.name); return { key: `d:${n}`, name: `${n} district` } }
        const id = String(f.properties.id)
        if (t === 'pc') { const pc = acById.get(id)?.parliamentConstituency; return pc ? { key: `pc:${pc}`, name: `${pc} PC (ACs in this region)` } : null }
        if (t === 'ac') return { key: `ac:${id}`, name: acById.get(id)?.name ?? id }
        if (t === 'mandal') return { key: `m:${id}`, name: `${mandalById.get(id)?.name ?? id} mandal` }
        return { key: `v:${id}`, name: villageById.get(id)?.name ?? id }
      }
      let painting = false
      let stroke = new Set<string>()
      const paintAt = (pt: maplibregl.PointLike) => {
        const hit = paintKeyAt(pt)
        if (!hit || stroke.has(hit.key)) return
        stroke.add(hit.key)
        propsRef.current.onPaintKey(hit.key)
      }
      const startStroke = (pt: maplibregl.PointLike) => {
        painting = true
        stroke = new Set()
        propsRef.current.onPaintStart()
        paintAt(pt)
      }
      map.on('mousedown', (e) => {
        const pr = propsRef.current
        if (pr.paintOn && pr.paintTool !== 'pan' && e.originalEvent.button === 0) startStroke(e.point)
      })
      map.on('touchstart', (e) => {
        const pr = propsRef.current
        if (pr.paintOn && pr.paintTool !== 'pan' && e.points.length === 1) startStroke(e.point)
      })
      map.on('touchmove', (e) => { if (painting) paintAt(e.point) })
      const endStroke = () => { painting = false }
      window.addEventListener('mouseup', endStroke)
      endStrokeRef.current = endStroke
      map.on('touchend', endStroke)
      map.on('mousemove', (e) => {
        const pu = propsRef.current
        if (pu.paintOn) {
          if (hovered) { map.setFeatureState({ source: 'villages', id: hovered }, { hover: false }); hovered = null }
          if (pu.paintTool === 'pan') { setHover(null); map.getCanvas().style.cursor = ''; return }
          if (painting) paintAt(e.point)
          const hit = paintKeyAt(e.point)
          map.getCanvas().style.cursor = hit ? 'crosshair' : ''
          if (!hit) { setHover(null); return }
          const g = pu.paint.groups.find((x) => x.id === pu.paint.active)
          setHover({ x: e.point.x, y: e.point.y, html: { kicker: pu.paintTool === 'eraser' ? 'Eraser' : `Paint · ${g?.name ?? ''}`, title: hit.name, lines: [], status: pu.paintTool === 'eraser' ? 'Click or drag to remove paint' : 'Click or drag to paint' } })
          return
        }
        const f = map.queryRenderedFeatures(e.point, { layers: ['village-fill', 'part-fill', 'mandal-fill'] })
        const vf = f.find((x) => x.layer.id === 'village-fill')
        const mf = f.find((x) => x.layer.id === 'mandal-fill')
        const pf = f.find((x) => x.layer.id === 'part-fill')
        const pr = propsRef.current
        if (hovered) map.setFeatureState({ source: 'villages', id: hovered }, { hover: false })
        hovered = null
        if (!vf && !mf) { setHover(null); map.getCanvas().style.cursor = ''; return }
        map.getCanvas().style.cursor = 'pointer'
        if (pr.clickTarget === 'village' && vf) {
          const v = villageById.get(String(vf.properties.id))
          if (!v) return
          hovered = v.id
          map.setFeatureState({ source: 'villages', id: v.id }, { hover: true })
          const viaM = pr.ws.mandals.includes(v.mandalId)
          const status = viaM ? (pr.ws.excluded.includes(v.id) ? 'Excluded from workspace · click to add back' : 'In workspace · click to exclude')
            : pr.ws.extra.includes(v.id) ? 'Added to workspace · click to remove' : 'Click to add to workspace'
          const lines = [
            `${v.areaType} · ${v.mandalName} mandal · ${v.acName}`,
            v.population ? `Population ${fmt(v.population)} · SC ${pct((v.sc / v.population) * 100)} · ST ${pct((v.st / v.population) * 100)}` : 'Un-inhabited (Census 2011)',
          ]
          if (v.casteProfile) {
            const r = v.casteProfile.religion
            const tot = v.casteProfile.records || 1
            lines.push(`Roll: Hindu ${pct((r.hindu / tot) * 100)} · Muslim ${pct((r.muslim / tot) * 100)} · ${fmt(v.casteProfile.records)} electors`)
          }
          setHover({ x: e.point.x, y: e.point.y, html: { kicker: 'Village', title: v.name, lines, status } })
        } else if (pf && pr.clickTarget === 'mandal') {
          const part = partById.get(String(pf.properties.id))!
          const m = mandalById.get(part.mandalId)!
          const idx = mandalParts.get(m.id)!.findIndex((x) => x.id === part.id)
          const on = partsOn(pr.ws, m.id)?.[idx] ?? false
          setHover({ x: e.point.x, y: e.point.y, html: {
            kicker: 'Mandal part · map selection only', title: `${m.name} ${part.label}`,
            lines: [`${m.district} · ${part.villageIds.length} of ${m.villageCount} villages`, `Population ${fmt(part.population)} of ${fmt(m.population)} in the mandal`],
            status: on ? 'Selected · click to remove this part' : 'Click to select this part',
          } })
        } else if (mf) {
          const m = mandalById.get(String(mf.properties.id))
          if (!m) return
          const on = pr.ws.mandals.includes(m.id)
          const lines = [
            `${m.district} · ${m.acIds.map((a) => data.constituencies.find((c) => c.id === a)!.name).join(' + ')}`,
            `Population ${fmt(m.population)} · SC ${pct(m.scPct)} · ST ${pct(m.stPct)}`,
            `Muslim ${m.muslim === null ? 'unavailable at this level' : pct(m.muslimPct)} · Urban ${pct(m.urbanPct)}`,
          ]
          setHover({ x: e.point.x, y: e.point.y, html: { kicker: m.split ? 'Mandal · split across ACs' : 'Mandal', title: m.name, lines, status: pr.clickTarget === 'mandal' ? (on ? 'Selected · click to remove' : 'Click to select whole mandal') : undefined } })
        }
      })
      map.on('mouseout', () => setHover(null))
      map.on('click', (e) => {
        const pr = propsRef.current
        if (pr.paintOn) return
        if (pr.clickTarget === 'mandal') {
          const pf = map.queryRenderedFeatures(e.point, { layers: ['part-fill'] })
          if (pf.length) { pr.onPartClick(String(pf[0].properties.id)); return }
        }
        const f = map.queryRenderedFeatures(e.point, { layers: pr.clickTarget === 'village' ? ['village-fill'] : ['mandal-fill'] })
        if (!f.length) return
        const id = String(f[0].properties.id)
        if (pr.clickTarget === 'village') pr.onVillageClick(id)
        else pr.onMandalClick(id)
      })
      map.resize()
      map.fitBounds(regionBounds, { padding: 30, duration: 0 })
      setReady(true)
    })
    return () => { window.removeEventListener('mouseup', endStrokeRef.current); map.remove() }
  }, [])

  // paint: feature-state colours per level
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const color = new Map(p.paint.groups.map((g) => [g.id, g.hidden ? '' : g.color]))
    const next: Record<string, Map<string, string>> = { district: new Map(), acs: new Map(), mandals: new Map(), villages: new Map() }
    for (const [k, g] of Object.entries(p.paint.paints)) {
      const i = k.indexOf(':')
      const t = k.slice(0, i)
      const id = k.slice(i + 1)
      const c = color.get(g) ?? ''
      if (t === 'd') next.district.set(id, c)
      else if (t === 'ac') next.acs.set(id, c)
      else if (t === 'm') next.mandals.set(id, c)
      else if (t === 'v') next.villages.set(id, c)
    }
    for (const src of Object.keys(next)) {
      const prev = paintPrev.current[src]
      for (const id of prev.keys()) if (!next[src].has(id)) map.setFeatureState({ source: src, id }, { pc: null })
      for (const [id, c] of next[src]) if (prev.get(id) !== c) map.setFeatureState({ source: src, id }, { pc: c || null })
    }
    paintPrev.current = next
  }, [p.paint.paints, p.paint.groups, ready])

  // paint: presentation style
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const st = p.paint.style
    const hasPaint = ['to-boolean', ['coalesce', ['feature-state', 'pc'], '']]
    for (const lvl of ['district', 'ac', 'mandal', 'village']) {
      map.setPaintProperty(`paint-${lvl}`, 'fill-opacity', ['case', hasPaint, st.opacity, 0] as unknown as ExpressionSpecification)
      map.setPaintProperty(`paint-${lvl}-line`, 'line-width', ['case', hasPaint, st.borders ? st.borderWidth : 0, 0] as unknown as ExpressionSpecification)
    }
  }, [p.paint.style, ready])

  // paint: brush disables map dragging
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    if (p.paintOn && p.paintTool !== 'pan') { map.dragPan.disable(); map.touchZoomRotate.disable() } else { map.dragPan.enable(); map.touchZoomRotate.enable() }
  }, [p.paintOn, p.paintTool, ready])

  // feature states for selection
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const next = new Map<string, string>()
    const sel = new Set(p.ws.mandals)
    const ex = new Set(p.ws.excluded)
    // villages of a whole part left out are not shown as "excluded"
    const partOff = new Set<string>()
    const partSel = new Set<string>()
    const wholeSel = new Set(sel)
    for (const [mid, parts] of mandalParts) {
      const on = partsOn(p.ws, mid)
      if (!on || on.every(Boolean)) continue
      wholeSel.delete(mid)
      parts.forEach((pt, i) => (on[i] ? partSel.add(pt.id) : pt.villageIds.forEach((v) => partOff.add(v))))
    }
    for (const id of p.wsIds) next.set(id, sel.has(villageById.get(id)!.mandalId) ? 'ws' : 'add')
    for (const id of ex) if (sel.has(villageById.get(id)?.mandalId ?? '') && !partOff.has(id)) next.set(id, 'ex')
    const prev = prevState.current.v
    for (const id of prev.keys()) if (!next.has(id)) map.setFeatureState({ source: 'villages', id }, { st: 'none' })
    for (const [id, s] of next) if (prev.get(id) !== s) map.setFeatureState({ source: 'villages', id }, { st: s })
    prevState.current.v = next
    for (const id of prevState.current.m) if (!wholeSel.has(id)) map.setFeatureState({ source: 'mandals', id }, { sel: false })
    for (const id of wholeSel) map.setFeatureState({ source: 'mandals', id }, { sel: true })
    prevState.current.m = wholeSel
    for (const pt of partById.values()) map.setFeatureState({ source: 'parts', id: pt.id }, { sel: partSel.has(pt.id) || wholeSel.has(pt.mandalId) })
    for (const mk of markers.current.mandal) {
      const id = mk.getElement().dataset.id ?? ''
      mk.getElement().classList.toggle('map-label--selected', wholeSel.has(id) || partSel.has(id) || wholeSel.has(partById.get(id)?.mandalId ?? ''))
    }
  }, [p.ws, p.wsIds, ready])

  // highlight from filters
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const m of data.mandals) map.setFeatureState({ source: 'mandals', id: m.id }, { hl: m.id === p.highlightMandal })
    for (const c of data.constituencies) map.setFeatureState({ source: 'acs', id: c.id }, { hl: c.id === p.highlightAc })
  }, [p.highlightMandal, p.highlightAc, ready])

  // layer visibility
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const vis = (on: boolean) => (on ? 'visible' : 'none')
    map.setLayoutProperty('mandal-fill', 'visibility', vis(p.layers.mandals))
    map.setLayoutProperty('mandal-line', 'visibility', vis(p.layers.mandals))
    map.setLayoutProperty('village-line', 'visibility', vis(p.layers.villages))
    map.setLayoutProperty('ac-line', 'visibility', vis(p.layers.acBorders && !p.paint.style.hideAcLines))
    map.setLayoutProperty('district-line', 'visibility', vis(p.layers.districtBoundary))
    for (const [k, ids] of Object.entries(OSM_LAYERS)) for (const id of ids) map.setLayoutProperty(id, 'visibility', vis(p.layers[k as keyof typeof OSM_LAYERS]))
    map.fire('zoom')
  }, [p.layers, p.paint.style.hideAcLines, ready])

  // basemap
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setLayoutProperty('light', 'visibility', p.basemap === 'light' ? 'visible' : 'none')
    map.setLayoutProperty('satellite', 'visibility', p.basemap === 'satellite' ? 'visible' : 'none')
    if (map.getLayer('google')) map.setLayoutProperty('google', 'visibility', p.basemap === 'google' ? 'visible' : 'none')
    // keep imagery clear: lighter tints and white boundary lines over satellite
    const sat = p.basemap !== 'light'
    // plain background while painting: tints go transparent but stay clickable
    const plain = p.paint.style.plainBase && (p.paintOn || Object.keys(p.paint.paints).length > 0)
    map.setPaintProperty('mandal-fill', 'fill-opacity', plain ? 0 : ['case', ['boolean', ['feature-state', 'sel'], false], sat ? 0.04 : 0.12, ['boolean', ['feature-state', 'hl'], false], sat ? 0.3 : 0.5, sat ? 0.1 : 0.32])
    map.setPaintProperty('mandal-line', 'line-color', sat ? '#ffffff' : '#1e293b')
    map.setPaintProperty('mandal-line', 'line-opacity', sat ? 0.8 : 0.55)
    map.setPaintProperty('village-line', 'line-color', sat ? '#f8fafc' : '#334155')
    map.setPaintProperty('district-line', 'line-color', sat ? '#fde047' : '#0b1220')
  }, [p.basemap, ready, googleOk, p.paint.style.plainBase, p.paintOn, p.paint.paints])

  // focus on filter change
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.fitBounds(p.focusBounds ?? regionBounds, { padding: 40, duration: 700 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusKey, ready])

  const fitSelection = () => {
    const map = mapRef.current
    if (!map) return
    let b: Bounds | null = null
    for (const id of p.wsIds) {
      const v = villageById.get(id)
      if (!v?.bbox) continue
      b = b ? [Math.min(b[0], v.bbox[0]), Math.min(b[1], v.bbox[1]), Math.max(b[2], v.bbox[2]), Math.max(b[3], v.bbox[3])] : [...v.bbox]
    }
    const w = box.current?.clientWidth ?? 1200
    const padding = full && showStats ? { top: 70, bottom: 40, left: 40, right: Math.min(400, w * 0.42) + 30 } : 50
    map.fitBounds(b ?? p.focusBounds ?? regionBounds, { padding, duration: 700 })
  }

  const shell = useRef<HTMLDivElement>(null)
  const [showStats, setShowStats] = useState(true)
  const toggleFull = () => {
    const el = shell.current
    if (!full) {
      setFull(true)
      el?.requestFullscreen?.().catch(() => undefined)
    } else {
      setFull(false)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
    }
  }
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setFull(false) }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const t = setTimeout(() => {
      map.resize()
      if (full) fitSelection()
    }, 150)
    document.body.style.overflow = full ? 'hidden' : ''
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) setFull(false) }
    window.addEventListener('keydown', onKey)
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full, showStats])

  const btn = 'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition'
  return (
    <div ref={shell} className={cx('overflow-hidden border border-ink-100 bg-white shadow-card', full ? 'fixed inset-0 z-[60] h-screen w-screen rounded-none' : 'relative h-[560px] rounded-2xl xl:sticky xl:top-4 xl:h-[calc(100vh-2rem)] xl:max-h-[920px]')}>
      <div ref={box} className="absolute inset-0" />
      <div className="pointer-events-none absolute left-3 top-3 flex max-w-[70%] flex-col gap-2">
        <div className="pointer-events-auto rounded-xl bg-white/95 px-3 py-2 shadow-lift ring-1 ring-ink-100 backdrop-blur">
          <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-400">{p.scopeKicker}</p>
          <p className="font-display text-[14px] font-extrabold text-ink-950">{p.scopeName}</p>
          <p className="text-[11px] text-ink-500">{p.paintOn ? (p.paintTool === 'pan' ? 'Paint mode · moving the map' : `Paint mode · ${p.paintTool === 'eraser' ? 'erasing' : 'painting'} ${({ mandal: 'mandals', village: 'villages', ac: 'ACs', pc: 'PCs', district: 'districts' } as const)[p.paintLevel]}`) : null}{p.paintOn ? null : <>Click {p.clickTarget === 'village' ? 'villages' : 'mandals'} to {p.clickTarget === 'village' ? 'add, exclude or remove' : 'select or remove'}</>}</p>
        </div>
        <div className="pointer-events-auto flex gap-1 rounded-xl bg-white/95 p-1 shadow-lift ring-1 ring-ink-100">
          {(['light', 'satellite', ...(googleOk ? ['google'] : [])] as BasemapMode[]).map((b) => (
            <button key={b} onClick={() => p.onBasemap(b)} className={cx(btn, p.basemap === b ? 'bg-ink-900 text-white' : 'text-ink-600 hover:bg-ink-100')}>
              {b === 'light' ? 'Light' : b === 'satellite' ? 'Satellite' : 'Google Satellite'}
            </button>
          ))}
        </div>
      </div>
      <div className={cx('absolute bottom-10 flex flex-col gap-2', full && showStats ? 'left-3 items-start' : 'right-3 items-end', p.paintOn || (full && p.paint.style.legend === 'bl' && Object.keys(p.paint.paints).length) ? 'hidden' : '')}>
        <div className="rounded-xl bg-white/55 p-2 shadow-lift ring-1 ring-white/60 backdrop-blur-md">
          <p className="mb-1.5 px-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-700">Selection granularity</p>
          <div className="flex gap-1">
            {([['mandal', 'Mandal', 'Pick whole mandals only'], ['village', 'Village', 'Pick individual villages only'], ['mixed', 'Mixed', 'Whole mandals plus extra villages']] as const).map(([v, l, t]) => (
              <button key={v} title={t} onClick={() => p.onMode(v)} className={cx('rounded-lg px-3 py-1.5 text-[12px] font-bold transition', p.mode === v ? 'bg-ink-900 text-white shadow' : 'bg-white/60 text-ink-800 hover:bg-white/90')}>{l}</button>
            ))}
          </div>
          {p.mode === 'mixed' ? (
            <div className="mt-1 flex gap-1">
              {([['mandals', `Whole mandals (${p.ws.mandals.length})`], ['villages', `Add villages (${p.ws.extra.length})`]] as const).map(([v, l]) => (
                <button key={v} onClick={() => p.onMixedTab(v)} className={cx('rounded-md px-2 py-1 text-[11px] font-semibold transition', p.mixedTab === v ? 'bg-gold-500 text-ink-950' : 'bg-white/50 text-ink-800 hover:bg-white/90')}>{l}</button>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex gap-3 border-t border-ink-900/10 px-1 pt-1.5 text-[10.5px] font-medium text-ink-800">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-gold-500/70" />Workspace</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-slate-500/50" />Excluded</span>
          </div>
        </div>
      </div>
      <div className="absolute right-12 top-3 flex gap-1.5">
        <button onClick={p.onTogglePaint} data-testid="paint-toggle" className={cx(btn, 'shadow-lift ring-1', p.paintOn ? 'bg-gold-500 text-ink-950 ring-gold-500' : 'bg-white/95 text-ink-700 ring-ink-100 hover:bg-white')}>
          <Brush className="h-3.5 w-3.5" /> {p.paintOn ? 'Painting' : 'Paint'}
        </button>
        <button onClick={fitSelection} className={cx(btn, 'bg-white/95 text-ink-700 shadow-lift ring-1 ring-ink-100 hover:bg-white')}>
          <Crosshair className="h-3.5 w-3.5" /> Fit to selection
        </button>
        {full ? (
          <button onClick={() => setShowStats((v) => !v)} className={cx(btn, 'bg-white/95 text-ink-700 shadow-lift ring-1 ring-ink-100 hover:bg-white')}>
            <BarChart3 className="h-3.5 w-3.5" /> {showStats ? 'Hide figures' : 'Show figures'}
          </button>
        ) : null}
        <button onClick={toggleFull} className={cx(btn, 'bg-ink-900 text-white shadow-lift hover:bg-ink-800')}>
          {full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />} {full ? 'Exit full screen' : 'Full screen'}
        </button>
      </div>
      {p.paintLegend}
      {p.paintOn ? <div className="pointer-events-none absolute bottom-10 right-3 top-14 z-[11] flex">{p.paintPanel}</div> : null}
      {full && showStats && !p.paintOn ? <StatsOverlay a={p.stats} kicker={p.scopeKicker} name={p.scopeName} /> : null}
      {hover ? (
        <div className="pointer-events-none absolute z-10 w-[260px] rounded-xl bg-ink-950/95 px-3 py-2.5 text-white shadow-lift" style={{ left: Math.min(hover.x + 14, (box.current?.clientWidth ?? 600) - 270), top: Math.max(hover.y - 10, 8) }}>
          <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-gold-300">{hover.html.kicker}</p>
          <p className="font-display text-[14px] font-bold">{hover.html.title}</p>
          {hover.html.lines.map((l) => (
            <p key={l} className="mt-0.5 text-[11px] leading-4 text-ink-200">{l}</p>
          ))}
          {hover.html.status ? <p className="mt-1.5 border-t border-white/10 pt-1.5 text-[11px] font-semibold text-gold-300">{hover.html.status}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

function StatsOverlay({ a, kicker, name }: { a: Aggregate; kicker: string; name: string }) {
  const rows: Array<{ label: string; value: string; pct?: string; note?: string; color: string }> = [
    { label: 'Scheduled Castes', value: fmt(a.sc), pct: pct(a.scPct), color: '#60a5fa' },
    { label: 'Scheduled Tribes', value: fmt(a.st), pct: pct(a.stPct), color: '#34d399' },
    { label: 'Urban population', value: fmt(a.urban), pct: pct(a.urbanPct), color: '#c4b5fd' },
  ]
  const rollMuslim = a.caste && a.caste.records > 0 ? (a.caste.religion.muslim / a.caste.records) * 100 : null
  rows.push(
    a.muslim !== null
      ? { label: 'Muslims', value: fmt(a.muslim), pct: pct(a.muslimPct ?? 0), color: '#4ade80' }
      : { label: 'Muslims', value: 'Not available', note: rollMuslim !== null ? `Census gives Muslims only by whole tahsil. Voter roll: ${pct(rollMuslim)} of electors` : 'Census gives Muslims only by whole tahsil', color: '#4ade80' },
  )
  return (
    <div className="pointer-events-none absolute bottom-8 right-3 top-16 z-10 flex w-[min(380px,42vw)] flex-col justify-center">
      <div className="pointer-events-auto rounded-2xl bg-ink-950/60 p-5 text-white shadow-2xl ring-1 ring-white/15 backdrop-blur-md">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-gold-300">{kicker}</p>
        <p className="mt-0.5 font-display text-[22px] font-extrabold leading-tight [text-shadow:0_1px_3px_rgba(0,0,0,.6)]">{name}</p>
        <p className="mt-1 text-[12px] text-white/70">{fmt(a.ids.length)} villages · {a.mandalIds.length} mandal{a.mandalIds.length === 1 ? '' : 's'} · Census 2011</p>
        <div className="mt-4 border-t border-white/15 pt-4">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/70">Total population</p>
          <p className="font-display text-[40px] font-extrabold leading-none tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,.55)]">{fmt(a.population)}</p>
        </div>
        <div className="mt-4 space-y-3">
          {rows.map((r) => (
            <div key={r.label} className="border-t border-white/10 pt-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex items-center gap-2 text-[14px] font-semibold text-white/90"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: r.color }} />{r.label}</span>
                {r.pct ? <span className="font-display text-[22px] font-extrabold tabular-nums" style={{ color: r.color }}>{r.pct}</span> : null}
              </div>
              <p className={cx('font-display font-bold tabular-nums [text-shadow:0_1px_4px_rgba(0,0,0,.5)]', r.pct ? 'text-[24px]' : 'text-[18px] text-white/80')}>{r.value}</p>
              {r.note ? <p className="text-[11.5px] leading-4 text-white/65">{r.note}</p> : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
