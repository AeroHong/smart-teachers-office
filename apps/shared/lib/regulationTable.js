/**
 * 규정 표 고치기 도우미(순수 함수) — 화면은 apps/codex/src/components/TableEditor.jsx (Codex-Edu, 2026-11).
 *
 * 학교 규정의 한글 표는 「분류 하나 = 큰 행 하나」로 만들고, 그 안에서 번호·내용·징계 표시를
 * 칸마다 줄바꿈으로 나란히 맞춘 것이 많다(학생생활지도 규정 제38조 징계 기준표: 준법 행 하나에 항 13줄).
 * 칸을 통째 글 상자로 보여 주면 몇 번째 줄끼리 짝인지 알 수 없어서, 큰 행을 「줄」 단위 격자로 펼친다.
 *
 * 표 rows = [{ cells: [{ text, colSpan?, rowSpan? }] }] — 병합으로 가려진 칸은 셀이 없다(HTML 표와 같음).
 */

/** 칸 글 → 줄 목록(끝의 빈 줄은 뺀다) */
export function cellLines(text) {
  const lines = String(text ?? '').split('\n')
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines
}
const join = (lines) => { const l = [...lines]; while (l.length && !l[l.length - 1].trim()) l.pop(); return l.join('\n') }

/** i번째 줄을 v로(모자라면 빈 줄로 채운다) */
export function setLine(text, i, v) {
  const l = cellLines(text)
  while (l.length <= i) l.push('')
  l[i] = v
  return join(l)
}
/** i번째 자리에 빈 줄 넣기(아래 줄은 한 칸씩 내려간다) */
export function insertLine(text, i) {
  const l = cellLines(text)
  if (i >= l.length) return join(l)
  l.splice(i, 0, '')
  return join(l)
}
/** i번째 줄 빼기(아래 줄이 한 칸씩 올라온다) */
export function removeLine(text, i) {
  const l = cellLines(text)
  if (i < l.length) l.splice(i, 1)
  return join(l)
}

/** 각 셀의 격자 열 위치 — positions[r][k] = { col, colSpan, rowSpan } */
export function cellPositions(rows) {
  const taken = []
  return rows.map((row, r) => {
    taken[r] = taken[r] || []
    let c = 0
    return (row.cells || []).map((cell) => {
      while (taken[r][c]) c++
      const colSpan = cell.colSpan || 1; const rowSpan = cell.rowSpan || 1
      for (let dr = 0; dr < rowSpan; dr++) {
        taken[r + dr] = taken[r + dr] || []
        for (let dc = 0; dc < colSpan; dc++) taken[r + dr][c + dc] = true
      }
      const out = { col: c, colSpan, rowSpan }
      c += colSpan
      return out
    })
  })
}

/**
 * 표 살펴보기.
 * @returns {{
 *   cols: number, headerRows: number, pos,
 *   lineMode: boolean,              // 큰 행을 줄 격자로 펼칠 수 있나(본문에 세로 병합이 없을 때)
 *   colKind: ('mark'|'num'|'text')[], markSymbol: string[],
 *   rowLines: number[],             // 행마다 펼칠 줄 수(1이면 펼치지 않음)
 *   mismatch: (null|{col:number, lines:number}[])[] // 행마다 줄 수가 어긋난 칸(표시 칸 제외)
 * }}
 */
export function analyzeTable(rows) {
  const pos = cellPositions(rows)
  const cols = Math.max(1, ...pos.map((p) => p.reduce((s, x) => Math.max(s, x.col + x.colSpan), 0)))
  // 머리 행 — 첫 행에 세로로 합친 칸이 있으면 그만큼(제38조: 「징계 종류」 아래 5칸까지 2행)
  const headerRows = rows.length > 1 ? Math.min(rows.length - 1, Math.max(1, ...(pos[0] || []).map((x) => x.rowSpan))) : rows.length
  const body = rows.map((_, r) => r).filter((r) => r >= headerRows)
  const lineMode = body.every((r) => pos[r].every((x) => x.rowSpan === 1))

  // 열 종류 — 본문 칸의 줄을 모아 본다
  const colKind = []; const markSymbol = []
  for (let c = 0; c < cols; c++) {
    const vals = []
    for (const r of body) rows[r].cells.forEach((cell, k) => { if (pos[r][k].col === c && pos[r][k].colSpan === 1) vals.push(...cellLines(cell.text).map((s) => s.trim()).filter(Boolean)) })
    const kinds = new Set(vals)
    if (vals.length >= 2 && kinds.size === 1 && [...kinds][0].length <= 2 && !/^\d{2,}$/.test([...kinds][0])) { colKind.push('mark'); markSymbol.push([...kinds][0]) }
    else if (vals.length && vals.every((v) => /^\d{1,3}\.?$/.test(v))) { colKind.push('num'); markSymbol.push('') }
    else { colKind.push('text'); markSymbol.push('') }
  }

  const rowLines = rows.map((row, r) => {
    if (r < headerRows || !lineMode) return 1
    return Math.max(1, ...row.cells.map((cell) => cellLines(cell.text).length))
  })
  const mismatch = rows.map((row, r) => {
    if (rowLines[r] <= 1) return null
    const list = row.cells
      .map((cell, k) => ({ col: pos[r][k].col, lines: cellLines(cell.text).length, kind: colKind[pos[r][k].col] }))
      .filter((x) => x.kind !== 'mark' && x.lines > 1)
    return new Set(list.map((x) => x.lines)).size > 1 ? list.map(({ col, lines }) => ({ col, lines })) : null
  })
  return { cols, headerRows, pos, lineMode, colKind, markSymbol, rowLines, mismatch }
}

/**
 * 줄로 펼친 칸인지 — 여러 줄 행에서 한 줄짜리 글 칸(제38조의 「준법」)은 펼치지 않고 세로로 합쳐 보인다.
 * 표시 칸은 한 줄이어도 줄마다 펼친다(첫 항목에만 표시한 것일 수 있으므로).
 */
export function isSplitCell(text, kind, lines) {
  if (lines <= 1) return false
  return kind === 'mark' || cellLines(text).length > 1
}

/**
 * 「번호에 맞추기」 — 번호 칸(항)의 빈 줄 자리에 내용 칸도 빈 줄을 넣어 줄을 맞춘다.
 * 한글에서 긴 내용이 두 줄로 넘어가면 번호·표시 칸에는 빈 줄을 끼웠지만 내용 칸은 한 문단이라, 펼치면 내용이 한 칸씩 위로 밀린다.
 * 줄 수가 「번호 줄 수 − 빈 줄 수」와 딱 맞는 글 칸만 고친다(표시 칸은 손대지 않음).
 * @param {object[]} cells 그 행의 셀
 * @param {string[]} kinds 셀마다 열 종류('mark'|'num'|'text')
 * @returns {object[]|null} 고친 셀(고칠 것이 없으면 null)
 */
export function alignRowToNumbers(cells, kinds) {
  let ref = -1
  cells.forEach((c, k) => { if (kinds[k] === 'num' && (ref < 0 || cellLines(c.text).length > cellLines(cells[ref].text).length)) ref = k })
  if (ref < 0) return null
  const refLines = cellLines(cells[ref].text)
  const blanks = refLines.map((l, i) => (l.trim() ? -1 : i)).filter((i) => i >= 0)
  if (!blanks.length) return null
  let changed = false
  const out = cells.map((c, k) => {
    if (kinds[k] !== 'text') return c
    const l = cellLines(c.text)
    if (l.length < 2 || l.length !== refLines.length - blanks.length) return c
    for (const i of blanks) l.splice(i, 0, '')
    changed = true
    return { ...c, text: l.join('\n') }
  })
  return changed ? out : null
}

/**
 * 표를 「논리 줄」로 — 신구대조표·비교용. 머리 행은 한 줄씩, 큰 행은 펼친 줄마다 한 줄(분류 칸은 줄마다 붙여 맥락을 남긴다).
 * 예: 「수업 | 29 | 시험을 거부한 학생 |  | 0 | 0 | 0 | 0」
 * @returns {{ text: string, head: boolean }[]}
 */
export function tableLines(rows) {
  const a = analyzeTable(rows || [])
  const out = []
  ;(rows || []).forEach((row, r) => {
    const cells = row.cells || []
    if (r < a.headerRows) {
      out.push({ head: true, text: cells.map((c) => cellLines(c.text).join(' ').trim()).join(' | ') })
      return
    }
    const n = a.rowLines[r]
    for (let i = 0; i < n; i++) {
      // role — num: 번호 칸, cat: 여러 줄 행에서 세로로 합쳐 보이는 분류 칸(「수업」), cell: 그 밖
      const parts = []; const roles = []; const spans = []
      cells.forEach((c, k) => {
        const p = a.pos[r][k]
        const kind = p.colSpan > 1 ? 'text' : a.colKind[p.col]
        const split = isSplitCell(c.text, kind, n)
        parts.push(split ? (cellLines(c.text)[i] ?? '').trim() : cellLines(c.text).join(' ').trim())
        roles.push(kind === 'num' ? 'num' : !split && n > 1 ? 'cat' : 'cell')
        spans.push(p.colSpan)
      })
      out.push({ head: false, text: parts.join(' | '), parts, roles, spans })
    }
  })
  return out
}

/** 표의 머리 행(신구대조표에 표 모양으로 그릴 때) — [[{ text, colSpan, rowSpan }]] */
export function tableHeader(rows) {
  const a = analyzeTable(rows || [])
  return (rows || []).slice(0, a.headerRows).map((row) => row.cells.map((c) => ({ text: cellLines(c.text).join(' ').trim(), colSpan: c.colSpan || 1, rowSpan: c.rowSpan || 1 })))
}

// ── 항 번호 자동 매기기 ─────────────────────────────────────────

/** 번호 칸(열)과 내용 칸(번호 칸 오른쪽의 가장 긴 글 열) — 없으면 null */
export function numberColumns(rows) {
  const a = analyzeTable(rows || [])
  const num = a.colKind.indexOf('num')
  if (num < 0 || !a.lineMode) return null
  let content = -1; let best = -1
  ;(rows || []).forEach((row, r) => {
    if (r < a.headerRows) return
    row.cells.forEach((c, k) => {
      const p = a.pos[r][k]
      if (p.col > num && a.colKind[p.col] === 'text') { const len = c.text.length; if (len > best) { best = len; content = p.col } }
    })
  })
  return content < 0 ? null : { num, content }
}

const cellAt = (a, rows, r, col) => rows[r].cells.findIndex((_, k) => a.pos[r][k].col === col && a.pos[r][k].colSpan === 1)

/** 번호 칸의 숫자 목록(차례대로) */
export function tableNumbers(rows) {
  const nc = numberColumns(rows)
  if (!nc) return []
  const a = analyzeTable(rows)
  const out = []
  rows.forEach((_, r) => {
    if (r < a.headerRows) return
    const k = cellAt(a, rows, r, nc.num)
    if (k >= 0) for (const l of cellLines(rows[r].cells[k].text)) if (/^\d+$/.test(l.trim())) out.push(Number(l.trim()))
  })
  return out
}

/**
 * 자동 번호를 쓸 수 있나 — 번호 칸이 있고, 줄이 어긋난 행이 없을 때(어긋나 있으면 번호가 엉뚱한 줄에 붙는다).
 * @returns {{ ok: boolean, sequential: boolean, reason?: string }}
 */
export function autoNumberState(rows) {
  const nc = numberColumns(rows)
  if (!nc) return { ok: false, sequential: false, reason: '번호 칸이 없는 표입니다' }
  const a = analyzeTable(rows)
  if (a.mismatch.some(Boolean)) return { ok: false, sequential: false, reason: '줄이 어긋난 행(⚠)을 먼저 맞춰 주세요' }
  const ns = tableNumbers(rows)
  return { ok: true, sequential: ns.length > 1 && ns.every((x, i) => i === 0 || x === ns[i - 1] + 1) }
}

/**
 * 번호 칸을 차례대로 다시 매긴다 — 번호나 내용이 있는 줄이 한 항목(내용이 두 줄로 넘어간 빈 줄은 건너뜀).
 * @param {{ start?: number }} [opts] 첫 번호(없으면 지금 첫 번호, 그것도 없으면 1)
 */
export function renumberTable(rows, { start } = {}) {
  const nc = numberColumns(rows)
  if (!nc) return rows
  const a = analyzeTable(rows)
  let seq = start ?? tableNumbers(rows)[0] ?? 1
  let changed = false
  const out = rows.map((row, r) => {
    if (r < a.headerRows) return row
    const kn = cellAt(a, rows, r, nc.num); const kc = cellAt(a, rows, r, nc.content)
    if (kn < 0) return row
    const n = a.rowLines[r]
    const numL = cellLines(row.cells[kn].text); const conL = kc >= 0 ? cellLines(row.cells[kc].text) : []
    const next = []
    for (let i = 0; i < n; i++) next.push((numL[i] || '').trim() || (conL[i] || '').trim() ? String(seq++) : '')
    while (next.length && !next[next.length - 1]) next.pop()
    const text = next.join('\n')
    if (text === row.cells[kn].text) return row
    changed = true
    return { cells: row.cells.map((c, k) => (k === kn ? { ...c, text } : c)) }
  })
  return changed ? out : rows
}

/** 번호 칸 숫자를 모두 delta만큼 민다 */
export function shiftTableNumbers(rows, delta) {
  const nc = numberColumns(rows)
  if (!nc || !delta) return rows
  const a = analyzeTable(rows)
  return rows.map((row, r) => {
    if (r < a.headerRows) return row
    const k = cellAt(a, rows, r, nc.num)
    if (k < 0) return row
    const text = row.cells[k].text.split('\n').map((l) => (/^\s*\d+\s*$/.test(l) ? String(Number(l) + delta) : l)).join('\n')
    return { cells: row.cells.map((c, j) => (j === k ? { ...c, text } : c)) }
  })
}

/**
 * 표를 고친 뒤 — 이 표에서 이어지는 다음 표들(같은 조 안, 첫 번호 = 앞 표 끝 번호 + 1)의 번호도 함께 민다.
 * 제38조 징계 기준표는 표 세 개에 항 1~64가 이어진다.
 * @returns {{ nodes: object[], shifted: number, delta: number }} shifted = 함께 민 표 수
 */
export function applyTableEdit(nodes, tableId, rows) {
  const i = nodes.findIndex((n) => n.id === tableId)
  if (i < 0) return { nodes, shifted: 0, delta: 0 }
  const before = tableNumbers(nodes[i].rows); const after = tableNumbers(rows)
  const out = nodes.map((n) => (n.id === tableId ? { ...n, rows } : n))
  const delta = before.length && after.length ? after[after.length - 1] - before[before.length - 1] : 0
  if (!delta) return { nodes: out, shifted: 0, delta: 0 }
  // 같은 조(가장 가까운 조 조상) 안의 뒤 표들
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const unit = (n) => { for (let p = n; p; p = byId.get(p.parent)) if (p.type === 'article') return p.id; return null }
  const home = unit(nodes[i])
  let last = before[before.length - 1]
  let shifted = 0
  for (let k = i + 1; k < out.length; k++) {
    const n = out[k]
    if (n.type !== 'table') continue
    if (unit(n) !== home) break
    const ns = tableNumbers(n.rows)
    if (!ns.length || ns[0] !== last + 1) break
    last = ns[ns.length - 1]
    out[k] = { ...n, rows: shiftTableNumbers(n.rows, delta) }
    shifted++
  }
  return { nodes: out, shifted, delta }
}
