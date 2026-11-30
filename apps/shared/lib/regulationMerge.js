/**
 * 개정안 통째 고치기 — 고친 한글(hwpx) 파일이나 「글로 고치기」에서 새로 읽은 조문을 지금 개정안 조문과 짝짓는다 (Codex-Edu, 2026-11).
 *
 * 새로 읽은 노드는 id가 모두 새것이라 그대로 넣으면 전부 「삭제 + 신설」이 된다. 그래서
 *   1) 글이 똑같은 노드끼리 문서 순서대로 먼저 짝짓고(LCS),
 *   2) 그 사이 남은 노드는 같은 종류끼리 글이 닮았으면(낱자 2개 묶음 겹침) 「수정」으로 짝짓고,
 *   3) 짝이 없는 새 노드는 「추가」, 짝이 없는 옛 노드는 빠진 것(삭제)으로 둔다.
 * 짝지은 노드는 옛 id·연혁(hist)·고정 링크를 그대로 갖는다 — 글이 그대로면 옛 글({{ref:…}} 포함)을 남긴다.
 *
 * 「글로 고치기」 글 모양: 노드 하나가 한 줄(깊이만큼 들여 씀), 표는 「[표 n] …」 한 줄.
 */
import { nodeLine, tableText } from './regulationTree.js'
import { makeNodeId, parseRegulation } from './regulationParse.js'
import { tableKey } from './regulationDiff.js'

const CONTENT = ['type', 'num', 'branch', 'title', 'text', 'date', 'rows', 'deleted']

// 내려받은 한글 파일에 붙어 나오는 연혁 표시 「<개정 2026.3.1.>」
const RE_HIST_TAIL = /(?:\s*<\s*(?:신\s*설|개\s*정|삭\s*제|전부\s*개정|일부\s*개정|본조\s*신설|제\s*정)[^<>]*>)+\s*$/
export const stripHistTail = (s) => String(s || '').replace(RE_HIST_TAIL, '')
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim()
const RE_DELETED = /^삭\s*제\.?$/

/** 비교에 쓰는 한 줄 — 번호까지 포함, 연혁 표시·띄어쓰기 차이는 무시 */
function lineKey(n, text) {
  if (n.type === 'table') return `table|${norm(tableText(n))}`
  return `${n.type}|${norm(stripHistTail(nodeLine({ ...n, text })))}`
}

/** 번호를 뺀 글(닮음 비교용) */
function bodyOf(n, text) {
  if (n.type === 'table') return norm(tableText(n))
  if (n.deleted) return '삭제'
  return norm(`${n.title || ''} ${n.date || ''} ${stripHistTail(text)}`)
}

function bigrams(s) {
  const g = new Map()
  for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1) }
  return g
}
/** 0~1 — 낱자 2개 묶음의 겹침(Dice) */
export function textSimilarity(a, b) {
  const A = a.replace(/\s/g, ''); const B = b.replace(/\s/g, '')
  if (A === B) return 1
  if (A.length < 2 || B.length < 2) return 0
  const ga = bigrams(A); const gb = bigrams(B)
  let n = 0
  for (const [k, c] of ga) n += Math.min(c, gb.get(k) || 0)
  return (2 * n) / (A.length - 1 + B.length - 1)
}

/** 새로 읽은 조·항·호의 「삭제」(법령식 번호 유지 삭제)를 deleted 표시로 */
export function normalizeParsed(nodes) {
  return nodes.map((n) => {
    if (!['article', 'paragraph', 'item'].includes(n.type)) return n
    const t = norm(stripHistTail(n.text))
    if (n.type === 'article' && n.title) return n
    return RE_DELETED.test(t) ? { ...n, text: '', deleted: true } : n
  })
}

/** 같은 글끼리 문서 순서대로 짝(LCS) — [[i, j], …] */
function lcsPairs(A, B) {
  const n = A.length; const m = B.length
  if (!n || !m) return []
  if (n * m > 16_000_000) {
    // 너무 크면 앞뒤로 같은 것만 — 실제 규정(조문 천여 줄)에서는 오지 않는다
    const out = []
    let i = 0
    while (i < n && i < m && A[i] === B[i]) { out.push([i, i]); i++ }
    return out
  }
  const W = m + 1
  const L = new Uint16Array((n + 1) * W)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1])
  }
  const out = []
  let i = 0; let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push([i, j]); i++; j++ }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) i++
    else j++
  }
  return out
}

/**
 * 새로 읽은 노드를 옛 노드에 맞춘다.
 * @param {object[]} oldNodes 지금 개정안 노드
 * @param {object[]} newNodes 새로 읽은 노드(id는 새것, parent는 그 안에서 맞음)
 * @param {{ textOf?: (node) => string }} [opts] 옛 노드 글을 읽는 법(고정 링크를 글자로 풀기) — 새 노드는 글 그대로
 * @returns {{ nodes: object[], matched: number }}
 */
export function alignNodes(oldNodes, newNodes, { textOf = (n) => n.text || '' } = {}) {
  const oldText = oldNodes.map((n) => (n.text ? textOf(n) : ''))
  newNodes = joinSplitLines(oldNodes, oldText, newNodes)
  const newText = newNodes.map((n) => n.text || '')
  const A = oldNodes.map((n, i) => lineKey(n, oldText[i]))
  const B = newNodes.map((n, j) => lineKey(n, newText[j]))
  const pairOf = new Map() // 새 j → 옛 i
  const anchors = lcsPairs(A, B)
  for (const [i, j] of anchors) pairOf.set(j, i)

  // 짝 사이 틈 차례로 훑기
  const eachGap = (fn) => {
    const pairs = [...pairOf].map(([j, i]) => [i, j]).sort((x, y) => x[1] - y[1])
    const bounds = [[-1, -1], ...pairs, [oldNodes.length, newNodes.length]]
    for (let k = 0; k < bounds.length - 1; k++) {
      const [i0, j0] = bounds[k]; const [i1, j1] = bounds[k + 1]
      if (i1 - i0 > 1 && j1 - j0 > 1) fn(i0 + 1, i1, j0 + 1, j1)
    }
  }
  const BA = oldNodes.map((n, i) => `${n.type}|${bodyOf(n, oldText[i])}`)
  const BB = newNodes.map((n, j) => `${n.type}|${bodyOf(n, newText[j])}`)

  // 2) 글은 같고 번호만 밀린 것(사이에 호를 끼워 넣음 등) — 번호를 뺀 글로 다시 LCS
  eachGap((i0, i1, j0, j1) => {
    for (const [i, j] of lcsPairs(BA.slice(i0, i1), BB.slice(j0, j1))) if (BA[i0 + i].length > 8) pairOf.set(j0 + j, i0 + i)
  })

  // 3) 남은 것 — 같은 종류이고 글이 닮았으면 수정으로. 점수 높은 짝부터, 순서가 엇갈리지 않게
  const score = (i, j) => {
    const a = oldNodes[i]; const b = newNodes[j]
    if (a.type !== b.type) return 0
    const ab = bodyOf(a, oldText[i]); const bb = bodyOf(b, newText[j])
    let s = !ab && !bb ? 0.6 : textSimilarity(ab, bb)
    const sameNum = (a.num ?? '') === (b.num ?? '') && (a.branch ?? '') === (b.branch ?? '')
    if (sameNum) s += 0.1
    // 「제3조 삭제」 — 같은 번호를 삭제로 바꾸거나 되살린 것
    if (sameNum && a.num && (a.deleted || b.deleted)) s = Math.max(s, 0.8)
    // 조는 제목이 같으면 본문을 많이 고쳐도 같은 조
    if (a.type === 'article' && a.title && a.title === b.title) s += 0.3
    return s
  }
  eachGap((i0, i1, j0, j1) => {
    const cands = []
    for (let j = j0; j < j1; j++) for (let i = Math.max(i0, i0 + (j - j0) - 60); i < i1 && i < i0 + (j - j0) + 60; i++) {
      const s = score(i, j)
      if (s >= 0.5) cands.push([s, i, j])
    }
    cands.sort((x, y) => y[0] - x[0])
    const took = []
    for (const [, i, j] of cands) {
      if (took.some(([ti, tj]) => ti === i || tj === j || (ti < i) !== (tj < j))) continue
      took.push([i, j]); pairOf.set(j, i)
    }
  })

  const idOf = new Map()
  newNodes.forEach((b, j) => idOf.set(b.id, pairOf.has(j) ? oldNodes[pairOf.get(j)].id : b.id))
  // 새 노드의 조상(옛 id 기준) — 번호 없는 문단·표의 자리 판단용
  const newParentOf = new Map(newNodes.map((b) => [idOf.get(b.id), b.parent ? idOf.get(b.parent) ?? null : null]))
  const isAncestor = (anc, id) => { for (let p = id; p; p = newParentOf.get(p)) if (p === anc) return true; return false }
  const nodes = newNodes.map((b, j) => {
    let parent = b.parent ? idOf.get(b.parent) ?? null : null
    // 번호 없는 문단·표는 읽을 때 가장 깊은 자리에 붙는다 — 옛 자리(그 위 단계)가 그대로 있으면 옛 자리에
    if (pairOf.has(j) && (b.type === 'text' || b.type === 'table')) {
      const was = oldNodes[pairOf.get(j)].parent ?? null
      if (was !== parent && (was === null || isAncestor(was, parent))) parent = was
    }
    if (!pairOf.has(j)) {
      const out = { ...b, parent }
      if (out.text) out.text = stripHistTail(out.text).trim()
      return out
    }
    const i = pairOf.get(j)
    const a = oldNodes[i]
    // 글이 똑같으면 옛 노드 그대로(표 칸 앞 공백 같은 작은 차이도 옛 것을 둔다)
    if (A[i] === B[j]) return { ...a, parent }
    const out = { ...a }
    for (const f of CONTENT) delete out[f]
    for (const f of CONTENT) if (b[f] !== undefined && b[f] !== '' && b[f] !== false) out[f] = b[f]
    // 옛 노드에 있던 빈 값 필드(text: '' 등)는 모양을 맞춰 둔다
    for (const f of ['text', 'title', 'num', 'date']) if (a[f] !== undefined && out[f] === undefined) out[f] = ''
    if (b.type === 'table') out.rows = tableKey(a.rows) === tableKey(b.rows) ? a.rows : b.rows
    if (a.text !== undefined || b.text !== undefined) {
      const same = norm(stripHistTail(oldText[i])) === norm(stripHistTail(newText[j]))
      if (same || b.deleted) out.text = a.text ?? ''
      else out.text = RE_HIST_TAIL.test(oldText[i]) ? newText[j] : stripHistTail(newText[j]).trim()
    }
    if (!b.deleted) delete out.deleted
    return { ...out, id: a.id, parent }
  })
  return { nodes, matched: pairOf.size }
}

/**
 * 한 노드 안의 줄바꿈은 한글에서 문단 여러 개가 되어, 다시 읽으면 「첫 줄 + 번호 없는 문단들」로 나뉜다.
 * 이어 붙인 글이 옛 노드(줄바꿈 있는 것)와 같으면 다시 한 노드로 합친다.
 */
function joinSplitLines(oldNodes, oldText, newNodes) {
  const multi = new Map() // 열쇠 → 줄 수
  oldNodes.forEach((n, i) => { if (oldText[i].includes('\n')) multi.set(lineKey(n, oldText[i]), oldText[i].split('\n').length) })
  if (!multi.size) return newNodes
  const maxLines = Math.max(...multi.values())
  const out = []
  for (let j = 0; j < newNodes.length; j++) {
    const b = newNodes[j]
    let took = 0
    if (b.type !== 'table' && b.text !== undefined) {
      for (let k = 1; k < maxLines && j + k < newNodes.length; k++) {
        const c = newNodes[j + k]
        if (c.type !== 'text') break
        const text = newNodes.slice(j, j + k + 1).map((x) => x.text).join('\n')
        if (multi.has(lineKey(b, text))) { took = k; out.push({ ...b, text }); break }
      }
    }
    if (!took) out.push(b)
    j += took
  }
  return out
}

const RE_HISTORY_LINE = /(제\s*[·ㆍ]?\s*정|개\s*정|전부\s*개정|일부\s*개정)\s*[:：]?\s*\d{4}\s*[.\-년]/

/**
 * 고친 한글 파일 올리기 — alignNodes + 규정 앞머리 정리.
 * 내려받은 파일 맨 앞의 규정 제목·「제정 … 개정 …」 줄은 버리고, 옛 앞머리(제·개정 정보·전문 등)가 빠졌으면 되살린다.
 * @param {{ textOf?, title?: string }} [opts]
 */
export function alignUpload(oldNodes, newNodes, { textOf, title = '' } = {}) {
  const { nodes, matched } = alignNodes(oldNodes, newNodes, { textOf })
  const oldIds = new Set(oldNodes.map((n) => n.id))
  const isLead = (n) => !n.parent && n.type === 'text'
  const titleKey = norm(title).replace(/\s/g, '')
  let lead = 0
  while (lead < nodes.length && isLead(nodes[lead])) lead++
  const kept = nodes.filter((n, k) => {
    if (k >= lead || oldIds.has(n.id)) return true
    const t = norm(n.text).replace(/\s/g, '')
    return !(titleKey && (t === titleKey || t.endsWith(titleKey))) && !RE_HISTORY_LINE.test(n.text)
  })
  const ids = new Set(kept.map((n) => n.id))
  const oldLead = []
  for (const n of oldNodes) { if (!isLead(n)) break; if (!ids.has(n.id)) oldLead.push(n) }
  return { nodes: [...oldLead, ...kept], matched }
}

// ── 글로 고치기 ─────────────────────────────────────────────────

/**
 * 노드 → 글(한 노드 한 줄). 표는 「[표 n] 첫 줄 요약」.
 * @returns {{ text: string, tables: object[] }} tables[n-1]이 [표 n]
 */
export function nodesToText(nodes, { textOf = (n) => n.text || '' } = {}) {
  const depth = new Map()
  const tables = []
  const lines = []
  for (const n of nodes) {
    const d = n.parent ? (depth.get(n.parent) ?? 0) + 1 : 0
    depth.set(n.id, d)
    const pad = '  '.repeat(Math.min(d, 6))
    if (n.type === 'table') {
      tables.push(n)
      const head = (n.rows?.[0]?.cells || []).map((c) => norm(c.text)).join(' | ').slice(0, 50)
      lines.push(`${pad}[표 ${tables.length}] ${head}`)
      continue
    }
    const t = n.text ? textOf(n) : ''
    lines.push(pad + nodeLine({ ...n, text: t }).replace(/\s*\n\s*/g, ' '))
  }
  return { text: lines.join('\n'), tables }
}

const RE_TABLE_LINE = /^\[표\s*(\d+)\]/

/**
 * 글 → 노드(새 id). 표 줄은 tables에서 원래 표를 가져온다(없는 번호는 버린다).
 * @returns {{ nodes: object[], warnings: string[] }}
 */
export function textToNodes(text, tables = [], { idGen = makeNodeId } = {}) {
  const blocks = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    const t = raw.trim()
    if (!t) continue
    const tm = t.match(RE_TABLE_LINE)
    if (tm) {
      const tb = tables[Number(tm[1]) - 1]
      if (tb) blocks.push({ type: 'table', rows: tb.rows })
      continue
    }
    blocks.push({ type: 'p', text: t })
  }
  const { nodes, warnings } = parseRegulation(blocks, { idGen })
  return { nodes: normalizeParsed(nodes), warnings }
}

