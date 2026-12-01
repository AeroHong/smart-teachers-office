/**
 * 시험 안내·Q&A 공개 페이지(포털 /exam-guide)의 글 형식과 Q&A 정리 — 순수 로직.
 *
 * 담당 선생님이 편집 칸에 쓰는 가벼운 글 형식:
 *   ## 소제목
 *   - 목록 항목
 *   | 칸 | 칸 |        ← 표 (첫 줄은 머리, |---| 줄은 무시)
 *   **굵게**
 *   ![설명](/images/사진.jpg)  ← 사진 한 줄(사이트 안 경로 /… 또는 https:// 주소만)
 *   빈 줄 = 문단 나눔
 * HTML은 해석하지 않는다(화면은 React 요소로만 그린다).
 */

/** **굵게** 를 [{ text, bold }] 조각으로 */
export function parseInline(text) {
  const out = []
  const re = /\*\*(.+?)\*\*/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), bold: false })
    out.push({ text: m[1], bold: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false })
  return out
}

const isTableLine = (l) => l.trim().startsWith('|')
const IMG_RE = /^!\[([^\]]*)\]\(((?:\/(?!\/)|https:\/\/)[^\s)]+)\)$/
const isImageLine = (l) => IMG_RE.test(l.trim())
const isRuleRow = (cells) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))

function splitRow(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

/**
 * 글 → 블록 목록
 * @returns {Array<{type:'h',text:string}|{type:'img',alt:string,src:string}|{type:'p',lines:string[]}|{type:'ul',items:string[]}|{type:'table',head:string[],rows:string[][]}>}
 */
export function parseGuideText(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const t = line.trim()
    if (!t) { i++; continue }
    if (t.startsWith('## ')) { blocks.push({ type: 'h', text: t.slice(3).trim() }); i++; continue }
    if (isImageLine(t)) { const [, alt, src] = t.match(IMG_RE); blocks.push({ type: 'img', alt, src }); i++; continue }
    if (isTableLine(line)) {
      const rows = []
      while (i < lines.length && isTableLine(lines[i])) {
        const cells = splitRow(lines[i])
        if (!isRuleRow(cells)) rows.push(cells)
        i++
      }
      const width = Math.max(...rows.map((r) => r.length))
      const pad = (r) => [...r, ...Array(width - r.length).fill('')]
      blocks.push({ type: 'table', head: pad(rows[0]), rows: rows.slice(1).map(pad) })
      continue
    }
    if (/^[-•]\s/.test(t)) {
      const items = []
      while (i < lines.length && /^[-•]\s/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•]\s+/, ''))
        i++
      }
      blocks.push({ type: 'ul', items })
      continue
    }
    const para = []
    while (i < lines.length) {
      const l = lines[i]
      const lt = l.trim()
      if (!lt || lt.startsWith('## ') || isTableLine(l) || isImageLine(lt) || /^[-•]\s/.test(lt)) break
      para.push(lt)
      i++
    }
    blocks.push({ type: 'p', lines: para })
  }
  return blocks
}

/** 검색어(띄어쓰기로 나눈 낱말이 모두 들어간 질문·답) */
export function filterQna(items, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return items
  return items.filter((it) => {
    const hay = `${it.category || ''} ${it.q || ''} ${it.a || ''}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** 주제별 묶음 — 주제는 처음 나온 순서(order 순으로 정렬된 목록 기준), 주제 없으면 '기타' */
/** 앞에 붙은 그림 글자(📅 ✏️ 등)를 뗀 이름 — 예전에 저장한 제목·주제도 같은 모양으로 보이게 */
export function plainLabel(text) {
  return String(text || '').replace(/^(?:[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]+\s*)+/u, '').trim()
}

const catName = (it) => plainLabel(it.category) || '기타'

export function groupQna(items) {
  const groups = []
  const byName = new Map()
  for (const it of [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    const name = catName(it)
    if (!byName.has(name)) {
      const g = { category: name, items: [] }
      byName.set(name, g)
      groups.push(g)
    }
    byName.get(name).items.push(it)
  }
  return groups
}

/**
 * 새 Q&A의 order — 같은 주제의 마지막 바로 뒤(주제가 처음이면 맨 뒤).
 * 사이 값이 없으면 앞뒤 평균을 쓴다(정수가 아니어도 된다).
 */
export function orderForNew(items, category) {
  const sorted = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const name = plainLabel(category) || '기타'
  const same = sorted.filter((it) => catName(it) === name)
  const max = sorted.length ? sorted[sorted.length - 1].order ?? 0 : 0
  if (!same.length) return max + 10
  const last = same[same.length - 1]
  const idx = sorted.indexOf(last)
  const next = sorted[idx + 1]
  return next ? ((last.order ?? 0) + (next.order ?? 0)) / 2 : (last.order ?? 0) + 10
}
