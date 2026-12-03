/**
 * StudentHub 학생 정보 — schools/{schoolId}/students (학적의 기준은 StudentHub).
 * 작업의 학번에 해당하는 학년만 읽는다(학년 전체 스캔 대신 grade in [...] — 신청 당시 학년과 진급 뒤 학년).
 * 읽기 권한: 소속 교사(선택과목 담당자 포함) — firestore.rules students read.
 */
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '@shared/lib/firebase'
import { hubGradesOf, namesFromHub, consignedFromHub } from '@shared/lib/sectioning'

/**
 * 한 번 읽어 두 가지를 돌려준다.
 *  names: 이름이 없는 학생들의 이름 { [학번]: 이름 } (못 찾으면 빠짐)
 *  consigned: StudentHub에서 위탁(직업반) 상태인 학생의 작업 학번
 */
export async function loadHubInfo(schoolId, project) {
  const ids = [...Object.keys(project.requests || {}), ...(project.excluded || []).map((x) => x.id)]
  const noName = ids.filter((sid) => !project.names?.[sid])
  const grades = hubGradesOf(noName)
  if (!schoolId || !ids.length) return { names: {}, consigned: [] }
  const col = collection(db, 'schools', schoolId, 'students')
  // 이름은 이름 없는 학생이 있을 때만 학년 단위로, 위탁은 위탁 상태 학생만(몇 명) 읽는다 — 읽기 비용
  const [nameSnap, consSnap] = await Promise.all([
    grades.length ? getDocs(query(col, where('grade', 'in', grades))) : null,
    getDocs(query(col, where('status', '==', 'consigned'))),
  ])
  const docsOf = (snap) => (snap ? snap.docs.map((d) => ({ id: d.id, ...d.data() })) : [])
  return {
    names: namesFromHub(noName, docsOf(nameSnap), project.entryYear),
    consigned: consignedFromHub(ids, docsOf(consSnap), project.entryYear),
  }
}

/** 이름만 — 새 작업을 만들 때(작업 목록). 반환 { [학번]: 이름 } */
export async function loadHubNames(schoolId, project) {
  const ids = [...Object.keys(project.requests || {}), ...(project.excluded || []).map((x) => x.id)]
    .filter((sid) => !project.names?.[sid])
  const grades = hubGradesOf(ids)
  if (!schoolId || !ids.length || !grades.length) return {}
  const snap = await getDocs(query(collection(db, 'schools', schoolId, 'students'), where('grade', 'in', grades)))
  return namesFromHub(ids, snap.docs.map((d) => d.data()), project.entryYear)
}
