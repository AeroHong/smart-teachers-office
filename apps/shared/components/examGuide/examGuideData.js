/**
 * 시험 안내·Q&A Firestore 입출력(공개 페이지·ExamCore 함께 씀) — DB_STRUCTURE.md 「시험 안내(examGuides)」
 *   schools/{schoolId}/examGuides/{guideId}            { title, intro, sections[{id,title,body}], updated* }
 *   schools/{schoolId}/examGuides/{guideId}/qna/{id}   { category, q, a, order, updated* }
 * 읽기는 누구나(로그인 없음), 쓰기는 고사 담당(StudentHub 담당자 'exam')·관리자·교감 — firestore.rules
 */
import { useEffect, useMemo, useState } from 'react'
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { db } from '@shared/lib/firebase'
import { COL, HUB_ROLES, schoolPath } from '@shared/lib/schema'
import { useAuth } from '@shared/contexts/AuthContext'

const guideRef = (schoolId, guideId) => doc(db, ...schoolPath(schoolId, COL.EXAM_GUIDES), guideId)
const qnaCol = (schoolId, guideId) => collection(db, ...schoolPath(schoolId, COL.EXAM_GUIDES), guideId, 'qna')

const stamp = (user) => ({
  updatedBy: user.uid,
  updatedByName: user.displayName || user.email || '',
  updatedAt: serverTimestamp(),
})

/** 안내 문서 + Q&A 구독. guide: undefined(읽는 중) | null(없음) | 문서 */
export function useExamGuide(schoolId, guideId) {
  const [guide, setGuide] = useState(undefined)
  const [qna, setQna] = useState([])
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!schoolId || !guideId) return undefined
    const off1 = onSnapshot(guideRef(schoolId, guideId),
      (s) => setGuide(s.exists() ? { id: s.id, ...s.data() } : null),
      (e) => { console.error(e); setError(e); setGuide(null) })
    const off2 = onSnapshot(query(qnaCol(schoolId, guideId), orderBy('order')),
      (s) => setQna(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => { console.error(e); setError(e) })
    return () => { off1(); off2() }
  }, [schoolId, guideId])
  return { guide, qna, error }
}

/** 이 학교의 고사 담당(편집 가능)인가 — firestore.rules hasHubRole(schoolId, 'exam')과 같은 판정 */
export function useCanEditExamGuide(schoolId) {
  const { user, schoolId: mySchool, isAdmin, isSuperAdmin, role } = useAuth()
  const [roles, setRoles] = useState([])
  const sameSchool = !!user && mySchool === schoolId
  useEffect(() => {
    if (!sameSchool || isAdmin || isSuperAdmin || role === 'principal') return undefined
    return onSnapshot(doc(db, ...schoolPath(schoolId, COL.STUDENT_HUB_MANAGERS), user.uid),
      (s) => setRoles(s.exists() ? s.data().roles || [] : []),
      () => setRoles([]))
  }, [sameSchool, schoolId, user?.uid, isAdmin, isSuperAdmin, role]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(
    () => !!isSuperAdmin || (sameSchool && (isAdmin || role === 'principal' || roles.includes(HUB_ROLES.EXAM))),
    [isSuperAdmin, sameSchool, isAdmin, role, roles],
  )
}

/** 안내 본문(제목·소개·섹션) 저장 — 문서 전체를 다시 쓴다 */
export function saveGuide(schoolId, guideId, user, { title, intro, sections }) {
  return setDoc(guideRef(schoolId, guideId), {
    title: title || '', intro: intro || '',
    sections: sections.map(({ id, title: t, body }) => ({ id, title: t || '', body: body || '' })),
    ...stamp(user),
  })
}

/** 초안(안내 + Q&A 여러 개)을 한 번에 넣는다 */
export async function createGuideFromSeed(schoolId, guideId, user, guide, qna) {
  const batch = writeBatch(db)
  batch.set(guideRef(schoolId, guideId), { title: guide.title, intro: guide.intro, sections: guide.sections, ...stamp(user) })
  for (const it of qna) batch.set(doc(qnaCol(schoolId, guideId)), { category: it.category, q: it.q, a: it.a, order: it.order, ...stamp(user) })
  await batch.commit()
}

export function addQna(schoolId, guideId, user, { category, q, a, order }) {
  return addDoc(qnaCol(schoolId, guideId), { category: category || '', q, a, order, ...stamp(user) })
}

export function updateQna(schoolId, guideId, user, id, { category, q, a, order }) {
  return updateDoc(doc(qnaCol(schoolId, guideId), id), { category: category || '', q, a, order, ...stamp(user) })
}

export function removeQna(schoolId, guideId, id) {
  return deleteDoc(doc(qnaCol(schoolId, guideId), id))
}
