import type { Constituency, Village } from '../types'
import { aggregate } from './aggregate'
import type { Aggregate } from './aggregate'
import { acById, data, mandalById, villagesByMandal } from './data'

type UnitKind = 'd' | 'ac' | 'pc' | 'm' | 'v'
const parseUnit = (key: string): [UnitKind, string] => {
  const i = key.indexOf(':')
  return [key.slice(0, i) as UnitKind, key.slice(i + 1)]
}
export const unitKey = (k: UnitKind, id: string) => `${k}:${id}`
/** ACs of each parliamentary constituency in this region, in AC number order. */
export const pcAcs = new Map<string, Constituency[]>()
for (const c of [...data.constituencies].sort((a, b) => a.no - b.no)) {
  const list = pcAcs.get(c.parliamentConstituency) ?? []
  list.push(c)
  pcAcs.set(c.parliamentConstituency, list)
}
const villagesByAc = new Map<string, number>()
for (const v of data.villages) villagesByAc.set(v.acId, (villagesByAc.get(v.acId) ?? 0) + 1)
void villagesByMandal

/**
 * Paint mode: areas are painted into colour groups at any level.
 * Keys: 'd:<district>', 'ac:<id>', 'm:<mandalId>', 'v:<villageId>' (a PC paints its 7 ACs).
 * A village belongs to the group of the finest painted area that contains it
 * (village > mandal > AC > district), which is also how the map draws it (finer layers on top).
 */
export interface PaintGroup {
  id: string
  name: string
  color: string
  hidden?: boolean
}
export type LegendPos = 'tl' | 'tr' | 'bl' | 'br' | 'off'
export interface PaintStyle {
  opacity: number
  borders: boolean
  borderWidth: number
  plainBase: boolean
  hideAcLines: boolean
  legend: LegendPos
  legendTotals: boolean
  legendScale: number
  title: string
  subtitle: string
}
export interface PaintState {
  groups: PaintGroup[]
  active: string
  paints: Record<string, string>
  style: PaintStyle
}
export type PaintTool = 'brush' | 'eraser' | 'pan'

export const SWATCHES = [
  '#e11d48', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6',
  '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899',
  '#7f1d1d', '#78350f', '#14532d', '#1e3a8a', '#4c1d95', '#334155', '#94a3b8', '#000000',
]

export const defaultStyle: PaintStyle = {
  opacity: 0.7, borders: true, borderWidth: 1.6, plainBase: true, hideAcLines: false,
  legend: 'bl', legendTotals: true, legendScale: 1, title: '', subtitle: '',
}
let seq = 0
export const newGroupId = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`
export function initialPaint(): PaintState {
  const g = [
    { id: 'g1', name: 'Group A', color: '#e11d48' },
    { id: 'g2', name: 'Group B', color: '#3b82f6' },
    { id: 'g3', name: 'Group C', color: '#22c55e' },
  ]
  return { groups: g, active: 'g1', paints: {}, style: { ...defaultStyle } }
}

const STORE = 'adilabad-paint-v1'
export function loadStoredPaint(): PaintState {
  try {
    const raw = localStorage.getItem(STORE)
    if (raw) return sanitizePaint(JSON.parse(raw))
  } catch { /* ignore */ }
  return initialPaint()
}
export function storePaint(s: PaintState) {
  try { localStorage.setItem(STORE, JSON.stringify(s)) } catch { /* quota or private mode */ }
}
const validKey = (k: string) => {
  const [t, id] = parseUnit(k)
  if (t === 'ac') return acById.has(id)
  if (t === 'd') return data.districts.some((d) => d.name === id)
  if ((t as string) === 'm') return mandalById.has(id)
  if ((t as string) === 'v') return villagesById.has(id)
  return false
}
const villagesById = new Map(data.villages.map((v) => [v.id, v]))
/** Accepts a saved / imported painted map, dropping anything that does not fit this dataset. */
export function sanitizePaint(x: unknown): PaintState {
  const o = (x ?? {}) as Partial<PaintState>
  const groups = Array.isArray(o.groups)
    ? o.groups.filter((g) => g && typeof g.id === 'string').map((g) => ({ id: g.id, name: String(g.name ?? 'Group').slice(0, 60), color: /^#[0-9a-f]{6}$/i.test(g.color) ? g.color : '#e11d48', hidden: !!g.hidden }))
    : []
  if (!groups.length) return initialPaint()
  const ids = new Set(groups.map((g) => g.id))
  const paints: Record<string, string> = {}
  for (const [k, g] of Object.entries(o.paints ?? {})) if (ids.has(g) && validKey(k)) paints[k] = g
  const style = { ...defaultStyle, ...(o.style ?? {}) }
  style.opacity = Math.min(1, Math.max(0.05, Number(style.opacity) || defaultStyle.opacity))
  style.legendScale = Math.min(1.6, Math.max(0.7, Number(style.legendScale) || 1))
  return { groups, active: ids.has(o.active ?? '') ? o.active! : groups[0].id, paints, style }
}

/** Finer keys wholly inside a coarse key (they are cleared when the coarse area is painted or erased). */
function containedKeys(key: string, paints: Record<string, string>): string[] {
  const [t, id] = parseUnit(key) as [string, string]
  const out: string[] = []
  for (const k of Object.keys(paints)) {
    const [kt, kid] = parseUnit(k) as [string, string]
    if (k === key) continue
    if (t === 'd') {
      if (kt === 'ac' && acById.get(kid)?.districts.length === 1 && acById.get(kid)!.districts[0] === id) out.push(k)
      else if (kt === 'm' && mandalById.get(kid)?.district === id) out.push(k)
      else if (kt === 'v' && villagesById.get(kid)?.district === id) out.push(k)
    } else if (t === 'ac') {
      if (kt === 'm') { const m = mandalById.get(kid); if (m && m.acIds.length === 1 && m.acIds[0] === id) out.push(k) }
      else if (kt === 'v' && villagesById.get(kid)?.acId === id) out.push(k)
    } else if (t === 'm') {
      if (kt === 'v' && villagesById.get(kid)?.mandalId === id) out.push(k)
    }
  }
  return out
}
/** Expand a click target into paint keys ('pc:<name>' becomes its ACs). */
export function paintKeys(key: string): string[] {
  const [t, id] = parseUnit(key)
  if (t === 'pc') return (pcAcs.get(id) ?? []).map((c) => unitKey('ac', c.id))
  return [key]
}
/** Paint (groupId) or erase (null) one area. */
export function applyPaint(paints: Record<string, string>, key: string, groupId: string | null): Record<string, string> {
  const next = { ...paints }
  for (const k of paintKeys(key)) {
    for (const c of containedKeys(k, next)) delete next[c]
    if (groupId) next[k] = groupId
    else delete next[k]
  }
  return next
}

/** Group id for every painted village. */
export function resolvePaint(s: PaintState): Map<string, string> {
  const out = new Map<string, string>()
  const p = s.paints
  if (!Object.keys(p).length) return out
  for (const v of data.villages) {
    const g = p[`v:${v.id}`] ?? p[`m:${v.mandalId}`] ?? p[`ac:${v.acId}`] ?? p[`d:${v.district}`]
    if (g) out.set(v.id, g)
  }
  return out
}

export interface GroupTotals {
  group: PaintGroup
  agg: Aggregate
  /** set when the group is exactly whole ACs, so ECI figures are official */
  officialAcs: Constituency[] | null
  electors: number
  electorsOfficial: boolean
  areas: { d: number; ac: number; m: number; v: number }
}
export function groupTotals(s: PaintState, byVillage: Map<string, string>): GroupTotals[] {
  const lists = new Map<string, Village[]>(s.groups.map((g) => [g.id, []]))
  for (const [vid, g] of byVillage) lists.get(g)?.push(villagesById.get(vid)!)
  return s.groups.map((g) => {
    const vs = lists.get(g.id) ?? []
    const agg = aggregate(vs)
    const keys = Object.entries(s.paints).filter(([, x]) => x === g.id).map(([k]) => k)
    const areas = { d: 0, ac: 0, m: 0, v: 0 }
    for (const k of keys) areas[parseUnit(k)[0] as keyof typeof areas]++
    let officialAcs: Constituency[] | null = null
    if (keys.length && keys.every((k) => k.startsWith('ac:'))) {
      const acs = keys.map((k) => acById.get(parseUnit(k)[1])!)
      const expected = acs.reduce((n, c) => n + (villagesByAc.get(c.id) ?? 0), 0)
      if (expected === vs.length) officialAcs = acs.sort((a, b) => a.no - b.no)
    }
    const electors = officialAcs ? officialAcs.reduce((n, c) => n + c.election2023.electors, 0) : agg.estElectors2023
    return { group: g, agg, officialAcs, electors, electorsOfficial: !!officialAcs, areas }
  })
}

export const keyLabel = (key: string) => {
  const [t, id] = parseUnit(key) as [string, string]
  if (t === 'ac') return acById.get(id)?.name ?? id
  if (t === 'm') return `${mandalById.get(id)?.name ?? id} mandal`
  if (t === 'v') return villagesById.get(id)?.name ?? id
  return `${id} district`
}
export type PaintLevel = 'district' | 'pc' | 'ac' | 'mandal' | 'village'
