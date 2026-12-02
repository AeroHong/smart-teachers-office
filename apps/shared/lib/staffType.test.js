import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  staffTypeGroup, countByStaffTypeGroup, filterByStaffTypeGroups, STAFF_TYPE_GROUPS,
} from './staffType.js'

const users = [
  { uid: 'a', staffType: '교사' },
  { uid: 'b', staffType: '강사' },
  { uid: 'c', staffType: '교직원' },
  { uid: 'd', staffType: '' },
  { uid: 'e' },
  { uid: 'f', staffType: '이상한값' },
  { uid: 'g', staffType: '교사' },
]

test('구분 묶음은 교사·강사·교직원·미설정 4단이다', () => {
  assert.deepEqual(STAFF_TYPE_GROUPS, ['교사', '강사', '교직원', '미설정'])
})

test('빈 값·없는 값·모르는 값은 교사가 아니라 미설정으로 본다', () => {
  assert.equal(staffTypeGroup(''), '미설정')
  assert.equal(staffTypeGroup(undefined), '미설정')
  assert.equal(staffTypeGroup('이상한값'), '미설정')
  assert.equal(staffTypeGroup('강사'), '강사')
})

test('구분별 인원을 센다', () => {
  assert.deepEqual(countByStaffTypeGroup(users), { 교사: 2, 강사: 1, 교직원: 1, 미설정: 3 })
  assert.deepEqual(countByStaffTypeGroup([]), { 교사: 0, 강사: 0, 교직원: 0, 미설정: 0 })
})

test('여러 구분을 겹쳐 고를 수 있다', () => {
  assert.deepEqual(filterByStaffTypeGroups(users, ['교사', '강사']).map(u => u.uid), ['a', 'b', 'g'])
  assert.deepEqual(filterByStaffTypeGroups(users, ['교직원', '미설정']).map(u => u.uid), ['c', 'd', 'e', 'f'])
  assert.deepEqual(filterByStaffTypeGroups(users, []), [])
})
