/**
 * 시험 안내 글 형식·Q&A 정리 검증.
 *   node --test apps/shared/lib/examGuideText.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { plainLabel, filterQna, groupQna, orderForNew, parseGuideText, parseInline } from './examGuideText.js'

test('굵게 조각', () => {
  assert.deepEqual(parseInline('개인 샤프는 **절대 금지**입니다.'), [
    { text: '개인 샤프는 ', bold: false }, { text: '절대 금지', bold: true }, { text: '입니다.', bold: false },
  ])
  assert.deepEqual(parseInline('그냥 글'), [{ text: '그냥 글', bold: false }])
})

test('소제목·문단·목록·표', () => {
  const b = parseGuideText('## 제목\n첫 줄\n둘째 줄\n\n- 가\n- 나\n| 날짜 | 과목 |\n|---|---|\n| 12.14. | 공통수학2 |\n| 12.15. |')
  assert.deepEqual(b, [
    { type: 'h', text: '제목' },
    { type: 'p', lines: ['첫 줄', '둘째 줄'] },
    { type: 'ul', items: ['가', '나'] },
    { type: 'table', head: ['날짜', '과목'], rows: [['12.14.', '공통수학2'], ['12.15.', '']] },
  ])
})

test('HTML은 글자 그대로 둔다', () => {
  assert.deepEqual(parseGuideText('<script>x</script>'), [{ type: 'p', lines: ['<script>x</script>'] }])
})

const qna = [
  { id: '1', category: '필기구', q: '샤프는 안 되나요?', a: '절대 금지', order: 10 },
  { id: '2', category: '가방', q: '가방은?', a: '복도로 제출', order: 20 },
  { id: '3', category: '필기구', q: '지우개 달린 연필?', a: '지우개는 배부', order: 15 },
  { id: '4', category: '', q: '기타 질문', a: '답', order: 30 },
]

test('주제별 묶음은 order 순, 주제 없으면 기타', () => {
  const g = groupQna(qna)
  assert.deepEqual(g.map((x) => x.category), ['필기구', '가방', '기타'])
  assert.deepEqual(g[0].items.map((x) => x.id), ['1', '3'])
})

test('검색은 낱말이 모두 들어간 것만', () => {
  assert.deepEqual(filterQna(qna, '연필 지우개').map((x) => x.id), ['3'])
  assert.deepEqual(filterQna(qna, '복도').map((x) => x.id), ['2'])
  assert.equal(filterQna(qna, '  ').length, 4)
})

test('새 Q&A는 같은 주제 끝에', () => {
  assert.equal(orderForNew(qna, '필기구'), 17.5) // 15와 20 사이
  assert.equal(orderForNew(qna, '가방'), 25)
  assert.equal(orderForNew(qna, '새 주제'), 40)
  assert.equal(orderForNew([], '아무거나'), 10)
})

test('그림 글자를 뗀 이름 — 예전 주제와 새 주제가 한 묶음', () => {
  assert.equal(plainLabel('📅 시험 시간표 (1학년)'), '시험 시간표 (1학년)')
  assert.equal(plainLabel('⚠️ 부정행위 유형과 처리'), '부정행위 유형과 처리')
  assert.equal(plainLabel('✏️ 필기구'), '필기구')
  assert.equal(plainLabel('2026 기말'), '2026 기말')
  const g = groupQna([{ id: 'a', category: '✏️ 필기구', order: 1 }, { id: 'b', category: '필기구', order: 2 }])
  assert.equal(g.length, 1)
  assert.equal(g[0].category, '필기구')
})

test('사진 한 줄 — 사이트 안 경로나 https만, 나머지는 글로', () => {
  const b = parseGuideText('위 글\n![필기구 세트](/images/exam-guide/pen-kit.jpg)\n아래 글')
  assert.deepEqual(b.map((x) => x.type), ['p', 'img', 'p'])
  assert.deepEqual(b[1], { type: 'img', alt: '필기구 세트', src: '/images/exam-guide/pen-kit.jpg' })
  assert.equal(parseGuideText('![a](https://x.test/a.png)')[0].type, 'img')
  for (const bad of ['![a](javascript:alert(1))', '![a](//evil.test/a.png)', '![a](http://x.test/a.png)']) {
    assert.equal(parseGuideText(bad)[0].type, 'p', bad)
  }
})
