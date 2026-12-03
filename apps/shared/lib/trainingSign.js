/**
 * 연수 서명부 — 로그인 없이 서명(QR) 공용 로직. React·Firebase에 의존하지 않는다(포털·Cloud Functions 공용, 테스트 대상).
 *
 * 명단 한 사람의 열쇠(memberKey)
 *   - 계정이 있는 구성원: uid (서명 문서 id = uid — 예전 서명과 그대로 맞는다)
 *   - 직접 입력한 외부 인원: 'x_' + 이름·이메일 해시. uid가 없어 예전에는 서명할 수 없었고 비고가 notes[null]로 겹쳤다
 *
 * 연수 문서 요약 signedMap: { [memberKey]: { via: 'login'|'guest', device?: 기기 번호 } }
 *   서명할 때마다 같이 고쳐 signedCount = 키 개수. QR 화면은 이 요약만 읽어 서명 여부·같은 기기를 판단한다
 *   (서명 이미지가 든 signatures 하위 문서를 매번 읽지 않는다).
 * 로그인 없이 서명받기 guestSign: { enabled: bool, token: 무작위 문자열 } — 주관자가 연수마다 켠다.
 */

/** 문자열 해시(FNV-1a 32bit) → 36진수 */
function hash36(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** 명단 한 사람의 열쇠 — uid, 없으면 이름·이메일로 만든 고정 열쇠 */
export function memberKey(m) {
  if (m?.uid) return String(m.uid)
  const name = String(m?.name || '').trim()
  const email = String(m?.email || '').trim().toLowerCase()
  return `x_${hash36(`${name}|${email}`)}`
}

/** 명단에서 열쇠로 한 사람 찾기 */
export function findMember(members, key) {
  return (members || []).find((m) => memberKey(m) === key) || null
}

/** 무작위 열쇠(QR 주소용) */
export function newGuestToken() {
  const a = new Uint8Array(16)
  globalThis.crypto.getRandomValues(a)
  return [...a].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
}

/** 로그인 없이 서명받기가 지금 가능한가(켜짐·열쇠 맞음·마감 아님) */
export function guestSignOpen(training, token) {
  const g = training?.guestSign
  return !!(g?.enabled && g.token && token && g.token === token && training.status !== 'closed')
}

/** QR 주소 — 로그인 없이 서명받기가 켜져 있으면 학교·열쇠를 붙인다 */
export function signUrl(origin, schoolId, trainingId, training) {
  const base = `${origin}/training/${trainingId}/sign`
  const g = training?.guestSign
  return g?.enabled && g.token ? `${base}?s=${encodeURIComponent(schoolId)}&k=${encodeURIComponent(g.token)}` : base
}

/** 서명 이미지 검사 — PNG dataURL, 크기 제한 */
export const MAX_SIGNATURE_LENGTH = 300_000
export function validSignatureData(s) {
  return typeof s === 'string' && s.startsWith('data:image/png;base64,') && s.length > 100 && s.length <= MAX_SIGNATURE_LENGTH
}

/**
 * 같은 기기에서 여러 사람이 서명한 묶음. 기기 번호가 같은 서명이 2명 이상인 것만, 번호(①②…)를 붙인다.
 * @param signedMap { [key]: { device } }
 * @returns { [memberKey]: { group: 1부터, size } }
 */
export function deviceGroups(signedMap) {
  const byDevice = new Map()
  for (const [key, v] of Object.entries(signedMap || {})) {
    if (!v?.device) continue
    if (!byDevice.has(v.device)) byDevice.set(v.device, [])
    byDevice.get(v.device).push(key)
  }
  const out = {}
  let n = 0
  for (const keys of [...byDevice.values()].filter((k) => k.length >= 2).sort((a, b) => a[0].localeCompare(b[0]))) {
    n++
    for (const k of keys) out[k] = { group: n, size: keys.length }
  }
  return out
}

/** 이 기기 번호로 이미 서명한 명단 이름들 */
export function signedOnDevice(training, device) {
  if (!device) return []
  return Object.entries(training?.signedMap || {})
    .filter(([, v]) => v?.device === device)
    .map(([key]) => findMember(training.members, key)?.name)
    .filter(Boolean)
}

/** QR 화면에 보낼 명단 — 이름·구분·서명 여부만(이메일·uid는 보내지 않는다) */
export function publicMembers(training) {
  const signed = training?.signedMap || {}
  return (training?.members || []).map((m) => {
    const key = memberKey(m)
    return { key, name: m.name || '', staffType: m.staffType || '', signed: !!signed[key] }
  })
}

/** 원 숫자 ①~⑳, 그 뒤는 (21) */
export function circled(n) {
  return n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : `(${n})`
}
