import type maplibregl from 'maplibre-gl'
import type { GroupTotals, PaintState } from './paint'
import { fmt, pct } from './format'

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export interface ExportLabel { at: [number, number]; text: string; bold?: boolean }

/** Map image with the title, place names and legend drawn on it, for slides. */
export function exportPaintPng(map: maplibregl.Map, state: PaintState, totals: GroupTotals[], filename: string, labels: () => ExportLabel[] = () => []) {
  // render at 2x or more for crisp slides, then restore
  const oldRatio = map.getPixelRatio()
  const ratio = Math.max(2, oldRatio)
  if (ratio !== oldRatio) map.setPixelRatio(ratio)
  map.triggerRepaint()
  let done = false
  const finish = () => { if (!done) { done = true; capture(); if (ratio !== oldRatio) map.setPixelRatio(oldRatio) } }
  map.once('idle', finish)
  setTimeout(finish, 6000)
  const capture = () => {
    const src = map.getCanvas()
    const out = document.createElement('canvas')
    out.width = src.width
    out.height = src.height
    const ctx = out.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, out.width, out.height)
    try {
      ctx.drawImage(src, 0, 0)
    } catch { /* tainted canvas: export the legend only */ }
    // HTML map labels are not in the WebGL canvas: draw them
    const sc = src.width / (src.clientWidth || src.width)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const l of labels()) {
      const pt = map.project(l.at)
      ctx.font = `${l.bold ? 800 : 600} ${(l.bold ? 12 : 10.5) * sc}px Inter, system-ui, sans-serif`
      ctx.lineWidth = 3 * sc
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgba(255,255,255,0.92)'
      ctx.strokeText(l.text, pt.x * sc, pt.y * sc)
      ctx.fillStyle = '#0b1220'
      ctx.fillText(l.text, pt.x * sc, pt.y * sc)
    }
    ctx.textAlign = 'left'
    const k = (src.width / src.clientWidth || 1) * state.style.legendScale
    const st = state.style
    const rows = totals.filter((t) => t.agg.villageCount > 0 && !t.group.hidden)
    const lines: Array<{ text: string; font: string; color: string; swatch?: string; gap?: number }> = []
    if (st.title) lines.push({ text: st.title, font: `800 ${18 * k}px Inter, system-ui, sans-serif`, color: '#0b1220' })
    if (st.subtitle) lines.push({ text: st.subtitle, font: `500 ${12 * k}px Inter, system-ui, sans-serif`, color: '#475569' })
    rows.forEach((t, i) => {
      lines.push({ text: t.group.name, font: `700 ${14 * k}px Inter, system-ui, sans-serif`, color: '#0b1220', swatch: t.group.color, gap: i === 0 && lines.length ? 10 * k : 6 * k })
      if (st.legendTotals) {
        const mu = t.agg.muslim !== null ? ` · Muslim ${pct(t.agg.muslimPct)}` : ''
        lines.push({ text: `${fmt(t.agg.population)} people · SC ${pct(t.agg.scPct)} · ST ${pct(t.agg.stPct)} · Urban ${pct(t.agg.urbanPct)}${mu}`, font: `500 ${11.5 * k}px Inter, system-ui, sans-serif`, color: '#334155' })
        lines.push({ text: `${t.electors ? `${fmt(t.electors)} electors 2023${t.electorsOfficial ? '' : ' (est.)'} · ` : ''}${fmt(t.agg.villageCount)} villages/towns`, font: `500 ${11.5 * k}px Inter, system-ui, sans-serif`, color: '#334155' })
      }
    })
    if (st.legendTotals && rows.length) lines.push({ text: 'Census 2011 · ECI 2023', font: `500 ${10 * k}px Inter, system-ui, sans-serif`, color: '#64748b', gap: 6 * k })
    if (lines.length && st.legend !== 'off') {
      const pad = 14 * k
      const sw = 16 * k
      let w = 0
      let h = 0
      const sizes = lines.map((l) => {
        ctx.font = l.font
        const lh = parseFloat(l.font.split(' ')[1]) * 1.35
        const lw = ctx.measureText(l.text).width + (l.swatch ? sw + 8 * k : 0)
        w = Math.max(w, lw)
        h += lh + (l.gap ?? 0)
        return lh
      })
      const indent = rows.length ? sw + 8 * k : 0
      w = Math.max(w, 0) + pad * 2
      h += pad * 2
      const m = 14 * k
      const x = st.legend.endsWith('r') ? out.width - w - m - 40 * k : m
      const y = st.legend.startsWith('b') ? out.height - h - m - 26 * k : m + (st.legend === 'tl' ? 0 : 40 * k)
      ctx.save()
      ctx.shadowColor = 'rgba(15,23,42,0.18)'
      ctx.shadowBlur = 18 * k
      ctx.fillStyle = 'rgba(255,255,255,0.88)'
      roundRect(ctx, x, y, w, h, 14 * k)
      ctx.fill()
      ctx.restore()
      let cy = y + pad
      lines.forEach((l, i) => {
        cy += l.gap ?? 0
        ctx.font = l.font
        ctx.fillStyle = l.color
        ctx.textBaseline = 'top'
        const isRow = i >= (st.title ? 1 : 0) + (st.subtitle ? 1 : 0)
        if (l.swatch) {
          ctx.globalAlpha = Math.max(0.55, st.opacity)
          ctx.fillStyle = l.swatch
          roundRect(ctx, x + pad, cy + 1 * k, sw, sw, 3 * k)
          ctx.fill()
          ctx.globalAlpha = 1
          ctx.fillStyle = l.color
          ctx.fillText(l.text, x + pad + sw + 8 * k, cy)
        } else ctx.fillText(l.text, x + pad + (isRow && rows.length && l.text !== 'Census 2011 · ECI 2023' ? indent : 0), cy)
        cy += sizes[i]
      })
    }
    out.toBlob((b) => {
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = filename
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    }, 'image/png')
  }
}

export function downloadJson(filename: string, obj: unknown) {
  const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
