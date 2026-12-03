/**
 * 연수 서명부 — 로그인 없이 서명 공용 로직 검증.
 *   node --test apps/shared/lib/trainingSign.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import {
  memberKey, findMember, newGuestToken, guestSignOpen, signUrl, validSignatureData,
  deviceGroups, signedOnDevice, publicMembers, circled,
} from './trainingSign.js'

const members = [
  { uid: 'u1', name: '김하나', email: 'a@s.kr', staffType: '교사' },
  { uid: null, name: '외부강사', email: '', staffType: '' },
  { uid: null, name: '손님', email: 'G@x.com', staffType: '' },
]

test('명단 열쇠 — uid, 없으면 이름·이메일 고정 열쇠', () => {
  assert.equal(memberKey(members[0]), 'u1')
  const k = memberKey(members[1])
  assert.match(k, /^x_[0-9a-z]+$/)
  assert.equal(memberKey({ name: ' 외부강사 ', email: '' }), k)          // 앞뒤 공백 무시
  assert.notEqual(memberKey(members[2]), k)
  assert.equal(memberKey({ name: '손님', email: 'g@x.com' }), memberKey(members[2]))   // 이메일 대소문자 무시
  assert.equal(findMember(members, k).name, '외부강사')
  assert.equal(findMember(members, 'nope'), null)
})

test('로그인 없이 서명받기 — 켜짐·열쇠·마감, QR 주소', () => {
  const t = { status: 'open', guestSign: { enabled: true, token: 'abc' } }
  assert.equal(guestSignOpen(t, 'abc'), true)
  assert.equal(guestSignOpen(t, 'xyz'), false)
  assert.equal(guestSignOpen(t, ''), false)
  assert.equal(guestSignOpen({ ...t, status: 'closed' }, 'abc'), false)
  assert.equal(guestSignOpen({ ...t, guestSign: { enabled: false, token: 'abc' } }, 'abc'), false)
  assert.equal(signUrl('https://h', 'seonyoo-hs', 'T1', t), 'https://h/training/T1/sign?s=seonyoo-hs&k=abc')
  assert.equal(signUrl('https://h', 'seonyoo-hs', 'T1', {}), 'https://h/training/T1/sign')
  const tok = newGuestToken()
  assert.equal(tok.length, 24)
  assert.notEqual(tok, newGuestToken())
})

test('서명 이미지 검사', () => {
  assert.equal(validSignatureData(`data:image/png;base64,${'A'.repeat(200)}`), true)
  assert.equal(validSignatureData('data:image/jpeg;base64,AAAA'), false)
  assert.equal(validSignatureData(`data:image/png;base64,${'A'.repeat(400000)}`), false)
  assert.equal(validSignatureData(null), false)
})

test('같은 기기 묶음 — 2명 이상만 번호', () => {
  const k2 = memberKey(members[1])
  const k3 = memberKey(members[2])
  const map = { u1: { via: 'guest', device: 'd1' }, [k2]: { via: 'guest', device: 'd1' }, [k3]: { via: 'guest', device: 'd2' }, u9: { via: 'login' } }
  const g = deviceGroups(map)
  assert.deepEqual(g.u1, { group: 1, size: 2 })
  assert.deepEqual(g[k2], { group: 1, size: 2 })
  assert.equal(g[k3], undefined)
  assert.equal(g.u9, undefined)
  const t = { members, signedMap: map }
  assert.deepEqual(signedOnDevice(t, 'd1').sort(), ['김하나', '외부강사'])
  assert.deepEqual(signedOnDevice(t, ''), [])
  assert.equal(circled(1), '①')
  assert.equal(circled(21), '(21)')
})

test('QR 화면 명단 — 이메일·uid 없이 이름·구분·서명 여부', () => {
  const t = { members, signedMap: { u1: { via: 'login' } } }
  const p = publicMembers(t)
  assert.deepEqual(p[0], { key: 'u1', name: '김하나', staffType: '교사', signed: true })
  assert.equal(p[1].signed, false)
  assert.ok(!('email' in p[0]) && !('uid' in p[0]))
})

test('Cloud Function(functions/trainingGuestSign.js)과 같은 규칙', (t0) => {
  let core
  try { core = createRequire(import.meta.url)('../../../functions/trainingGuestSign.js')._core } catch (e) {
    // functions/node_modules가 없는 PC(설치 전)는 건너뛴다
    if (e.code === 'MODULE_NOT_FOUND') { t0.skip('functions 패키지 미설치'); return }
    throw e
  }
  for (const m of [...members, { name: '홍 길동', email: 'X@Y.kr' }, {}]) assert.equal(core.memberKey(m), memberKey(m))
  const t = { status: 'open', guestSign: { enabled: true, token: 'abc' } }
  for (const [tr, k] of [[t, 'abc'], [t, 'x'], [{ ...t, status: 'closed' }, 'abc']]) assert.equal(core.guestSignOpen(tr, k), guestSignOpen(tr, k))
  for (const s of [`data:image/png;base64,${'A'.repeat(200)}`, 'data:image/jpeg;base64,AA', null]) assert.equal(core.validSignatureData(s), validSignatureData(s))
})
