/**
 * 연수 서명부 Firestore 쓰기 — 서명 저장(로그인)·서명 지우기·로그인 없이 서명받기 켜기.
 * 서명 요약 signedMap·signedCount를 함께 고친다(규칙은 apps/shared/lib/trainingSign.js 머리말).
 * 로그인 없이(QR) 서명은 Cloud Function trainingGuestSign이 쓴다.
 */
import {
  collection, deleteDoc, deleteField, doc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '@shared/lib/firebase'
import { newGuestToken } from '@shared/lib/trainingSign'

const trainingRef = (schoolId, id) => doc(db, 'schools', schoolId, 'trainings', id)

/** 요약이 없는 예전 연수 — 서명 문서로 한 번 만든다 */
async function baseSignedMap(schoolId, id, training) {
  if (training?.signedMap) return training.signedMap
  const snap = await getDocs(collection(db, 'schools', schoolId, 'trainings', id, 'signatures'))
  const map = {}
  snap.forEach((d) => { map[d.id] = { via: d.data().via || 'login', ...(d.data().deviceId ? { device: d.data().deviceId } : {}) } })
  return map
}

/** 로그인한 본인의 서명 저장(재서명 포함) — 서명 문서 id = uid */
export async function saveLoginSignature({ schoolId, id, user, name, dataUrl }) {
  const uid = user.uid
  await setDoc(doc(db, 'schools', schoolId, 'trainings', id, 'signatures', uid), {
    uid, key: uid, name, email: user.email || '', signedAt: serverTimestamp(), signatureData: dataUrl, via: 'login',
  })
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(trainingRef(schoolId, id))
    const t = snap.data() || {}
    const map = { ...(t.signedMap || await baseSignedMap(schoolId, id, t)), [uid]: { via: 'login' } }
    tx.update(trainingRef(schoolId, id), { signedMap: map, signedCount: Object.keys(map).length })
  })
}

/** 서명 지우기(주관자·관리자, 또는 본인) — 다시 서명할 수 있게 된다 */
export async function deleteSignature({ schoolId, id, key }) {
  await deleteDoc(doc(db, 'schools', schoolId, 'trainings', id, 'signatures', key))
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(trainingRef(schoolId, id))
    const t = snap.data() || {}
    const map = { ...(t.signedMap || await baseSignedMap(schoolId, id, t)) }
    delete map[key]
    tx.update(trainingRef(schoolId, id), { signedMap: map, signedCount: Object.keys(map).length })
  })
}

/** 로그인 없이 서명받기 켜기·끄기. renew면 열쇠를 새로 만들어 예전 QR을 무효로 한다 */
export async function setGuestSign({ schoolId, id, training, enabled, renew = false }) {
  const token = renew || !training?.guestSign?.token ? newGuestToken() : training.guestSign.token
  await updateDoc(trainingRef(schoolId, id), { guestSign: { enabled, token } })
}

/** 비고 — 명단 열쇠(memberKey)로 저장. 예전 uid 키 값은 그대로 읽힌다 */
export async function saveNote({ schoolId, id, key, text }) {
  await updateDoc(trainingRef(schoolId, id), { [`notes.${key}`]: text ? text : deleteField() })
}

/** 로그인 없이 서명 — Cloud Function 호출 */
export const callGuestSign = (data) => httpsCallable(functions, 'trainingGuestSign')(data).then((r) => r.data)
