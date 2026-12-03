// 연수 서명부 — 로그인 없이 서명(QR). apps/shared/lib/trainingSign.js와 같은 규칙
// (memberKey·guestSignOpen·validSignatureData — apps/shared/lib/trainingSign.test.js가 두 쪽 결과를 맞춰 본다).
//
// 주관자가 연수에서 「로그인 없이 서명받기」를 켜면 QR 주소에 학교·열쇠가 붙는다(guestSign {enabled, token}).
// 로그인하지 않은 휴대폰은 이 함수로 명단을 받고(이름·구분·서명 여부만) 자기 이름을 골라 서명한다.
// 클라이언트는 서명 문서를 직접 쓰지 않는다 — 보안 규칙(본인 uid만 서명)은 그대로 두고 여기서 확인 후 Admin SDK로 쓴다.
// 기기 번호(브라우저에 저장한 무작위 값)를 함께 남겨 같은 기기에서 여러 사람이 서명한 경우를 주관자 화면에서 묶어 보인다.
const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { getFirestore, FieldValue } = require('firebase-admin/firestore')

const REGION = 'asia-northeast3'
const MAX_SIGNATURE_LENGTH = 300000

function hash36(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** 명단 한 사람의 열쇠 — uid, 없으면 이름·이메일로 만든 고정 열쇠 */
function memberKey(m) {
  if (m && m.uid) return String(m.uid)
  const name = String((m && m.name) || '').trim()
  const email = String((m && m.email) || '').trim().toLowerCase()
  return `x_${hash36(`${name}|${email}`)}`
}

function guestSignOpen(training, token) {
  const g = training && training.guestSign
  return !!(g && g.enabled && g.token && token && g.token === token && training.status !== 'closed')
}

function validSignatureData(s) {
  return typeof s === 'string' && s.startsWith('data:image/png;base64,') && s.length > 100 && s.length <= MAX_SIGNATURE_LENGTH
}

const cleanId = (v, max = 80) => {
  const s = String(v || '').trim()
  return /^[A-Za-z0-9_-]+$/.test(s) && s.length <= max ? s : ''
}

/**
 * 서명 요약(signedMap)이 없는 예전 연수 — 서명 문서에서 한 번 만든다(이미지 필드는 읽지 않음).
 * 예전 서명은 문서 id = uid라 그대로 열쇠가 된다.
 */
async function ensureSignedMap(ref, training) {
  if (training.signedMap) return training.signedMap
  const snap = await ref.collection('signatures').select('via', 'deviceId').get()
  const map = {}
  snap.forEach((d) => { map[d.id] = { via: d.get('via') || 'login', ...(d.get('deviceId') ? { device: d.get('deviceId') } : {}) } })
  await ref.update({ signedMap: map, signedCount: Object.keys(map).length })
  return map
}

async function loadOpenTraining(db, data) {
  const schoolId = cleanId(data && data.schoolId)
  const trainingId = cleanId(data && data.trainingId)
  const token = cleanId(data && data.token)
  if (!schoolId || !trainingId || !token) throw new HttpsError('invalid-argument', 'QR 주소가 올바르지 않습니다.')
  const ref = db.collection('schools').doc(schoolId).collection('trainings').doc(trainingId)
  const snap = await ref.get()
  if (!snap.exists) throw new HttpsError('not-found', '연수를 찾을 수 없습니다.')
  const training = snap.data()
  if (training.status === 'closed') throw new HttpsError('failed-precondition', '서명이 마감되었습니다.')
  if (!guestSignOpen(training, token)) {
    throw new HttpsError('permission-denied', '로그인 없이 서명받기가 꺼져 있거나 QR이 바뀌었습니다. 주관자에게 새 QR을 받거나 로그인해 주세요.')
  }
  return { ref, training }
}

/**
 * data: { schoolId, trainingId, token, action: 'info'|'sign', deviceId?, memberKey?, signatureData?, userAgent? }
 *  info → { title, date, startTime, endTime, location, description, createdByName, members[{key,name,staffType,signed}], deviceSigned[이름] }
 *  sign → { ok, name }
 */
exports.trainingGuestSign = onCall({ region: REGION, maxInstances: 10 }, async (request) => {
  const db = getFirestore()
  const data = request.data || {}
  const deviceId = cleanId(data.deviceId, 64)
  const { ref, training } = await loadOpenTraining(db, data)

  if (data.action === 'info') {
    const signedMap = await ensureSignedMap(ref, training)
    const members = (training.members || []).map((m) => {
      const key = memberKey(m)
      return { key, name: m.name || '', staffType: m.staffType || '', signed: !!signedMap[key] }
    })
    const deviceSigned = deviceId
      ? members.filter((m) => signedMap[m.key] && signedMap[m.key].device === deviceId).map((m) => m.name)
      : []
    return {
      title: training.title || '', date: training.date || '', startTime: training.startTime || '', endTime: training.endTime || '',
      location: training.location || '', description: training.description || '', createdByName: training.createdByName || '',
      members, deviceSigned,
    }
  }

  if (data.action !== 'sign') throw new HttpsError('invalid-argument', '알 수 없는 요청입니다.')
  const key = String(data.memberKey || '')
  if (!validSignatureData(data.signatureData)) throw new HttpsError('invalid-argument', '서명 이미지가 올바르지 않습니다. 다시 그려 주세요.')
  const userAgent = String(data.userAgent || '').slice(0, 300)

  await ensureSignedMap(ref, training)
  const name = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref)
    const t = cur.data()
    if (!guestSignOpen(t, cleanId(data.token))) throw new HttpsError('permission-denied', '로그인 없이 서명받기가 꺼졌습니다.')
    const member = (t.members || []).find((m) => memberKey(m) === key)
    if (!member) throw new HttpsError('not-found', '명단에 없는 이름입니다. 화면을 새로고침해 주세요.')
    const map = t.signedMap || {}
    const sigRef = ref.collection('signatures').doc(key)
    const sigSnap = await tx.get(sigRef)
    // 한 사람은 한 번만 — 다시 하려면 주관자가 서명을 지우거나 본인이 로그인해서 재서명
    if (map[key] || sigSnap.exists) throw new HttpsError('already-exists', `${member.name} 선생님은 이미 서명했습니다. 다시 하려면 주관자에게 서명 지우기를 요청해 주세요.`)
    tx.set(sigRef, {
      uid: member.uid || null, key, name: member.name || '', email: member.email || '',
      signedAt: FieldValue.serverTimestamp(), signatureData: data.signatureData,
      via: 'guest', ...(deviceId ? { deviceId } : {}), userAgent,
    })
    const entry = { via: 'guest', ...(deviceId ? { device: deviceId } : {}) }
    tx.update(ref, { [`signedMap.${key}`]: entry, signedCount: Object.keys(map).length + 1 })
    return member.name || ''
  })
  return { ok: true, name }
})

exports._core = { memberKey, guestSignOpen, validSignatureData }
