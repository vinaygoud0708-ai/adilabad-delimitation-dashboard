import type { FeatureCollection } from 'geojson'
import rawData from '../data/data.json'
import rawIssues from '../data/issues.json'
import rawVillagesGeo from '../data/villages.geojson?raw'
import rawMandalsGeo from '../data/mandals.geojson?raw'
import rawAcGeo from '../data/constituencies.geojson?raw'
import rawDistrictGeo from '../data/districts.geojson?raw'
import rawParts from '../data/mandal-parts.json'
import type { Constituency, DataIssue, Dataset, Mandal, Village, Workspace } from '../types'

export const data = rawData as unknown as Dataset
export const issues = rawIssues as unknown as DataIssue[]

export const villagesGeo = JSON.parse(rawVillagesGeo) as FeatureCollection
export const mandalsGeo = JSON.parse(rawMandalsGeo) as FeatureCollection
export const acGeo = JSON.parse(rawAcGeo) as FeatureCollection
export const districtGeo = JSON.parse(rawDistrictGeo) as FeatureCollection

export const villageById = new Map<string, Village>(data.villages.map((v) => [v.id, v]))
export const mandalById = new Map<string, Mandal>(data.mandals.map((m) => [m.id, m]))
export const acById = new Map<string, Constituency>(data.constituencies.map((c) => [c.id, c]))
export const villagesByMandal = new Map<string, Village[]>()
for (const v of data.villages) {
  const list = villagesByMandal.get(v.mandalId) ?? []
  list.push(v)
  villagesByMandal.set(v.mandalId, list)
}
for (const list of villagesByMandal.values()) list.sort((a, b) => a.name.localeCompare(b.name))

/** Map-only pieces of mandals that are split in two on the ground (e.g. Nirmal Rural around Nirmal town). Mandal list and totals are unchanged. */
export interface MandalPart {
  id: string
  mandalId: string
  label: string
  villageIds: string[]
  population: number
  labelPoint: [number, number]
  bbox: [number, number, number, number]
}
const partsRaw = rawParts as unknown as Record<string, Array<MandalPart & { geometry: GeoJSON.Polygon }>>
export const mandalParts = new Map<string, MandalPart[]>(Object.entries(partsRaw).map(([k, v]) => [k, v.map(({ geometry: _g, ...rest }) => rest)]))
export const partById = new Map<string, MandalPart>([...mandalParts.values()].flat().map((p) => [p.id, p]))
export const partsGeo: FeatureCollection = {
  type: 'FeatureCollection',
  features: Object.values(partsRaw).flat().map((p) => ({ type: 'Feature', properties: { id: p.id, m: p.mandalId }, geometry: p.geometry })),
}
/** Which parts of a split mandal are in the workspace (selected mandal minus fully excluded parts). */
export function partsOn(ws: Workspace, mandalId: string): boolean[] | null {
  const parts = mandalParts.get(mandalId)
  if (!parts || !ws.mandals.includes(mandalId)) return null
  const ex = new Set(ws.excluded)
  return parts.map((p) => !p.villageIds.every((id) => ex.has(id)))
}
/** Display name of a selected mandal, naming the part when only one part is in. */
export function wsMandalName(ws: Workspace, mandalId: string): string {
  const m = mandalById.get(mandalId)!
  const on = partsOn(ws, mandalId)
  if (on && on.filter(Boolean).length === 1) return `${m.name} ${mandalParts.get(mandalId)![on.indexOf(true)].label}`
  return m.name
}

export const acColors: Record<string, string> = {
  sirpur: '#2563eb',
  'chennur-sc': '#c2410c',
  'bellampalle-sc': '#a21caf',
  mancherial: '#4f46e5',
  'asifabad-st': '#7c3aed',
  'khanapur-st': '#0f766e',
  adilabad: '#b45309',
  'boath-st': '#be123c',
  nirmal: '#0891b2',
  mudhole: '#4d7c0f',
}
export const acTints: Record<string, string> = {
  sirpur: '#93c5fd',
  'chennur-sc': '#fdba74',
  'bellampalle-sc': '#f0abfc',
  mancherial: '#a5b4fc',
  'asifabad-st': '#c4b5fd',
  'khanapur-st': '#5eead4',
  adilabad: '#fcd34d',
  'boath-st': '#fda4af',
  nirmal: '#a5f3fc',
  mudhole: '#bef264',
}
export const partyColors: Record<string, string> = {
  BRS: '#d81b60',
  INC: '#0284c7',
  BJP: '#f97316',
  Others: '#64748b',
}
export const bcGroupLabels: Record<string, string> = {
  A: 'BC-A',
  B: 'BC-B',
  C: 'BC-C',
  D: 'BC-D',
  E: 'BC-E',
  unclassified: 'Not grouped',
}
export const regionBounds = data.region.bbox as [number, number, number, number]
