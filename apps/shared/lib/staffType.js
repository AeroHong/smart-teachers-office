/**
 * 구성원 구분(users.staffType).
 *
 * 권한은 role(teacher·principal·school_admin …)이 정하고, staffType은 사람의 구분만
 * 나타낸다. 강사는 role이 teacher라 교사와 권한이 같고, 도구마다 필요할 때만
 * staffType으로 가른다.
 */
export const STAFF_TYPES = ['교사', '강사', '교직원']

export const STAFF_TYPE_STYLE = {
  '교사':   { bg: '#e0f2fe', color: '#0369a1' },
  '강사':   { bg: '#fff7ed', color: '#c2410c' },
  '교직원': { bg: '#f0fdf4', color: '#15803d' },
}

/** 수업을 맡는 사람(교사·강사) — 보강교사 후보처럼 "교사"를 뜻하는 자리에서 쓴다. */
export function isTeachingStaff(staffType) {
  return staffType === '교사' || staffType === '강사'
}

/** 입력값을 알려진 구분으로 맞춘다. 모르는 값은 교사로 본다. */
export function normalizeStaffType(value) {
  return STAFF_TYPES.includes(value) ? value : '교사'
}

/** 구분이 비었거나 알 수 없는 값인 구성원 — 구성원 목록의 '미설정'과 같다. */
export const STAFF_TYPE_UNSET = '미설정'

/** 명단을 고를 때 쓰는 구분 묶음: 교사·강사·교직원·미설정. */
export const STAFF_TYPE_GROUPS = [...STAFF_TYPES, STAFF_TYPE_UNSET]

export const STAFF_TYPE_UNSET_STYLE = { bg: '#f1f5f9', color: '#64748b' }

/** 구성원의 구분 묶음. normalizeStaffType과 달리 모르는 값을 교사로 보지 않고 '미설정'으로 둔다. */
export function staffTypeGroup(staffType) {
  return STAFF_TYPES.includes(staffType) ? staffType : STAFF_TYPE_UNSET
}

/** 구분 묶음별 인원 { 교사: n, 강사: n, 교직원: n, 미설정: n } */
export function countByStaffTypeGroup(users = []) {
  const counts = Object.fromEntries(STAFF_TYPE_GROUPS.map(g => [g, 0]))
  for (const u of users) counts[staffTypeGroup(u?.staffType)]++
  return counts
}

/** 고른 구분 묶음(여러 개)에 드는 구성원만 남긴다. */
export function filterByStaffTypeGroups(users = [], groups = []) {
  const picked = new Set(groups)
  return users.filter(u => picked.has(staffTypeGroup(u?.staffType)))
}
