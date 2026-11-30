/**
 * 표 고치기 도우미 검증.
 *   node --test apps/shared/lib/regulationTable.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { alignRowToNumbers, analyzeTable, cellLines, insertLine, isSplitCell, removeLine, setLine, tableLines } from './regulationTable.js'

// 학생생활지도 규정 제38조 징계 기준표 모양(줄인 것)
const T38 = [
  { cells: [{ text: '구분', rowSpan: 2 }, { text: '항', rowSpan: 2 }, { text: '행 위 내 용', rowSpan: 2 }, { text: '징계 종류', colSpan: 3 }] },
  { cells: [{ text: '학교 내 봉사' }, { text: '사회\n봉사' }, { text: '퇴학\n처분' }] },
  { cells: [{ text: '예절' }, { text: '1\n2\n3' }, { text: '예의가 바르지 못한 학생\n용의가 바르지 못한 학생\n언행이 불손한 학생' }, { text: '0\n0\n0' }, { text: '0\n\n0' }, { text: '0' }] },
  { cells: [{ text: '준법' }, { text: '6\n7\n8\n\n9' }, { text: '가\n나\n다\n라' }, { text: '0\n0' }, { text: '0\n0\n0\n0' }, { text: '0\n0\n0\n0\n0' }] },
]

test('줄 다루기 — 끝 빈 줄 정리, 넣기·빼기·고치기', () => {
  assert.deepEqual(cellLines('a\nb\n\n'), ['a', 'b'])
  assert.equal(setLine('a', 3, '0'), 'a\n\n\n0')
  assert.equal(setLine('a\n\n0', 2, ''), 'a')
  assert.equal(insertLine('1\n2\n3', 1), '1\n\n2\n3')
  assert.equal(insertLine('1\n2', 5), '1\n2')
  assert.equal(removeLine('6\n7\n8\n\n9', 3), '6\n7\n8\n9')
})

test('제38조 모양: 머리 2행, 줄 격자, 열 종류, 어긋난 줄 찾기', () => {
  const a = analyzeTable(T38)
  assert.equal(a.cols, 6)
  assert.equal(a.headerRows, 2)
  assert.equal(a.lineMode, true)
  assert.deepEqual(a.colKind, ['text', 'num', 'text', 'mark', 'mark', 'mark'])
  assert.equal(a.markSymbol[3], '0')
  assert.deepEqual(a.rowLines, [1, 1, 3, 5])
  assert.equal(a.mismatch[2], null)
  assert.deepEqual(a.mismatch[3], [{ col: 1, lines: 5 }, { col: 2, lines: 4 }]) // 항 5줄 · 내용 4줄
  // 「준법」은 한 줄이라 세로로 합쳐 보이고, 표시 칸은 한 줄이어도 펼친다
  assert.equal(isSplitCell('준법', 'text', 5), false)
  assert.equal(isSplitCell('0', 'mark', 5), true)
})

test('본문에 세로 병합이 있으면 줄 격자로 펼치지 않는다', () => {
  const a = analyzeTable([
    { cells: [{ text: '구분' }, { text: '내용' }] },
    { cells: [{ text: '가', rowSpan: 2 }, { text: '1\n2' }] },
    { cells: [{ text: '3' }] },
  ])
  assert.equal(a.lineMode, false)
  assert.deepEqual(a.rowLines, [1, 1, 1])
})

test('번호에 맞추기 — 번호 칸 빈 줄 자리에 내용 칸도 빈 줄', () => {
  const row = T38[3].cells
  const out = alignRowToNumbers(row, ['text', 'num', 'text', 'mark', 'mark', 'mark'])
  assert.equal(out[2].text, '가\n나\n다\n\n라')
  assert.equal(out[3].text, row[3].text) // 표시 칸은 그대로
  assert.equal(alignRowToNumbers(T38[2].cells, ['text', 'num', 'text', 'mark', 'mark', 'mark']), null) // 이미 맞음
})

test('표 논리 줄 — 머리 행 + 펼친 줄(분류 칸은 줄마다)', () => {
  const lines = tableLines(T38)
  assert.equal(lines[0].text, '구분 | 항 | 행 위 내 용 | 징계 종류')
  assert.equal(lines[0].head, true)
  assert.equal(lines[2].text, '예절 | 1 | 예의가 바르지 못한 학생 | 0 | 0 | 0')
  assert.equal(lines[3].text, '예절 | 2 | 용의가 바르지 못한 학생 | 0 |  | ')
})
