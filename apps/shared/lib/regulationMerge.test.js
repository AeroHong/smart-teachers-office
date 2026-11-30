/**
 * 개정안 통째 고치기(고친 hwpx 올리기·글로 고치기) 짝짓기 검증.
 *   node --test apps/shared/lib/regulationMerge.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { alignNodes, nodesToText, stripHistTail, textToNodes } from './regulationMerge.js'
import { diffNodes } from './regulationDiff.js'
import { parseRegulationBook } from './regulationParse.js'

let n = 0
const idGen = () => `x${++n}`

const BASE = [
  { id: 'c1', parent: null, type: 'chapter', num: '1', title: '총칙' },
  { id: 'a1', parent: 'c1', type: 'article', num: '1', title: '목적', text: '이 규정은 학업성적 관리에 필요한 사항을 정한다.', hist: [{ kind: '개정', date: '2025-03-01' }] },
  { id: 'a2', parent: 'c1', type: 'article', num: '2', title: '정의', text: '' },
  { id: 'p1', parent: 'a2', type: 'paragraph', num: '1', text: '"정기고사"란 {{ref:r1/a1}}에 따른 고사를 말한다.' },
  { id: 'p2', parent: 'a2', type: 'paragraph', num: '2', text: '수행평가는 과정을 평가한다.' },
  { id: 'i1', parent: 'p2', type: 'item', num: '1', text: '관찰' },
  { id: 'i2', parent: 'p2', type: 'item', num: '2', text: '면담' },
  { id: 't1', parent: 'a2', type: 'table', rows: [{ cells: [{ text: '구분' }, { text: '비율' }] }, { cells: [{ text: '지필' }, { text: '60' }] }] },
  { id: 'a3', parent: 'c1', type: 'article', num: '3', title: '시행', text: '공고한 날부터 시행한다.' },
  { id: 'ad', parent: null, type: 'addendum', date: '2025. 3. 1.' },
]
// 고정 링크는 「제1조」로 읽는다
const textOf = (x) => String(x.text || '').replace(/\{\{ref:[^}]+\}\}/g, '제1조')

test('그대로 되돌려 읽으면 바뀐 것이 없다(id·고정 링크·연혁 유지)', () => {
  const { text, tables } = nodesToText(BASE, { textOf })
  assert.match(text, /\[표 1\] 구분 \| 비율/)
  const parsed = textToNodes(text, tables, { idGen })
  const { nodes } = alignNodes(BASE, parsed.nodes, { textOf })
  assert.deepEqual(nodes.map((x) => x.id), BASE.map((x) => x.id))
  const d = diffNodes(BASE, nodes)
  assert.deepEqual([d.added, d.deleted, d.modified, d.moved], [[], [], [], []])
  assert.equal(nodes.find((x) => x.id === 'p1').text, BASE[3].text) // {{ref}} 그대로
  assert.deepEqual(nodes.find((x) => x.id === 'a1').hist, BASE[1].hist)
})

test('낱말 수정·항 추가·호 삭제·조 「삭제」를 알아본다', () => {
  const { text, tables } = nodesToText(BASE, { textOf })
  const edited = text
    .replace('과정을 평가한다.', '학습 과정을 평가한다.')
    .replace(/\n\s*2\. 면담/, '')
    .replace('제3조(시행) 공고한 날부터 시행한다.', '③ 평가 결과는 공개한다.\n제3조 삭제')
  const parsed = textToNodes(edited, tables, { idGen })
  const { nodes } = alignNodes(BASE, parsed.nodes, { textOf })
  const d = diffNodes(BASE, nodes, { textOf: (x) => textOf(x) })
  assert.deepEqual(d.modified, ['p2'])
  assert.ok(d.deleted.includes('i2'))
  assert.ok(d.deleted.includes('a3')) // 번호 유지 삭제
  assert.equal(nodes.find((x) => x.id === 'a3').deleted, true)
  const added = nodes.filter((x) => d.added.includes(x.id))
  assert.equal(added.length, 1)
  assert.equal(added[0].type, 'paragraph')
  assert.equal(added[0].parent, 'a2') // 새 항은 옛 조 밑으로
})

test('조 번호가 밀려도(사이에 새 조) 같은 조로 짝짓는다', () => {
  const { text, tables } = nodesToText(BASE, { textOf })
  const edited = text.replace('제2조(정의)', '제2조(용어)\n제3조(정의)').replace('제3조(시행)', '제4조(시행)')
  const { nodes } = alignNodes(BASE, textToNodes(edited, tables, { idGen }).nodes, { textOf })
  const a2 = nodes.find((x) => x.id === 'a2')
  assert.equal(a2.num, '3')
  assert.equal(a2.title, '정의')
  assert.equal(nodes.find((x) => x.id === 'a3').num, '4')
  assert.equal(nodes.filter((x) => x.type === 'article' && x.id.startsWith('x')).length, 1)
})

test('내려받은 한글 파일의 연혁 표시 「<개정 …>」는 바뀜으로 치지 않는다', () => {
  assert.equal(stripHistTail('정한다. <개정 2025.03.01.> <신설 2026.3.1.>'), '정한다.')
  const parsed = textToNodes('제1장 총칙\n제1조(목적) 이 규정은 학업성적 관리에 필요한 사항을 정한다. <개정 2025.03.01.>', [], { idGen })
  const { nodes } = alignNodes(BASE.slice(0, 2), parsed.nodes, { textOf })
  assert.equal(nodes[1].id, 'a1')
  assert.equal(nodes[1].text, BASE[1].text)
})

// ── 실제 규정집(있을 때만): 학업성적 관리 규정을 통째로 다시 읽어도 바뀐 것이 없어야 한다 ──
const DOCS = join(import.meta.dirname, '../../../codex-edu/docs')
const bookFile = existsSync(DOCS) && readdirSync(DOCS).find((f) => f.startsWith('2026학년도 규정집') && f.endsWith('.hwpx'))

test('실제 규정집: 모든 규정이 글로 고치기 왕복에서 그대로', { skip: !bookFile && '원본 규정집 없음' }, async () => {
  const zip = await JSZip.loadAsync(readFileSync(join(DOCS, bookFile)))
  const xml = await zip.file('Contents/section0.xml').async('string')
  const book = parseRegulationBook(xml, { idGen })
  for (const r of book.regulations) {
    const { text, tables } = nodesToText(r.nodes)
    const { nodes } = alignNodes(r.nodes, textToNodes(text, tables, { idGen }).nodes)
    const d = diffNodes(r.nodes, nodes)
    const changed = d.added.length + d.deleted.length + d.modified.length
    assert.equal(changed, 0, `${r.title}: 추가 ${d.added.length} 삭제 ${d.deleted.length} 수정 ${d.modified.length}`)
  }
})

test('표 칸 속성 순서가 달라도(Firestore에서 읽은 것) 바뀐 것이 아니다', () => {
  const a = [{ id: 't', parent: null, type: 'table', rows: [{ cells: [{ text: '구분', colSpan: 1, rowSpan: 2 }] }] }]
  const b = [{ id: 't', parent: null, type: 'table', rows: [{ cells: [{ rowSpan: 2, text: '구분', colSpan: 1 }] }] }]
  assert.deepEqual(diffNodes(a, b).modified, [])
})

test('사이에 호를 끼워 넣으면 그 호만 추가, 밀린 호는 번호만 바뀐다', () => {
  const old = [
    { id: 'p', parent: null, type: 'article', num: '1', title: '감독', text: '' },
    { id: 'h1', parent: 'p', type: 'item', num: '1', text: '감독교사는 고사 시작 10분 전에 입실한다.' },
    { id: 'h2', parent: 'p', type: 'item', num: '2', text: '고사 시작 전 학생들에게 시험지 매수와 문항수 등을 고지한다.' },
    { id: 'h3', parent: 'p', type: 'item', num: '3', text: '학생들에게 답안작성 요령과 지정된 필기도구 사용법을 사전에 지도하여야 한다.' },
  ]
  const text = '제1조(감독)\n1. 감독교사는 고사 시작 20분 전에 입실한다.\n2. 시험지 배부 전 학생의 소지품과 안경 등을 점검한다.\n3. 고사 시작 전 학생들에게 시험지 매수와 문항수 등을 고지한다.\n4. 학생들에게 답안작성 요령과 지정된 필기도구 사용법을 사전에 지도하여야 한다.'
  const { nodes } = alignNodes(old, textToNodes(text, [], { idGen }).nodes)
  const d = diffNodes(old, nodes)
  assert.deepEqual(d.modified.sort(), ['h1', 'h2', 'h3'].sort()) // h1 글, h2·h3 번호
  assert.equal(nodes.find((x) => x.id === 'h2').num, '3')
  assert.equal(d.added.length, 1)
  assert.match(nodes.find((x) => x.id === d.added[0]).text, /^시험지 배부 전/)
})

test('신구대조표: 표는 바뀐 항목 줄만 나온다(제38조 모양)', async () => {
  const { comparisonRows, rowsToText } = await import('./regulationDiff.js')
  const rows = (marks) => [
    { cells: [{ text: '구분', rowSpan: 2 }, { text: '항', rowSpan: 2 }, { text: '행 위 내 용', rowSpan: 2 }, { text: '징계 종류', colSpan: 2 }] },
    { cells: [{ text: '봉사' }, { text: '퇴학' }] },
    { cells: [{ text: '수업' }, { text: '24\n25\n26' }, { text: '늦는 학생\n태도 불량\n시험 거부' }, { text: marks }, { text: '0\n0\n0' }] },
  ]
  const art = { id: 'a', parent: null, type: 'article', num: '38', title: '징계의 기준', text: '' }
  const out = rowsToText(comparisonRows([art, { id: 't', parent: 'a', type: 'table', rows: rows('0\n0\n0') }], [art, { id: 't', parent: 'a', type: 'table', rows: rows('0\n\n0') }]))
  assert.match(out, /\[표\] 구분 \| 항 \| 행 위 내 용 \| 징계 종류/)
  assert.match(out, /수업 \| 25 \| 태도 불량 \| \[-0-\] \| 0/)
  assert.doesNotMatch(out, /24 \| 늦는 학생/) // 안 바뀐 줄은 (생 략)
})

test('신구대조표: 표 중간에 항목을 넣어 아래 번호가 모두 밀려도 새 항목·고친 줄만 나온다', async () => {
  const { comparisonRows, rowsToText } = await import('./regulationDiff.js')
  const head = { cells: [{ text: '구분' }, { text: '항' }, { text: '행위' }, { text: '봉사' }] }
  const row = (cat, nums, texts, marks) => ({ cells: [{ text: cat }, { text: nums.join('\n') }, { text: texts.join('\n') }, { text: marks.join('\n') }] })
  const art = { id: 'a', parent: null, type: 'article', num: '38', title: '징계', text: '' }
  const before = [art, { id: 't', parent: 'a', type: 'table', rows: [head, row('수업', ['1', '2', '3'], ['늦음', '부정행위', '거부'], ['0', '0', '0']), row('근태', ['4', '5'], ['지각', '결석'], ['0', '0'])] }]
  const after = [art, { id: 't', parent: 'a', type: 'table', rows: [head, row('수업', ['1', '2', '3', '4'], ['늦음', '부정행위(소지 포함)', '스마트기기 부정행위', '거부'], ['0', '0', '0', '0']), row('근태', ['5', '6'], ['지각', '결석'], ['0', '0'])] }]
  const out = rowsToText(comparisonRows(before, after))
  assert.match(out, /\{\+스마트기기 부정행위\+\}/)
  assert.match(out, /부정행위\{\+\(소지 포함\)\+\}/)
  assert.doesNotMatch(out, /거부/) // 3 → 4로 번호만 밀린 줄은 (생 략)
  assert.doesNotMatch(out, /지각/) // 다음 분류도 번호만 밀림
})
