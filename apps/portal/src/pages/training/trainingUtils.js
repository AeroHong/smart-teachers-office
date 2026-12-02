import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '@shared/lib/firebase'

// 구성원 목록(관리자 > 계정 관리)과 같은 범위 — 교장·교감도 연수 대상이다
export const APPROVED_ROLES = ['teacher', 'school_admin', 'admin', 'principal', 'headmaster']
export { STAFF_TYPES } from '@shared/lib/staffType'

/**
 * 승인된 구성원 목록 로드 (/users 컬렉션 기준). 구분 거르기는 화면에서 한다.
 * @param {string} schoolId  로그인한 학교 ID
 */
export async function loadMembers(schoolId) {
  if (!schoolId) return []
  const snap = await getDocs(
    query(collection(db, 'users'), where('schoolId', '==', schoolId))
  )
  return snap.docs
    .filter(d => APPROVED_ROLES.includes(d.data().role))
    .map(d => ({ uid: d.id, name: d.data().name, email: d.data().email, staffType: d.data().staffType || '' }))
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'))
}

/** 검색어 + 이미 추가된 목록 제외해서 필터링 */
export function filterBySearch(members, search, alreadyAdded = []) {
  if (search.length < 1) return []
  const addedUids = new Set(alreadyAdded.map(m => m.uid).filter(Boolean))
  return members
    .filter(m =>
      (m.name?.includes(search) || m.email?.includes(search)) &&
      !addedUids.has(m.uid)
    )
    .slice(0, 8)
}
