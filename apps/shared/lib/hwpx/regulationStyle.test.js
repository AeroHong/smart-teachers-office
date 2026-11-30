/**
 * 규정집 한글 서식(스타일) 검증.
 *   node --test apps/shared/lib/hwpx/regulationStyle.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RC, RP, RS, regulationHeaderXml, rpara, rrun } from './regulationStyle.js'

const template = readFileSync(join(import.meta.dirname, 'template/header.xml'), 'utf8')
const h = regulationHeaderXml(template)
const count = (re) => (h.match(re) || []).length

test('한컴바탕·한컴 산뜻돋움 두 글꼴만 쓴다', () => {
  const faces = new Set([...h.matchAll(/face="([^"]+)"/g)].map((m) => m[1]))
  assert.deepEqual([...faces], ['한컴바탕', '한컴 산뜻돋움'])
})

test('목록 개수(itemCnt)가 실제 항목 수와 같다', () => {
  for (const [list, item] of [['charProperties', 'charPr'], ['paraProperties', 'paraPr'], ['styles', 'style']]) {
    const cnt = Number(h.match(new RegExp(`<hh:${list} itemCnt="(\\d+)"`))[1])
    assert.equal(cnt, count(new RegExp(`<hh:${item} `, 'g')), list)
  }
  assert.equal(count(/<hh:charPr /g), Object.keys(RC).length)
  assert.equal(count(/<hh:paraPr /g), Object.keys(RP).length)
})

test('장·조·항·호·목 스타일이 있고 바탕글이 0번이다', () => {
  for (const name of ['바탕글', '규정 제목', '장', '절', '조', '항', '호', '목', '부칙', '표 머리', '표 본문', '신구 본문', '조 제목', '고친 부분', '지운 부분']) assert.ok(RS[name], name)
  assert.equal(RS['바탕글'].id, 0)
  assert.match(h, /<hh:style id="6" type="PARA" name="항"/)
})

test('내어쓰기는 음수 intent, 옛 단위는 두 배', () => {
  const pr = h.match(new RegExp(`<hh:paraPr id="${RP.para}"[\\s\\S]*?</hh:paraPr>`))[0]
  assert.match(pr, /<hp:case[^>]*><hh:margin><hc:intent value="-1300"/)
  assert.match(pr, /<hp:default><hh:margin><hc:intent value="-2600"/)
})

test('문단은 스타일 ID와 문단 모양을 함께 가리킨다', () => {
  assert.equal(rpara('항', '① 가'), `<hp:p id="0" paraPrIDRef="${RP.para}" styleIDRef="${RS['항'].id}" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${RC.body}"><hp:t>① 가</hp:t></hp:run></hp:p>`)
  assert.match(rpara('표 본문', [rrun(RC.td, 'a<b')], { para: RP.tdLeft }), new RegExp(`paraPrIDRef="${RP.tdLeft}".*a&lt;b`))
  assert.match(rpara('조', ['']), /<hp:run charPrIDRef="\d+"\/>/) // 빈 문단도 run 하나
  assert.throws(() => rpara('없음', ''))
})
