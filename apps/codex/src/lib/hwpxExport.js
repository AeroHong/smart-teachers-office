/**
 * 한글(hwpx) 내려받기 — 규정 본문, 규정집 전체, 신구대조표.
 * 공용 작성기(apps/shared/lib/hwpx/hwpxWriter.js)를 쓴다. 신구대조표는 「현 행 | 개 정 안」 2열 표, 머리행 반복.
 * 바뀐 말 표시는 법제처 신구대조표처럼 밑줄이 기본이고, 학교 안건처럼 현행 쪽을 취소선으로 할 수도 있다.
 * 서식은 규정집 스타일(apps/shared/lib/hwpx/regulationStyle.js) — 장·조·항·호·목·표가 한글 스타일로 들어간다.
 */
import { BODY_WIDTH_MM, buildHwpxBlob, downloadBlob, sectionXml, table, tablePara } from '@shared/lib/hwpx/hwpxWriter'
import { RC, RP, RS, regulationHeaderXml, rpara, rrun } from '@shared/lib/hwpx/regulationStyle'
import { articleHeading, circled, indexNodes, plainText, REF_TOKEN } from '@shared/lib/regulationTree'

const histText = (n) => ((n.hist || []).length ? ` ${n.hist.map((h) => `<${h.kind} ${h.date.replace(/-/g, '.')}.>`).join(' ')}` : '')
const dateText = (d) => (d ? `${String(d).replace(/-/g, '. ')}.` : '')

// 규정집 서식으로 묶기
const HWPX = { header: regulationHeaderXml }
const TITLE = { paraPr: RS['규정 제목'].para, styleId: RS['규정 제목'].id, charPr: RC.title }
const inTable = (tableXml) => tablePara(tableXml, { paraPr: RP.td, styleId: RS['표 본문'].id, charPr: RC.td })
const run = rrun

/** 표 칸 문단 — 머리 칸은 「표 머리」, 나머지는 「표 본문」(긴 글은 왼쪽 정렬) */
function cellParas(text, head) {
  const lines = String(text ?? '').split('\n')
  const long = lines.some((l) => l.length > 10)
  return lines.map((l) => (head ? rpara('표 머리', l) : rpara('표 본문', l, { para: long ? RP.tdLeft : RP.td })))
}

function tableXml(n) {
  const cols = Math.max(1, ...n.rows.map((r) => r.cells.reduce((s, c) => s + (c.colSpan || 1), 0)))
  const w = BODY_WIDTH_MM / cols
  return inTable(table({
    widths: Array(cols).fill(w),
    headerRows: 1,
    rows: n.rows.map((r, ri) => r.cells.map((c) => ({ colSpan: c.colSpan, rowSpan: c.rowSpan, paras: cellParas(c.text, ri === 0) }))),
  }))
}

/** 노드 종류 → 스타일 */
const LEVEL_STYLE = { paragraph: '항', item: '호', subitem: '목', line: '목' }
const DEPTH_STYLE = ['조', '항', '호', '목']

/** 노드 → 문단들 */
function nodeParas(nodes, refCtx) {
  const depth = new Map()
  const out = []
  for (const n of nodes) {
    const d = n.parent ? (depth.get(n.parent) ?? 0) + 1 : 0
    depth.set(n.id, d)
    const text = n.deleted ? '삭제' : plainText(n.text, refCtx)
    const note = histText(n) ? run(RC.histTail, histText(n)) : ''
    switch (n.type) {
      case 'chapter': case 'section':
        out.push(rpara(n.type === 'chapter' ? '장' : '절', `제${n.num}${n.type === 'chapter' ? '장' : '절'} ${n.title || ''}`))
        break
      case 'addendum':
        out.push(rpara('부칙', `부칙${n.date ? ` (${n.date})` : ''}`))
        break
      case 'appendix':
        out.push(rpara('조', [run(RC.artTitle, n.title || '')]))
        break
      case 'article': {
        const [first, ...rest] = text ? text.split('\n') : ['']
        out.push(rpara('조', [run(RC.artTitle, articleHeading(n)), first ? run(RC.body, ` ${first}`) : '', note]))
        for (const line of rest) out.push(rpara('조', line))
        break
      }
      case 'table':
        out.push(tableXml(n))
        break
      default: {
        const prefix = n.type === 'paragraph' ? `${circled(n.num)} ` : n.type === 'item' || n.type === 'subitem' ? `${n.num}. ` : n.type === 'line' ? `${n.num} ` : ''
        const style = LEVEL_STYLE[n.type] || DEPTH_STYLE[Math.min(d, 3)]
        for (const [i, line] of `${prefix}${text}`.split('\n').entries()) out.push(rpara(style, [run(RC.body, line), i === 0 ? note : '']))
      }
    }
  }
  return out
}

/** 다른 규정을 가리키는 고정 링크를 글자로 풀 수 있게 그 규정 노드를 모은다 */
async function refContext(regId, regTitle, nodes, { book, loadNodes } = {}) {
  const foreign = new Set()
  for (const n of nodes) for (const m of String(n.text || '').matchAll(REF_TOKEN)) if (m[1] !== regId) foreign.add(m[1])
  const maps = new Map([[regId, indexNodes(nodes).byId]])
  if (loadNodes) {
    await Promise.all([...foreign].map(async (id) => { const ns = await loadNodes(id).catch(() => null); if (ns) maps.set(id, indexNodes(ns).byId) }))
  }
  return {
    regId,
    regTitle: (id) => (id === regId ? regTitle : book?.regulations?.find((r) => r.id === id)?.title || ''),
    byIdOf: (id) => maps.get(id),
  }
}

function historyLine(history) {
  const h = (history || []).filter((x) => !/적재/.test(x.kind))
  return h.length ? [rpara('연혁', h.map((x) => `${x.kind} ${dateText(x.date)}`).join('    '))] : []
}

/** 규정 하나 */
export async function downloadRegulationHwpx({ title, version, history, regId, book, loadNodes }) {
  const ctx = await refContext(regId, title, version.nodes, { book, loadNodes })
  const paras = [...historyLine(history), ...nodeParas(version.nodes, ctx)]
  const blob = await buildHwpxBlob(title, sectionXml(title, paras, TITLE), HWPX)
  downloadBlob(blob, `${title}${version.effectiveDate ? `(${version.effectiveDate} 시행)` : ''}.hwpx`)
}

/**
 * 규정집 전체 — 표지 제목, 목차, 규정마다 새 쪽.
 * @param {{ book, loadNodes: (regId) => Promise<object[]> , regs: {id,title,history?}[] }} a
 */
export async function downloadBookHwpx({ book, loadNodes, onProgress }) {
  const regs = [...book.regulations].filter((r) => r.status !== 'repealed').sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const paras = [
    rpara('연혁', book.effectiveDate ? `(${dateText(book.effectiveDate)} 현재)` : ''),
    rpara('장', '목  차'),
    ...regs.map((r) => rpara('조', [run(RC.body, `${r.no ? `${r.no}. ` : ''}${r.title}`)], { para: RP.left })),
  ]
  let i = 0
  for (const r of regs) {
    onProgress?.(++i, regs.length)
    const nodes = await loadNodes(r.id)
    const ctx = await refContext(r.id, r.title, nodes, { book, loadNodes })
    paras.push(rpara('규정 제목', r.title, { pageBreak: true }))
    paras.push(...nodeParas(nodes, ctx))
  }
  const blob = await buildHwpxBlob(book.title || '규정집', sectionXml(book.title || '규정집', paras, TITLE), HWPX)
  downloadBlob(blob, `${book.title || '규정집'}.hwpx`)
}

// ── 신구대조표 ──────────────────────────────────────────────────

/** 바뀐 말 표시 글자 모양 — small: 칸 안 표(9.5pt) */
const markChar = (s, side, strikeOld, small = false) => {
  if (!s.mark) return small ? RC.td : RC.cmp
  if (side === 'old') return strikeOld ? (small ? RC.tdDel : RC.del) : (small ? RC.tdUnder : RC.under)
  return small ? RC.tdIns : RC.ins
}
const CMP_DEPTH = [RP.cmp, RP.cmp1, RP.cmp2, RP.cmp3]

/**
 * 대조표 칸 안의 표(머리 행 + 바뀐 항목 줄) — 칸 안에 글자처럼 넣는 표(inline).
 * 열 너비는 글 길이에 맞춘다(번호·표시 칸은 좁게).
 */
function sideTable(t, side, { strikeOld }) {
  const cols = Math.max(1, ...t.header.map((r) => r.reduce((s, c) => s + (c.colSpan || 1), 0)), ...t.lines.map((x) => (x.cells || []).reduce((s, c) => s + (c.colSpan || 1), 0)))
  const weight = Array(cols).fill(2)
  const note = (cells, textOf) => { let c = 0; for (const cell of cells) { if ((cell.colSpan || 1) === 1 && c < cols) weight[c] = Math.max(weight[c], Math.min(24, textOf(cell).length)); c += cell.colSpan || 1 } }
  for (const x of t.lines) if (x.cells) note(x.cells, (c) => c.segs.map((s) => s.t).join(''))
  const sum = weight.reduce((a, b) => a + b, 0)
  const inner = BODY_WIDTH_MM / 2 - 4
  const widths = weight.map((w) => (w / sum) * inner)
  const rows = [
    ...t.header.map((r) => r.map((c) => ({ colSpan: c.colSpan, rowSpan: c.rowSpan, header: true, paras: cellParas(c.text, true) }))),
    ...t.lines.map((x) => (x.omit
      ? [{ colSpan: cols, header: false, paras: [rpara('표 본문', '(생  략)')] }]
      : x.cells.map((c) => ({
        colSpan: c.colSpan,
        header: false,
        paras: [rpara('표 본문', c.segs.map((s) => run(markChar(s, side, strikeOld, true), s.t)), { para: c.segs.map((s) => s.t).join('').length > 4 ? RP.tdLeft : RP.td })],
      })))),
  ]
  return inTable(table({ widths, rows, headerRows: t.header.length, inline: true }))
}

/** 대조표 한 칸의 문단 — 줄 목록(regulationDiff Line) */
function sideParas(lines, side, { strikeOld }) {
  const out = []
  for (const l of lines) {
    if (l.table) { out.push(sideTable(l.table, side, { strikeOld })); continue }
    if (l.omit) { out.push(rpara('신구 본문', '(생  략)', { para: RP.td })); continue }
    if (l.note) { out.push(rpara('신구 본문', `<${l.note.replace(' ', '  ')}>`, { para: RP.td })); continue }
    // 들여쓰기는 문단 모양(내어쓰기)으로, 줄바꿈(표 행)이 있으면 문단을 나눈다
    const level = CMP_DEPTH[Math.min(l.depth || 0, 3)]
    let runs = ''
    const flush = () => { out.push(rpara('신구 본문', [runs], { para: level })); runs = '' }
    for (const s of l.segs) {
      const ch = markChar(s, side, strikeOld)
      const pieces = s.t.split('\n')
      pieces.forEach((piece, k) => {
        if (k > 0) flush()
        if (piece) runs += run(ch, piece)
      })
    }
    flush()
  }
  return out.length ? out : [rpara('신구 본문', '')]
}

/**
 * @param {{ title, regTitle, kind, reason, effectiveDate, staffMeetingDate, committeeDate, rows, strikeOld?: boolean }} a
 */
export async function downloadComparisonHwpx(a) {
  const heading = `「${a.regTitle}」 ${a.kind || '일부개정'}(안) 신구대조표`
  const info = [
    a.effectiveDate && `시행일: ${dateText(a.effectiveDate)}`,
    a.staffMeetingDate && `교직원회의 협의: ${dateText(a.staffMeetingDate)}`,
    a.committeeDate && `학교운영위원회 심의: ${dateText(a.committeeDate)}`,
  ].filter(Boolean)
  const paras = [
    ...info.map((t) => rpara('바탕글', t, { para: RP.left })),
    ...(a.reason ? [rpara('조', [run(RC.artTitle, '개정 이유')]), ...a.reason.split('\n').map((t) => rpara('조', t, { para: RP.base }))] : []),
    rpara('바탕글', ''),
    inTable(table({
      widths: [BODY_WIDTH_MM / 2, BODY_WIDTH_MM / 2],
      headerRows: 1,
      rows: [
        [{ header: true, paras: [rpara('표 머리', [run(RC.cmpHead, '현    행')])] }, { header: true, paras: [rpara('표 머리', [run(RC.cmpHead, '개  정  안')])] }],
        ...a.rows.map((r) => [
          { paras: sideParas(r.old, 'old', a), header: false, vertAlign: 'TOP' },
          { paras: sideParas(r.new, 'new', a), header: false, vertAlign: 'TOP' },
        ]),
      ],
    })),
    rpara('바탕글', [run(RC.hist, a.strikeOld ? '※ 현행 쪽 취소선은 지워지는 부분, 개정안 쪽 굵은 밑줄은 새로 들어가는 부분' : '※ 밑줄은 바뀌는 부분')], { para: RP.left }),
  ]
  const blob = await buildHwpxBlob(heading, sectionXml(heading, paras, TITLE), HWPX)
  downloadBlob(blob, `${a.regTitle} 신구대조표.hwpx`)
}
