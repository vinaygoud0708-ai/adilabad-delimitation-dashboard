import { useRef, useState } from 'react'
import { Brush, ChevronDown, ChevronUp, Download, Eraser, Eye, EyeOff, FileDown, FileUp, Hand, ImageDown, Plus, Trash2, Undo2, X } from 'lucide-react'
import type { GroupTotals, LegendPos, PaintLevel, PaintState, PaintStyle, PaintTool } from '../lib/paint'
import { newGroupId, SWATCHES } from '../lib/paint'
import { cx, fmt, pct } from '../lib/format'

interface Props {
  state: PaintState
  onChange: (fn: (s: PaintState) => PaintState, history?: boolean) => void
  tool: PaintTool
  onTool: (t: PaintTool) => void
  level: PaintLevel
  onLevel: (l: PaintLevel) => void
  totals: GroupTotals[]
  canUndo: boolean
  onUndo: () => void
  onClearAll: () => void
  onExportPng: () => void
  onExportCsv: () => void
  onSaveFile: () => void
  onLoadFile: (f: File) => void
  onClose: () => void
}

const LEVELS: Array<[PaintLevel, string, string]> = [
  ['district', 'District', 'Paint whole districts'],
  ['pc', 'PC', 'Paint whole parliamentary constituencies (7 ACs each)'],
  ['ac', 'AC', 'Paint whole assembly constituencies'],
  ['mandal', 'Mandal', 'Paint whole mandals'],
  ['village', 'Village', 'Paint single villages'],
]
const POS: Array<[LegendPos, string]> = [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right'], ['off', 'Hidden']]

export function PaintPanel(p: Props) {
  const [picker, setPicker] = useState<string | null>(null)
  const [showStyle, setShowStyle] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const s = p.state
  const level = p.level
  const setStyle = (patch: Partial<PaintStyle>) => p.onChange((x) => ({ ...x, style: { ...x.style, ...patch } }))
  const setGroup = (id: string, patch: Partial<PaintState['groups'][number]>) =>
    p.onChange((x) => ({ ...x, groups: x.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }))
  const addGroup = () => p.onChange((x) => {
    const used = new Set(x.groups.map((g) => g.color))
    const color = SWATCHES.find((c) => !used.has(c)) ?? SWATCHES[x.groups.length % SWATCHES.length]
    const id = newGroupId()
    return { ...x, groups: [...x.groups, { id, name: `Group ${String.fromCharCode(65 + (x.groups.length % 26))}`, color }], active: id }
  }, true)
  const removeGroup = (id: string) => p.onChange((x) => {
    const groups = x.groups.filter((g) => g.id !== id)
    if (!groups.length) return x
    const paints = Object.fromEntries(Object.entries(x.paints).filter(([, g]) => g !== id))
    return { ...x, groups, paints, active: x.active === id ? groups[0].id : x.active }
  }, true)
  const move = (id: string, d: -1 | 1) => p.onChange((x) => {
    const i = x.groups.findIndex((g) => g.id === id)
    const j = i + d
    if (j < 0 || j >= x.groups.length) return x
    const groups = [...x.groups]
    ;[groups[i], groups[j]] = [groups[j], groups[i]]
    return { ...x, groups }
  })
  const tbtn = (on: boolean) => cx('flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11.5px] font-bold transition', on ? 'bg-ink-900 text-white shadow' : 'bg-white/70 text-ink-700 hover:bg-white')
  const painted = Object.keys(s.paints).length

  return (
    <div className="pointer-events-auto flex max-h-full w-[300px] flex-col overflow-hidden rounded-2xl bg-white/90 shadow-lift ring-1 ring-ink-100 backdrop-blur-md" data-testid="paint-panel">
      <div className="flex items-center justify-between border-b border-ink-100 px-3 py-2">
        <p className="flex items-center gap-1.5 font-display text-[13px] font-extrabold text-ink-950"><Brush className="h-4 w-4 text-gold-500" /> Paint map</p>
        <button onClick={p.onClose} title="Close paint mode" className="rounded-md p-1 text-ink-500 hover:bg-ink-100"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        <div>
          <p className="mb-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-500">Tool</p>
          <div className="flex gap-1 rounded-xl bg-ink-100/80 p-1">
            <button className={tbtn(p.tool === 'brush')} onClick={() => p.onTool('brush')} title="Click or drag across areas to paint them"><Brush className="h-3.5 w-3.5" />Brush</button>
            <button className={tbtn(p.tool === 'eraser')} onClick={() => p.onTool('eraser')} title="Click or drag to remove paint"><Eraser className="h-3.5 w-3.5" />Eraser</button>
            <button className={tbtn(p.tool === 'pan')} onClick={() => p.onTool('pan')} title="Move the map without painting"><Hand className="h-3.5 w-3.5" />Move</button>
          </div>
          <p className="mb-1 mt-2 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-500">Paint by</p>
          <div className="flex gap-1">
            {LEVELS.map(([v, l, t]) => (
              <button key={v} title={t} onClick={() => p.onLevel(v)} className={cx('flex-1 rounded-lg px-1 py-1.5 text-[11px] font-bold transition', level === v ? 'bg-gold-500 text-ink-950 shadow' : 'bg-white/70 text-ink-700 ring-1 ring-ink-100 hover:bg-white')}>{l}</button>
            ))}
          </div>
          <p className="mt-1.5 text-[10.5px] leading-4 text-ink-500">{p.tool === 'pan' ? 'Drag to move the map. Switch back to Brush to paint.' : 'Click, or hold and drag across the map. Scroll to zoom.'} The finest paint wins: a village painted inside a painted AC keeps its own colour.</p>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-500">Colour groups</p>
            <button onClick={addGroup} className="flex items-center gap-0.5 text-[11px] font-bold text-teal-500 hover:underline"><Plus className="h-3.5 w-3.5" />Add group</button>
          </div>
          <ul className="space-y-1">
            {s.groups.map((g, i) => {
              const t = p.totals.find((x) => x.group.id === g.id)
              const active = s.active === g.id
              return (
                <li key={g.id} className={cx('rounded-xl p-1.5 ring-1 transition', active ? 'bg-gold-500/10 ring-gold-500/60' : 'bg-white/70 ring-ink-100 hover:ring-ink-300')} onClick={() => p.onChange((x) => ({ ...x, active: g.id }))}>
                  <div className="flex items-center gap-1.5">
                    <input type="radio" checked={active} onChange={() => p.onChange((x) => ({ ...x, active: g.id }))} className="h-3.5 w-3.5 accent-[#d6a93b]" aria-label={`Paint with ${g.name}`} />
                    <button onClick={(e) => { e.stopPropagation(); setPicker(picker === g.id ? null : g.id) }} title="Change colour" className="h-6 w-6 shrink-0 rounded-md ring-2 ring-white shadow" style={{ backgroundColor: g.color }} />
                    <input value={g.name} onChange={(e) => setGroup(g.id, { name: e.target.value })} className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-[12.5px] font-semibold text-ink-900 hover:bg-white focus:bg-white focus:outline-none focus:ring-1 focus:ring-ink-300" aria-label="Group name" />
                    <button onClick={(e) => { e.stopPropagation(); setGroup(g.id, { hidden: !g.hidden }) }} title={g.hidden ? 'Show on map' : 'Hide on map'} className="rounded p-0.5 text-ink-400 hover:text-ink-800">{g.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button>
                    <button onClick={(e) => { e.stopPropagation(); move(g.id, -1) }} disabled={i === 0} title="Move up in legend" className="rounded p-0.5 text-ink-400 hover:text-ink-800 disabled:opacity-30"><ChevronUp className="h-3.5 w-3.5" /></button>
                    <button onClick={(e) => { e.stopPropagation(); move(g.id, 1) }} disabled={i === s.groups.length - 1} title="Move down in legend" className="rounded p-0.5 text-ink-400 hover:text-ink-800 disabled:opacity-30"><ChevronDown className="h-3.5 w-3.5" /></button>
                    <button onClick={(e) => { e.stopPropagation(); removeGroup(g.id) }} disabled={s.groups.length === 1} title="Delete group and its paint" className="rounded p-0.5 text-ink-400 hover:text-rose-600 disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <p className="ml-[3.1rem] text-[10.5px] text-ink-500 tabular-nums">
                    {t && t.agg.villageCount ? `${fmt(t.agg.population)} people · SC ${pct(t.agg.scPct)} · ST ${pct(t.agg.stPct)}` : 'Nothing painted yet'}
                  </p>
                  {picker === g.id ? (
                    <div className="mt-1.5 rounded-lg bg-white p-1.5 ring-1 ring-ink-100" onClick={(e) => e.stopPropagation()}>
                      <div className="grid grid-cols-8 gap-1">
                        {SWATCHES.map((c) => (
                          <button key={c} onClick={() => { setGroup(g.id, { color: c }); setPicker(null) }} className={cx('h-5 w-full rounded', g.color === c ? 'ring-2 ring-ink-900 ring-offset-1' : '')} style={{ backgroundColor: c }} aria-label={c} />
                        ))}
                      </div>
                      <label className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-600">
                        Custom <input type="color" value={g.color} onChange={(e) => setGroup(g.id, { color: e.target.value })} className="h-6 w-10 cursor-pointer rounded border border-ink-200" />
                        <span className="font-mono text-[10.5px] text-ink-400">{g.color}</span>
                      </label>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <div className="mt-2 flex gap-1.5">
            <button onClick={p.onUndo} disabled={!p.canUndo} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11.5px] font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50 disabled:opacity-40"><Undo2 className="h-3.5 w-3.5" />Undo</button>
            <button onClick={p.onClearAll} disabled={!painted} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11.5px] font-semibold text-ink-700 ring-1 ring-ink-200 hover:text-rose-600 disabled:opacity-40"><Eraser className="h-3.5 w-3.5" />Clear paint</button>
          </div>
        </div>

        <div className="rounded-xl bg-ink-50/80 p-2">
          <button onClick={() => setShowStyle((v) => !v)} className="flex w-full items-center justify-between text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-600">
            Presentation style {showStyle ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showStyle ? (
            <div className="mt-2 space-y-2 text-[11.5px] text-ink-700">
              <label className="block">Map title
                <input value={s.style.title} onChange={(e) => setStyle({ title: e.target.value })} placeholder="e.g. Proposed segments 2026" className="mt-0.5 w-full rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] focus:outline-none" />
              </label>
              <label className="block">Subtitle
                <input value={s.style.subtitle} onChange={(e) => setStyle({ subtitle: e.target.value })} placeholder="e.g. Census 2011 population" className="mt-0.5 w-full rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] focus:outline-none" />
              </label>
              <label className="flex items-center gap-2">Fill strength
                <input type="range" min={0.1} max={1} step={0.05} value={s.style.opacity} onChange={(e) => setStyle({ opacity: Number(e.target.value) })} className="flex-1 accent-[#d6a93b]" />
                <span className="w-9 text-right tabular-nums">{Math.round(s.style.opacity * 100)}%</span>
              </label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.style.borders} onChange={(e) => setStyle({ borders: e.target.checked })} className="accent-[#d6a93b]" />Coloured outline on painted areas</label>
              {s.style.borders ? (
                <label className="flex items-center gap-2 pl-5">Outline width
                  <input type="range" min={0.5} max={5} step={0.5} value={s.style.borderWidth} onChange={(e) => setStyle({ borderWidth: Number(e.target.value) })} className="flex-1 accent-[#d6a93b]" />
                  <span className="w-9 text-right tabular-nums">{s.style.borderWidth}</span>
                </label>
              ) : null}
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.style.plainBase} onChange={(e) => setStyle({ plainBase: e.target.checked })} className="accent-[#d6a93b]" />Plain background while painting (hide AC tints)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.style.hideAcLines} onChange={(e) => setStyle({ hideAcLines: e.target.checked })} className="accent-[#d6a93b]" />Hide AC border lines</label>
              <label className="flex items-center gap-2">Legend
                <select value={s.style.legend} onChange={(e) => setStyle({ legend: e.target.value as LegendPos })} className="flex-1 rounded-md border border-ink-200 bg-white px-1.5 py-1 text-[12px]">
                  {POS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.style.legendTotals} onChange={(e) => setStyle({ legendTotals: e.target.checked })} className="accent-[#d6a93b]" />Show totals in legend</label>
              <label className="flex items-center gap-2">Legend size
                <input type="range" min={0.8} max={1.5} step={0.05} value={s.style.legendScale} onChange={(e) => setStyle({ legendScale: Number(e.target.value) })} className="flex-1 accent-[#d6a93b]" />
                <span className="w-9 text-right tabular-nums">{Math.round(s.style.legendScale * 100)}%</span>
              </label>
              <p className="text-[10.5px] leading-4 text-ink-400">Basemap, labels, roads and rivers are in the map's layer controls. Full screen gives a clean presentation view.</p>
            </div>
          ) : null}
        </div>

        <div>
          <p className="mb-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-500">Save &amp; share</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={p.onExportPng} className="flex items-center justify-center gap-1 rounded-lg bg-ink-900 px-2 py-1.5 text-[11.5px] font-bold text-white hover:bg-ink-800"><ImageDown className="h-3.5 w-3.5" />Image (PNG)</button>
            <button onClick={p.onExportCsv} className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11.5px] font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50"><Download className="h-3.5 w-3.5" />Totals (CSV)</button>
            <button onClick={p.onSaveFile} className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11.5px] font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50"><FileDown className="h-3.5 w-3.5" />Save map file</button>
            <button onClick={() => file.current?.click()} className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11.5px] font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50"><FileUp className="h-3.5 w-3.5" />Open map file</button>
          </div>
          <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onLoadFile(f); e.target.value = '' }} />
          <p className="mt-1.5 text-[10.5px] leading-4 text-ink-400">Your painting is saved in this browser automatically. Use a map file to move it to another computer.</p>
        </div>
      </div>
    </div>
  )
}

export function PaintLegend({ state, totals }: { state: PaintState; totals: GroupTotals[] }) {
  const st = state.style
  const rows = totals.filter((t) => t.agg.villageCount > 0 && !t.group.hidden)
  if (st.legend === 'off' || (!rows.length && !st.title)) return null
  const pos = { tl: 'left-3 top-28', tr: 'right-3 top-14', bl: 'left-3 bottom-10', br: 'right-14 bottom-10' }[st.legend]
  return (
    <div className={cx('pointer-events-none absolute z-[5] origin-top-left', pos)} style={{ transform: `scale(${st.legendScale})`, transformOrigin: st.legend.startsWith('b') ? (st.legend === 'br' ? 'bottom right' : 'bottom left') : st.legend === 'tr' ? 'top right' : 'top left' }} data-testid="paint-legend">
      <div className="max-w-[360px] rounded-2xl bg-white/80 px-3.5 py-3 shadow-lift ring-1 ring-white/70 backdrop-blur-md">
        {st.title ? <p className="font-display text-[16px] font-extrabold leading-tight text-ink-950">{st.title}</p> : null}
        {st.subtitle ? <p className="text-[11px] font-medium text-ink-600">{st.subtitle}</p> : null}
        <ul className={cx('space-y-1.5', st.title || st.subtitle ? 'mt-2' : '')}>
          {rows.map((t) => (
            <li key={t.group.id} className="flex items-start gap-2">
              <span className="mt-0.5 h-4 w-4 shrink-0 rounded" style={{ backgroundColor: t.group.color, opacity: Math.max(0.55, st.opacity) }} />
              <div className="min-w-0">
                <p className="text-[13px] font-bold leading-4 text-ink-950">{t.group.name}</p>
                {st.legendTotals ? (
                  <p className="text-[11px] leading-4 text-ink-700 tabular-nums">
                    {fmt(t.agg.population)} people · SC {pct(t.agg.scPct)} · ST {pct(t.agg.stPct)} · Urban {pct(t.agg.urbanPct)}
                    {t.agg.muslim !== null ? ` · Muslim ${pct(t.agg.muslimPct)}` : ''}
                    <br />
                    {t.electors ? `${fmt(t.electors)} electors 2023${t.electorsOfficial ? '' : ' (est.)'} · ` : ''}{fmt(t.agg.villageCount)} villages/towns
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {st.legendTotals && rows.length ? <p className="mt-1.5 text-[9.5px] text-ink-500">Census 2011 · ECI 2023</p> : null}
      </div>
    </div>
  )
}
