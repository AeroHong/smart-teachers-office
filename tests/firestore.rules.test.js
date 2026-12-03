/**
 * firestore.rules 검증 — 비공개 채널이 정말 새지 않는지.
 *
 *   npm run test:rules
 *
 * ── 왜 여기서만 잡히나 ──────────────────────────────────────
 *
 * 규칙 변경은 화면으로 검증할 수 없다. 막혀야 할 것이 막혔는지는 **안 보이는 것을 확인하는
 * 일**이라 눈으로는 판단이 안 되고, 무엇보다 비멤버 계정이 하나 더 있어야 한다. 지금
 * 실사용 계정은 하나뿐이라 손으로는 아예 확인이 불가능하다.
 *
 * ── 쿼리 안전성이 이 파일의 핵심이다 ─────────────────────────
 *
 * Firestore 규칙은 필터가 아니다. 읽을 수 없는 문서를 돌려줄 **가능성**이 있으면 결과를
 * 걸러 주는 게 아니라 쿼리 전체를 거부한다. 그래서 "규칙이 맞는가"만이 아니라 "클라이언트가
 * 실제로 쓰는 쿼리가 통과하는가"를 함께 봐야 한다. 규칙만 보고 짐작하기 가장 어려운
 * 지점이고, 틀리면 목록이 통째로 안 뜬다.
 *
 * 그래서 아래 테스트는 useChannels.js가 실제로 날리는 쿼리를 그대로 흉내 낸다.
 */
import { readFileSync } from 'node:fs'
import test, { after, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  assertFails, assertSucceeds, initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'

const SCHOOL = 'test-school'
const OTHER_SCHOOL = 'other-school'

let env

// ── 등장인물 ──────────────────────────────────────────────────
// A: 비공개 채널 참여자 / B: 같은 학교지만 참여자 아님
// ADMIN: 학교 관리자(교감·교장) / SUPER: 학교 밖 시스템 운영자
const A = 'teacher-a'
const B = 'teacher-b'
const ADMIN = 'admin-u'
const SUPER = 'super-u'
// C: DM을 새로 만드는 상대. 이미 있는 dm_A_B로는 create 규칙을 시험할 수 없다
const C = 'teacher-c'

const path = (...segs) => ['schools', SCHOOL, ...segs]

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'seonyoo-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
})

after(async () => { await env?.cleanup() })

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()

    // 규칙의 isTeacher()/isSchoolAdmin()은 users 문서를 읽는다
    await setDoc(doc(db, 'users', A), { role: 'teacher', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', B), { role: 'teacher', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', ADMIN), { role: 'school_admin', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', C), { role: 'teacher', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', SUPER), { role: 'teacher', schoolId: OTHER_SCHOOL })

    const channel = (over) => ({
      name: 'n', description: '', type: 'channel', visibility: 'public', postPolicy: 'members',
      memberRule: {}, memberRuleText: '', memberUids: [A], leftUids: [],
      createdBy: A, createdByName: 'A', archived: false, ...over,
    })
    await setDoc(doc(db, ...path('channels', 'pub')), channel())
    await setDoc(doc(db, ...path('channels', 'priv')), channel({ visibility: 'private' }))
    // B는 만든 사람이 아닌 평범한 참여자로 넣는다 — "만든 사람은 원래 뭐든 고칠 수
    // 있다"는 별개의 조항과 섞이지 않게, openInvite 전용 조항만 걸러 시험하기 위해서다.
    await setDoc(doc(db, ...path('channels', 'open')), channel({
      openInvite: true, memberUids: [A, B], leftUids: [C],
    }))
    await setDoc(doc(db, ...path('channels', 'pubOpenOff')), channel({
      openInvite: false, memberUids: [A, B],
    }))
    await setDoc(doc(db, ...path('channels', 'openPriv')), channel({
      visibility: 'private', openInvite: true, memberUids: [A, B],
    }))
    await setDoc(doc(db, ...path('channels', 'notice')), channel({ postPolicy: 'owner', memberUids: [A, B] }))
    await setDoc(doc(db, ...path('channels', `dm_${A}_${B}`)), channel({
      type: 'dm', visibility: 'private', name: '', memberUids: [A, B],
    }))

    const post = (over) => ({
      kind: 'notice', title: 't', description: '', bodyHtml: '', pinned: false,
      targetRule: {}, targetRuleText: '', targetUids: [], targetNames: [], completedUids: [],
      attachments: [], links: [], dueDate: null, status: 'open',
      createdBy: A, createdByName: 'A',
      visibility: 'school', visibleUids: [], ...over,
    })
    await setDoc(doc(db, ...path('requests', 'pubPost')), post({ channelId: 'pub' }))
    await setDoc(doc(db, ...path('requests', 'privPost')), post({
      channelId: 'priv', visibility: 'members', visibleUids: [A],
    }))
    // DM 캔버스(2026-09-10) — postVisibilityFor()가 DM도 비공개 채널과 똑같이 다뤄
    // visibility/visibleUids를 참여자(A, B)로 채운다. 관리자(ADMIN)는 이 둘 다에
    // 안 들어 있으니, isSchoolAdmin 우회가 꺼졌는지가 실제 시험 대상이다.
    await setDoc(doc(db, ...path('requests', 'dmPost')), post({
      channelId: `dm_${A}_${B}`, visibility: 'members', visibleUids: [A, B],
    }))

    // emailJobs 규칙의 create 조건이 schools/{schoolId}.workspaceSync.enabled를 get()으로
    // 확인하므로, 그 문서를 직접 심어둔다. OTHER_SCHOOL은 의도적으로 이 문서를 만들지
    // 않는다 — Workspace 연동을 아예 설정한 적 없는 학교(문서 자체가 없음)에서도 발송이
    // 막히는지를 확인하기 위해서다.
    await setDoc(doc(db, 'schools', SCHOOL), { name: '테스트고', workspaceSync: { enabled: true } })

    // 학사일정 — 전체 공개분과 '대상자만' 항목(업무 마감 자동 반영, requestCalendarSync.js)
    await setDoc(doc(db, ...path('academicCalendar', 'open')), {
      title: '개학식', type: '학사', date: new Date('2026-09-01'), source: 'manual', audience: 'all',
    })
    await setDoc(doc(db, ...path('academicCalendar', 'req_secret')), {
      title: '비공개 채널 업무 마감', type: '업무', date: new Date('2026-09-02'),
      source: 'request', channelId: 'priv', audience: 'limited', audienceUids: [A],
    })
  })
})

const as = (uid, claims) => env.authenticatedContext(uid, claims).firestore()
const asSuper = () => as(SUPER, { superAdmin: true })

// ── 1. 비공개 채널은 존재 자체가 감춰진다 ──────────────────────

test('참여자는 비공개 채널을 읽는다', async () => {
  await assertSucceeds(getDoc(doc(as(A), ...path('channels', 'priv'))))
})

test('비참여 교사는 비공개 채널을 직접 URL로도 못 읽는다', async () => {
  await assertFails(getDoc(doc(as(B), ...path('channels', 'priv'))))
})

test('비참여 교사도 공개 채널은 읽는다 — "넣어달라"고 말할 수 있어야 한다', async () => {
  await assertSucceeds(getDoc(doc(as(B), ...path('channels', 'pub'))))
})

test('비공개 채널의 글은 비참여 교사에게 막힌다 — 채널만 숨기면 내용은 그대로 읽힌다', async () => {
  await assertSucceeds(getDoc(doc(as(A), ...path('requests', 'privPost'))))
  await assertFails(getDoc(doc(as(B), ...path('requests', 'privPost'))))
})

// ── 2. 클라이언트가 실제로 쓰는 쿼리가 통과하는가 ──────────────
//
// 규칙이 맞아도 쿼리가 거부되면 목록이 통째로 안 뜬다. useChannels.js와 같은 모양으로 건다.

test('[쿼리] 내 채널 목록 — where(memberUids array-contains me)', async () => {
  const snap = await assertSucceeds(getDocs(query(
    collection(as(A), ...path('channels')),
    where('memberUids', 'array-contains', A),
  )))
  // 비공개 채널도 참여자에게는 결과에 들어와야 한다
  assert.ok(snap.docs.some(d => d.id === 'priv'), '참여 중인 비공개 채널이 목록에서 빠졌다')
})

test('[쿼리] 학교 공개 글 — where(visibility == school)', async () => {
  const snap = await assertSucceeds(getDocs(query(
    collection(as(B), ...path('requests')),
    where('visibility', '==', 'school'),
  )))
  assert.equal(snap.docs.length, 1)
  assert.equal(snap.docs[0].id, 'pubPost')
})

test('[쿼리] 내가 볼 수 있는 비공개 글 — where(visibleUids array-contains me)', async () => {
  // privPost(비공개 채널)와 dmPost(DM 캔버스, 2026-09-10 추가) 둘 다 A가
  // visibleUids에 들어 있다 — DM도 비공개 채널과 같은 방식으로 계산되기 때문이다.
  const snap = await assertSucceeds(getDocs(query(
    collection(as(A), ...path('requests')),
    where('visibleUids', 'array-contains', A),
  )))
  assert.deepEqual(snap.docs.map(d => d.id).sort(), ['dmPost', 'privPost'])
})

test('[쿼리] 조건 없는 글 조회는 교사에게 거부된다 — 예전 useChannels가 쓰던 방식', async () => {
  await assertFails(getDocs(collection(as(B), ...path('requests'))))
})

// 아래 둘은 **회귀 테스트**다. 비공개 채널을 넣으면서 규칙을 visibility/visibleUids
// 두 갈래로만 두었더니, 홈 화면과 데스크톱 알림이 쓰는 targetUids 쿼리가 통째로 거부되어
// 화면이 조용히 죽었다. 배포한 뒤에야 이 테스트로 잡았다.
// 규칙을 건드릴 때마다 "클라이언트의 모든 쿼리가 아직 통과하는가"를 여기서 확인한다.

test('[쿼리·회귀] 나에게 온 글 — where(targetUids array-contains me)', async () => {
  await assertSucceeds(getDocs(query(
    collection(as(B), ...path('requests')),
    where('targetUids', 'array-contains', B),
  )))
})

test('[쿼리·회귀] 내가 보낸 글 — where(createdBy == me)', async () => {
  await assertSucceeds(getDocs(query(
    collection(as(A), ...path('requests')),
    where('createdBy', '==', A),
  )))
})

test('[쿼리·회귀] 홈 화면이 쓰는 복합 조건 — targetUids + kind + status', async () => {
  await assertSucceeds(getDocs(query(
    collection(as(B), ...path('requests')),
    where('targetUids', 'array-contains', B),
    where('kind', '==', 'request'),
    where('status', '==', 'open'),
  )))
})

test('대상으로 지정되면 비공개 채널 글도 읽는다 — 나에게 온 일을 못 읽으면 기능이 아니다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('requests', 'privPost')), {
      visibility: 'members', visibleUids: [A], targetUids: [B],
      channelId: 'priv', createdBy: A, completedUids: [], kind: 'notice', title: 't',
    })
  })
  await assertSucceeds(getDoc(doc(as(B), ...path('requests', 'privPost'))))
})

// ── 3. 관리자 ────────────────────────────────────────────────

test('학교 관리자는 참여하지 않은 비공개 업무 채널을 볼 수 있다', async () => {
  await assertSucceeds(getDoc(doc(as(ADMIN), ...path('channels', 'priv'))))
})

test('학교 관리자도 남의 DM은 못 본다 — 통합 설계의 예외', async () => {
  await assertFails(getDoc(doc(as(ADMIN), ...path('channels', `dm_${A}_${B}`))))
})

test('학교 관리자는 조건 없이 글을 조회할 수 있다 — RequestList 전체 목록', async () => {
  await assertSucceeds(getDocs(collection(as(ADMIN), ...path('requests'))))
})

test('슈퍼 관리자는 비공개 채널과 글을 못 읽는다 — 학교 밖 사람이다', async () => {
  await assertFails(getDoc(doc(asSuper(), ...path('channels', 'priv'))))
  await assertFails(getDoc(doc(asSuper(), ...path('requests', 'privPost'))))
})

// ── 4. 공지 전용 채널 ────────────────────────────────────────

test('공지 전용 채널에는 참여자가 글을 못 쓴다', async () => {
  const payload = {
    kind: 'notice', title: 't', channelId: 'notice', completedUids: [],
    createdBy: B, visibility: 'school', visibleUids: [],
  }
  await assertFails(setDoc(doc(as(B), ...path('requests', 'newByB')), payload))
})

test('공지 전용 채널이라도 만든 사람은 쓴다', async () => {
  await assertSucceeds(setDoc(doc(as(A), ...path('requests', 'newByA')), {
    kind: 'notice', title: 't', channelId: 'notice', completedUids: [],
    createdBy: A, visibility: 'school', visibleUids: [],
  }))
})

test('일반 채널에는 참여자 누구나 쓴다 — 되묻고 답하는 것이 채널의 값어치다', async () => {
  await assertSucceeds(setDoc(doc(as(B), ...path('requests', 'newInPub')), {
    kind: 'notice', title: 't', channelId: 'pub', completedUids: [],
    createdBy: B, visibility: 'school', visibleUids: [],
  }))
})

// ── 5. 기존 보호가 그대로인지 ─────────────────────────────────

test('남의 글은 여전히 못 고친다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('requests', 'pubPost')), { title: '바꿈' }))
})

// ── 5b. 담당자(ownerUids) 편집권(2026-09-10) ──────────────────
//
// 부장이 대신 만들어주고 실제로 챙기는 사람은 따로인 경우가 있어, 글쓴이(createdBy)
// 말고 ownerUids로 지정된 사람도 편집할 수 있게 열었다.

test('담당자(ownerUids)로 지정되면 글쓴이가 아니어도 고칠 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), ...path('requests', 'pubPost')), { ownerUids: [B] })
  })
  await assertSucceeds(updateDoc(doc(as(B), ...path('requests', 'pubPost')), { title: '담당자가 고침' }))
})

test('ownerUids에 없으면 여전히 못 고친다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), ...path('requests', 'pubPost')), { ownerUids: [] })
  })
  await assertFails(updateDoc(doc(as(B), ...path('requests', 'pubPost')), { title: '바꿈' }))
})

test('다른 학교 사람은 아무것도 못 읽는다', async () => {
  await assertFails(getDoc(doc(as(SUPER), ...path('channels', 'pub'))))
})

// ── 5c. DM 캔버스 프라이버시(2026-09-10) ────────────────────────
//
// DM 메시지는 관리자도 못 읽는다는 것이 이미 못 박힌 약속이다. DM 안에 캔버스를
// 열면서 그 약속이 캔버스에서만 새면 안 된다 — 아래는 정확히 그 새는 자리
// (requests 문서 자체와 comments/blockReactions/completions 하위 컬렉션)를 막았는지 시험한다.

test('[DM 캔버스] 참여자는 읽는다', async () => {
  await assertSucceeds(getDoc(doc(as(A), ...path('requests', 'dmPost'))))
  await assertSucceeds(getDoc(doc(as(B), ...path('requests', 'dmPost'))))
})

test('[DM 캔버스] 학교 관리자는 못 읽는다 ★ — DM 메시지와 같은 약속', async () => {
  await assertFails(getDoc(doc(as(ADMIN), ...path('requests', 'dmPost'))))
})

test('[DM 캔버스] 참여자가 아닌 교사도 못 읽는다', async () => {
  await assertFails(getDoc(doc(as(C), ...path('requests', 'dmPost'))))
})

test('[DM 캔버스] 참여자만 만들 수 있다 — channelAllowsPost의 postPolicy 지름길을 안 쓴다', async () => {
  const payload = {
    kind: 'notice', title: 't', channelId: `dm_${A}_${B}`, completedUids: [],
    createdBy: C, createdByName: 'C', visibility: 'members', visibleUids: [A, B, C],
  }
  await assertFails(setDoc(doc(as(C), ...path('requests', 'byC')), payload))
})

test('[DM 캔버스] 참여자는 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A), ...path('requests', 'byA')), {
    kind: 'notice', title: 't', channelId: `dm_${A}_${B}`, completedUids: [],
    createdBy: A, createdByName: 'A', visibility: 'members', visibleUids: [A, B],
  }))
})

test('[DM 캔버스] 학교 관리자는 못 고치고 못 지운다 — 글쓴이가 아닌 한', async () => {
  await assertFails(updateDoc(doc(as(ADMIN), ...path('requests', 'dmPost')), { title: '관리자가 고침' }))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('requests', 'dmPost'))))
})

test('[DM 캔버스] 글쓴이는 그대로 고치고 지울 수 있다', async () => {
  await assertSucceeds(updateDoc(doc(as(A), ...path('requests', 'dmPost')), { title: '글쓴이가 고침' }))
})

test('[DM 캔버스] 일반 채널 글은 관리자 열람이 그대로다 — 이번 변경의 부작용이 없어야 한다', async () => {
  await assertSucceeds(getDoc(doc(as(ADMIN), ...path('requests', 'pubPost'))))
  await assertSucceeds(getDoc(doc(as(ADMIN), ...path('requests', 'privPost'))))
})

test('[DM 캔버스] 댓글도 참여자만 읽는다 — 관리자도 제외', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('requests', 'dmPost', 'comments', 'c1')), {
      authorUid: A, body: '안녕', createdAt: new Date(),
    })
  })
  await assertSucceeds(getDoc(doc(as(B), ...path('requests', 'dmPost', 'comments', 'c1'))))
  await assertFails(getDoc(doc(as(ADMIN), ...path('requests', 'dmPost', 'comments', 'c1'))))
  await assertFails(getDoc(doc(as(C), ...path('requests', 'dmPost', 'comments', 'c1'))))
})

test('[DM 캔버스 아님] 일반 글의 댓글은 예전 그대로 학교 소속 교사 누구나 읽는다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('requests', 'pubPost', 'comments', 'c1')), {
      authorUid: A, body: '안녕', createdAt: new Date(),
    })
  })
  await assertSucceeds(getDoc(doc(as(B), ...path('requests', 'pubPost', 'comments', 'c1'))))
})

// ── 6. 채널 메시지 (P2) ───────────────────────────────────────

const msg = (over = {}) => ({ authorUid: A, authorName: 'A', body: '안녕', refRequestId: null, ...over })

test('[메시지] 참여자는 읽고 쓴다', async () => {
  await assertSucceeds(setDoc(doc(as(A), ...path('channels', 'priv', 'messages', 'm1')), msg()))
  await assertSucceeds(getDocs(collection(as(A), ...path('channels', 'priv', 'messages'))))
})

test('[메시지] 비참여 교사는 비공개 채널 메시지를 못 읽는다', async () => {
  await assertFails(getDocs(collection(as(B), ...path('channels', 'priv', 'messages'))))
  await assertFails(getDoc(doc(as(B), ...path('channels', 'priv', 'messages', 'm1'))))
})

test('[메시지] 비참여 교사는 남의 채널에 못 쓴다', async () => {
  await assertFails(setDoc(doc(as(B), ...path('channels', 'priv', 'messages', 'x')), msg({ authorUid: B })))
})

test('[메시지] 남의 이름으로 못 쓴다', async () => {
  await assertFails(setDoc(doc(as(B), ...path('channels', 'pub', 'messages', 'x')), msg({ authorUid: A })))
})

test('[메시지] 공지 전용 채널에는 참여자가 못 쓴다 — 안내가 대화에 묻히면 안 된다', async () => {
  await assertFails(setDoc(doc(as(B), ...path('channels', 'notice', 'messages', 'x')), msg({ authorUid: B })))
  await assertSucceeds(setDoc(doc(as(A), ...path('channels', 'notice', 'messages', 'y')), msg()))
})

// 2026-08-27부터 본인 글의 내용 필드는 고칠 수 있다(편집 화면이 생기면서 허용) —
// 아래는 그 허용 범위가 "본인의 내용 필드"에서 더 안 넓어졌는지 보는 회귀 테스트다.
test('[메시지] 본인 글의 내용은 고칠 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'm1')), msg())
  })
  await assertSucceeds(updateDoc(doc(as(A), ...path('channels', 'pub', 'messages', 'm1')), { body: '바꿈' }))
})

test('[메시지] 남의 메시지는 여전히 못 고친다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'm2')), msg())
  })
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pub', 'messages', 'm2')), { body: '바꿈' }))
})

test('[메시지] 내용 필드 밖은 본인 글이라도 못 바꾼다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'm3')), msg())
  })
  await assertFails(updateDoc(doc(as(A), ...path('channels', 'pub', 'messages', 'm3')), { authorUid: B }))
})

test('[메시지] 자기 메시지는 지울 수 있고 남의 것은 못 지운다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'byA')), msg())
  })
  await assertFails(deleteDoc(doc(as(B), ...path('channels', 'pub', 'messages', 'byA'))))
  await assertSucceeds(deleteDoc(doc(as(A), ...path('channels', 'pub', 'messages', 'byA'))))
})

test('[메시지] 학교 관리자는 업무 채널 메시지를 볼 수 있다', async () => {
  await assertSucceeds(getDocs(collection(as(ADMIN), ...path('channels', 'priv', 'messages'))))
})

test('[메시지] 학교 관리자도 DM 메시지는 못 본다 ★', async () => {
  await assertFails(getDocs(collection(as(ADMIN), ...path('channels', `dm_${A}_${B}`, 'messages'))))
})

test('[메시지] 슈퍼 관리자는 어느 메시지도 못 본다', async () => {
  await assertFails(getDocs(collection(asSuper(), ...path('channels', 'pub', 'messages'))))
})

test('[메시지] 참여자는 lastMessageAt만 갱신할 수 있다 — 안읽음 점이 이 값으로 계산된다', async () => {
  await assertSucceeds(updateDoc(doc(as(A), ...path('channels', 'pub')), { lastMessageAt: new Date() }))
})

test('[메시지] lastMessageAt을 핑계로 명단을 못 바꾼다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'notice')), {
    lastMessageAt: new Date(), memberUids: [A, B, 'intruder'],
  }))
})

test('[메시지] 비참여자는 lastMessageAt도 못 건드린다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'priv')), { lastMessageAt: new Date() }))
})

// ── 6b. 시스템 알림 메시지 (참여자 변화·캔버스 신설/수정, 2026-09-07) ──────
//
// 일반 메시지와 같은 컬렉션에 type:'system'으로 섞여 들어간다. "공지 전용" 채널도
// 사실 기록은 늘 남아야 해서 channelAllowsPost를 건너뛰지만, 남을 사칭하거나
// 나중에 내용을 바꾸는 길은 그대로 막혀 있어야 한다.

test('[시스템 알림] 공지 전용 채널에서도 참여자가 시스템 알림은 남길 수 있다', async () => {
  await assertSucceeds(setDoc(
    doc(as(B), ...path('channels', 'notice', 'messages', 'sys1')),
    msg({ authorUid: B, type: 'system' }),
  ))
})

test('[시스템 알림] 글쓴이(당사자)도 나중에 고칠 수 없다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'sys2')), msg({ type: 'system' }))
  })
  await assertFails(updateDoc(doc(as(A), ...path('channels', 'pub', 'messages', 'sys2')), { body: '바꿈' }))
})

test('[시스템 알림] 당사자도 못 지우고 관리자만 지운다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('channels', 'pub', 'messages', 'sys3')), msg({ type: 'system' }))
  })
  await assertFails(deleteDoc(doc(as(A), ...path('channels', 'pub', 'messages', 'sys3'))))
  await assertSucceeds(deleteDoc(doc(as(ADMIN), ...path('channels', 'pub', 'messages', 'sys3'))))
})

// ── 7. DM (P2b) ───────────────────────────────────────────────
//
// DM은 채널과 같은 컬렉션에 살면서 문서 ID로 두 사람을 못 박는다. 그 못 박음이 실제로
// 서버에서 강제되는지가 여기서 갈린다 — 클라이언트만 지키는 약속이면 콘솔이나 SDK로
// 얼마든지 우회할 수 있고, 우회하는 순간 같은 상대와 대화가 둘로 갈라진다.

const dmDoc = (over = {}) => ({
  name: '', description: '', type: 'dm', visibility: 'private', postPolicy: 'members',
  memberRule: {}, memberRuleText: '', memberUids: [A, C].sort(),
  memberNames: { [A]: 'A', [C]: 'C' }, leftUids: [],
  createdBy: A, createdByName: 'A', archived: false, ...over,
})

test('[DM] 정해진 ID로는 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A), ...path('channels', `dm_${A}_${C}`)), dmDoc()))
})

test('[DM] ID가 참여자와 맞지 않으면 못 만든다 ★', async () => {
  // 이게 뚫리면 같은 상대와 DM이 여러 개 생기고, 대화가 갈라진 뒤에는 어느 쪽에
  // 답했는지 알 수 없다
  await assertFails(setDoc(doc(as(A), ...path('channels', 'dm_아무거나')), dmDoc()))
  await assertFails(setDoc(doc(as(A), ...path('channels', `dm_${A}_${B}_${C}`)), dmDoc()))
})

test('[DM] 명단이 정렬돼 있지 않으면 못 만든다 — 정렬이 ID를 하나로 정한다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', `dm_${C}_${A}`)), dmDoc({
    memberUids: [C, A],
  })))
})

test('[DM] 나와의 대화(자기 자신과의 DM)는 만들 수 있다 ★', async () => {
  // memberUids가 [A, A]라 정렬 검사(<=)가 엄격한 부등호(<)였다면 여기서 막혔다 —
  // '나와의 대화' 기능이 이 한 줄에 걸려 있다.
  await assertSucceeds(setDoc(doc(as(A), ...path('channels', `dm_${A}_${A}`)), dmDoc({
    memberUids: [A, A], memberNames: { [A]: 'A' },
  })))
})

test('[DM] 내가 끼지 않은 DM은 못 만든다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', `dm_${B}_${C}`)), dmDoc({
    memberUids: [B, C].sort(), createdBy: A,
  })))
})

test('[DM] 3인 DM은 못 만든다 — 그러면 문서 ID가 뜻을 잃는다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', `dm_${A}_${C}`)), dmDoc({
    memberUids: [A, B, C].sort(),
  })))
})

test('[DM] 공개로는 못 만든다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', `dm_${A}_${C}`)), dmDoc({
    visibility: 'public',
  })))
})

test('[DM] dm_ 자리를 일반 채널로 차지할 수 없다 ★', async () => {
  // 막지 않으면 dm_A_B 자리에 공개 채널 하나를 만들어 두는 것만으로 두 사람이 영영
  // DM을 못 열게 막을 수 있다
  await assertFails(setDoc(doc(as(B), ...path('channels', `dm_${A}_${C}`)), dmDoc({
    type: 'channel', visibility: 'public', name: '가로채기', createdBy: B,
  })))
})

test('[DM] 참여자는 lastMessageAt만 올릴 수 있다', async () => {
  await assertSucceeds(updateDoc(doc(as(A), ...path('channels', `dm_${A}_${B}`)), {
    lastMessageAt: new Date(),
  }))
})

test('[DM] 만든 사람도 참여자를 못 바꾼다 ★', async () => {
  // 한 명을 더 넣으면 2인 대화가 아닌데 문서 ID는 여전히 두 사람을 가리킨다
  await assertFails(updateDoc(doc(as(A), ...path('channels', `dm_${A}_${B}`)), {
    memberUids: [A, B, C],
  }))
  await assertFails(updateDoc(doc(as(A), ...path('channels', `dm_${A}_${B}`)), { name: '이름' }))
})

test('[DM] 나가기/다시 참여 — 참여자는 자기 uid만 leftUids에 넣고 뺄 수 있다(2026-09-10)', async () => {
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', `dm_${A}_${B}`)), {
    leftUids: [B], updatedAt: new Date(),
  }))
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', `dm_${A}_${B}`)), {
    leftUids: [], updatedAt: new Date(),
  }))
})

test('[DM] 나가기는 남을 대신 내보낼 수 없고, 다른 필드와 함께 바꿀 수도 없다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', `dm_${A}_${B}`)), {
    leftUids: [A], updatedAt: new Date(),
  }))
  await assertFails(updateDoc(doc(as(B), ...path('channels', `dm_${A}_${B}`)), {
    leftUids: [B], name: '몰래 이름', updatedAt: new Date(),
  }))
})

test('[DM] 학교 관리자는 남의 DM을 못 고친다 — 읽지도 못하는 대화다', async () => {
  await assertFails(updateDoc(doc(as(ADMIN), ...path('channels', `dm_${A}_${B}`)), {
    name: '관리자가 붙인 이름',
  }))
})

test('[DM] 참여자는 지울 수 있다 — 지우면 상대 화면에서도 함께 사라진다(2026-09-10, 사용자 확정)', async () => {
  // 만든 사람(A)이 아니라 참여자일 뿐인 B가 지운다 — DM은 "만든 사람"이 특별하지 않다.
  await assertSucceeds(deleteDoc(doc(as(B), ...path('channels', `dm_${A}_${B}`))))
})

test('[DM] 참여자가 아니면 못 지운다 — 학교 관리자도 마찬가지다', async () => {
  await assertFails(deleteDoc(doc(as(C), ...path('channels', `dm_${A}_${B}`))))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('channels', `dm_${A}_${B}`))))
})

// ── 7b. 그룹 DM(3인 이상, 2026-09-10) ───────────────────────────
//
// 2인 DM과 달리 결정적 문서 ID가 없어 일반 채널처럼 자동 ID를 쓴다. type만으로
// "일반 채널이 아니다"를 규칙에서 구분해야 한다.

const groupDmDoc = (over = {}) => ({
  name: '', description: '', type: 'dm', visibility: 'private', postPolicy: 'members',
  memberRule: {}, memberRuleText: '', memberUids: [A, B, C], leftUids: [],
  memberNames: { [A]: 'A', [B]: 'B', [C]: 'C' },
  createdBy: A, createdByName: 'A', archived: false, ...over,
})

test('[그룹 DM] 3인 이상이면 자동 ID로 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A), ...path('channels', 'group1')), groupDmDoc()))
})

test('[그룹 DM] 2인이면 자동 ID로는 못 만든다 — 그건 dm_ 결정적 ID로만 만든다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', 'group2')), groupDmDoc({
    memberUids: [A, B], memberNames: { [A]: 'A', [B]: 'B' },
  })))
})

test('[그룹 DM] 내가 끼지 않으면 못 만든다', async () => {
  await assertFails(setDoc(doc(as(C), ...path('channels', 'group3')), groupDmDoc({
    createdBy: C, memberUids: [A, B, ADMIN],
  })))
})

test('[그룹 DM] 공개로는 못 만든다', async () => {
  await assertFails(setDoc(doc(as(A), ...path('channels', 'group4')), groupDmDoc({
    visibility: 'public',
  })))
})

test('[DM] 일반 채널의 보관·나가기·삭제는 그대로 된다', async () => {
  await assertSucceeds(updateDoc(doc(as(A), ...path('channels', 'pub')), { archived: true }))
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', 'notice')), {
    leftUids: [B], updatedAt: new Date(),
  }))
  await assertSucceeds(deleteDoc(doc(as(A), ...path('channels', 'pub'))))
})

test('[DM] 제3자는 남의 DM에 메시지를 못 쓴다', async () => {
  await assertFails(setDoc(doc(as(ADMIN), ...path('channels', `dm_${A}_${B}`, 'messages', 'x')), {
    authorUid: ADMIN, authorName: 'ADMIN', body: '끼어들기', refRequestId: null,
  }))
})

// ── 8. 공개 채널 자가 참여 (디렉터리) ──────────────────────────
//
// 디렉터리에서 둘러보다 "참여"를 누르는 경로다. 명단(memberUids)은 비공개 채널에서 곧
// 글 열람 권한(visibleUids)이라, 여기가 뚫리면 남의 비공개 글을 읽는 길이 열린다.

test('[참여] 공개 채널에는 스스로 들어간다', async () => {
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', 'pub')), {
    memberUids: [A, B], leftUids: [], updatedAt: new Date(),
  }))
})

test('[참여] 비공개 채널에는 스스로 못 들어간다 ★', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'priv')), {
    memberUids: [A, B], leftUids: [], updatedAt: new Date(),
  }))
})

test('[참여] 남을 끌어들일 수는 없다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pub')), {
    memberUids: [A, B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[참여] 참여하면서 남을 내보낼 수는 없다 ★', async () => {
  // 자기를 넣는 김에 명단을 갈아치우는 것을 막는다
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pub')), {
    memberUids: [B], leftUids: [], updatedAt: new Date(),
  }))
})

test('[참여] 참여를 핑계로 다른 필드를 못 바꾼다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pub')), {
    memberUids: [A, B], name: '가로챈 이름', updatedAt: new Date(),
  }))
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pub')), {
    memberUids: [A, B], visibility: 'private', updatedAt: new Date(),
  }))
})

test('[참여] 둘러보기 쿼리는 공개 채널만 돌려준다 ★', async () => {
  // 규칙은 필터가 아니라서, 이 쿼리가 통과한다는 것 자체가 비공개가 안 섞인다는 증명이다
  const snap = await assertSucceeds(getDocs(query(
    collection(as(B), ...path('channels')),
    where('visibility', '==', 'public'),
  )))
  assert.ok(snap.docs.length > 0)
  assert.ok(snap.docs.every(d => d.data().visibility === 'public'))
  assert.ok(!snap.docs.some(d => d.id === 'priv'))
})

test('[참여] 조건 없이 채널을 통째로 훑을 수는 없다', async () => {
  await assertFails(getDocs(collection(as(B), ...path('channels'))))
})

// ── 9. "누구나 초대 가능" — 참여자가 남을 데려온다 ────────────────
//
// 자가 참여(§8)와 짝이지만, 움직이는 uid가 나 자신이 아니어도 된다는 점이 다르다.
// 그래서 늘리는 쪽만 열고 줄이는 쪽(내보내기)은 이 조항으로는 아예 못 하게 막았는지가
// 검증의 핵심이다.

test('[초대] openInvite 켠 공개 채널은 만든 사람이 아닌 참여자도 남을 데려온다', async () => {
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', 'open')), {
    memberUids: [A, B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[초대] 참여자가 아니면 남을 데려올 수 없다', async () => {
  // C 자신을 넣는 게 아니라 제3자('teacher-d')를 끌어들이려는 시도라, 자가 참여
  // 조항(selfOnlyUidChange)으로도 못 빠져나간다 — 참여자가 아니라는 것만 걸린다.
  await assertFails(updateDoc(doc(as(C), ...path('channels', 'open')), {
    memberUids: [A, B, 'teacher-d'], updatedAt: new Date(),
  }))
})

test('[초대] openInvite 꺼진 공개 채널에서는 참여자도 남을 못 데려온다 ★', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'pubOpenOff')), {
    memberUids: [A, B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[초대] 초대를 핑계로 남을 내보낼 수는 없다 ★', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'open')), {
    memberUids: [B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[초대] 비공개 채널은 openInvite를 켜놔도 초대가 안 된다 ★', async () => {
  // 참여자 명단이 곧 글 열람 권한이라(visibleUids), 공개 채널에만 여는 것이 원칙이다.
  // B는 만든 사람이 아닌 평범한 참여자라, 이 실패는 오직 이 조항의 판단이다.
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'openPriv')), {
    memberUids: [A, B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[초대] 예전에 나갔던 사람을 다시 데려오면 나감 표시도 같이 지워진다', async () => {
  // 'open' 채널 fixture는 leftUids에 C를 미리 넣어 두었다
  await assertSucceeds(updateDoc(doc(as(B), ...path('channels', 'open')), {
    memberUids: [A, B, C], leftUids: [], updatedAt: new Date(),
  }))
})

test('[초대] 초대를 핑계로 다른 필드를 못 바꾼다', async () => {
  await assertFails(updateDoc(doc(as(B), ...path('channels', 'open')), {
    memberUids: [A, B, C], name: '가로챈 이름', updatedAt: new Date(),
  }))
})

// ── 9. 이메일 발송(emailJobs) — 발신자 위조 방지, Workspace 미연동 학교 차단,
//      "본인 + 관리자만 열람"은 personalNotices와 달리 학교 관리자가 전체를 본다 ──

const A_EMAIL = 'a@test.example'
const B_EMAIL = 'b@test.example'

const emailJob = (over) => ({
  senderUid: A, senderEmail: A_EMAIL, senderName: 'A',
  schoolId: SCHOOL, schoolName: '테스트고',
  subject: '제목', bodyHtml: '<p>내용</p>', bodyText: '내용',
  recipients: [{
    workspaceUserId: 'w1', studentId: '10101', email: 'stu1@test.example', name: '학생1',
    grade: 1, class: 1, number: 1,
    status: 'pending', sentAt: null, gmailMessageId: null, error: null,
  }],
  counts: { total: 1, sent: 0, failed: 0 },
  status: 'queued', failReason: null, targetFilter: { mode: 'manual' },
  createdAt: new Date(), startedAt: null, completedAt: null,
  ...over,
})

test('[이메일] 본인 계정·정상 데이터로 발송 요청을 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'job1')), emailJob()))
})

test('[이메일] senderUid를 남으로 위조할 수 없다', async () => {
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'job2')), emailJob({ senderUid: B })))
})

test('[이메일] senderEmail을 실제 로그인 이메일과 다르게 위조할 수 없다 ★', async () => {
  // 발송 트리거가 senderEmail을 그대로 Gmail impersonate 대상으로 쓰므로, 이 값이
  // 실제 로그인 계정과 다르면 남의 이름으로 발송하는 셈이 된다.
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'job3')), emailJob({ senderEmail: B_EMAIL })))
})

test('[이메일] 이미 발송된 것처럼 status·counts를 조작해 만들 수 없다', async () => {
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'job4')),
    emailJob({ status: 'done', counts: { total: 1, sent: 1, failed: 0 } })))
})

test('[이메일] 수신자가 없는 발송은 만들 수 없다', async () => {
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'job5')),
    emailJob({ recipients: [], counts: { total: 0, sent: 0, failed: 0 } })))
})

test('[이메일] Workspace 연동 자체가 없는 학교는 발송 요청이 막힌다 ★', async () => {
  const otherPath = (...segs) => ['schools', OTHER_SCHOOL, ...segs]
  await assertFails(setDoc(
    doc(as(SUPER, { email: 'super@test.example' }), ...otherPath('emailJobs', 'job1')),
    emailJob({ schoolId: OTHER_SCHOOL, senderUid: SUPER, senderEmail: 'super@test.example' }),
  ))
})

test('[이메일] 본인은 자기가 보낸 발송 내역을 읽는다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'jobR1')), emailJob())
  })
  await assertSucceeds(getDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'jobR1'))))
})

test('[이메일] 같은 학교 다른 교사는 남이 보낸 발송 내역을 못 읽는다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'jobR2')), emailJob())
  })
  await assertFails(getDoc(doc(as(B, { email: B_EMAIL }), ...path('emailJobs', 'jobR2'))))
})

test('[이메일] 학교 관리자는 전체 발송 내역을 읽는다 — personalNotices와 의도적으로 다른 부분', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'jobR3')), emailJob())
  })
  await assertSucceeds(getDoc(doc(as(ADMIN), ...path('emailJobs', 'jobR3'))))
})

test('[이메일] 진행률·상태는 클라이언트가 못 고친다 — 서버(트리거)만 쓴다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'jobU1')), emailJob())
  })
  await assertFails(updateDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'jobU1')), {
    status: 'done', counts: { total: 1, sent: 1, failed: 0 },
  }))
})

// ── 예약 발송 ──────────────────────────────────────────────────────────

const future = () => new Date(Date.now() + 60 * 60 * 1000) // 1시간 뒤
const past = () => new Date(Date.now() - 60 * 60 * 1000)   // 1시간 전

test('[이메일 예약] 미래 시각으로 예약 발송을 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'sched1')),
    emailJob({ status: 'scheduled', scheduledAt: future() })))
})

test('[이메일 예약] 과거·현재 시각으로는 예약을 만들 수 없다 ★', async () => {
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'sched2')),
    emailJob({ status: 'scheduled', scheduledAt: past() })))
})

test('[이메일 예약] 발신자 본인은 아직 발송 전인 예약을 취소할 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'sched3')),
      emailJob({ status: 'scheduled', scheduledAt: future() }))
  })
  await assertSucceeds(updateDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'sched3')), {
    status: 'cancelled', cancelledAt: new Date(),
  }))
})

test('[이메일 예약] 학교 관리자도 남의 예약을 취소할 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'sched4')),
      emailJob({ status: 'scheduled', scheduledAt: future() }))
  })
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('emailJobs', 'sched4')), {
    status: 'cancelled', cancelledAt: new Date(),
  }))
})

test('[이메일 예약] 다른 교사는 남의 예약을 취소할 수 없다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'sched5')),
      emailJob({ status: 'scheduled', scheduledAt: future() }))
  })
  await assertFails(updateDoc(doc(as(B, { email: B_EMAIL }), ...path('emailJobs', 'sched5')), {
    status: 'cancelled', cancelledAt: new Date(),
  }))
})

test('[이메일 예약] 이미 발송 중이거나 끝난 건은 "취소"로 되돌릴 수 없다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'sched6')), emailJob({ status: 'sending' }))
  })
  await assertFails(updateDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'sched6')), {
    status: 'cancelled', cancelledAt: new Date(),
  }))
})

test('[이메일 예약] 취소를 핑계로 다른 필드는 못 바꾼다 ★', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('emailJobs', 'sched7')),
      emailJob({ status: 'scheduled', scheduledAt: future() }))
  })
  await assertFails(updateDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'sched7')), {
    status: 'cancelled', cancelledAt: new Date(), subject: '가로챈 제목',
  }))
})

// ── 세특 개별 발송(kind:'setuk') · 테스트 발송(isTest) ─────────────────

const setukRecipient = (over) => ({
  workspaceUserId: 'w1', email: 'stu1@test.example', name: '학생1',
  grade: 1, class: 1, number: 1, classLabel: '1학년 1반', checkId: 'c1', recordId: 'r1',
  setukText: '세특 내용', setukEdited: false,
  status: 'pending', sentAt: null, gmailMessageId: null, error: null,
  ...over,
})

test('[이메일 세특] 세특 개별 발송 요청을 만들 수 있다', async () => {
  await assertSucceeds(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'setuk1')),
    emailJob({ kind: 'setuk', isTest: false, setuk: { subjectName: '국어' }, recipients: [setukRecipient()] })))
})

test('[이메일 세특] 알 수 없는 kind로는 만들 수 없다', async () => {
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'setuk2')),
    emailJob({ kind: 'other', setuk: { subjectName: '국어' } })))
})

test('[이메일 세특] 테스트 발송은 본인 주소 1명에게만 가능하다', async () => {
  await assertSucceeds(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'setukT1')),
    emailJob({ kind: 'setuk', isTest: true, setuk: { subjectName: '국어' }, recipients: [setukRecipient({ email: A_EMAIL })] })))
})

test('[이메일 세특] 테스트 발송을 핑계로 학생에게 보낼 수 없다 ★', async () => {
  // isTest 발송은 학생 세특에 발송 이력을 남기지 않으므로, 학생 주소를 넣으면 막혀야 한다.
  await assertFails(setDoc(doc(as(A, { email: A_EMAIL }), ...path('emailJobs', 'setukT2')),
    emailJob({ kind: 'setuk', isTest: true, setuk: { subjectName: '국어' }, recipients: [setukRecipient()] })))
})

// ── 학사일정 — 대상자만 보는 항목이 목록 조회로 새지 않는가 ──────
//
// 예전 규칙은 "visibleToUids가 없으면 누구나"였다. 단건 조회는 막았지만 목록 조회에서는
// 그 조건이 늘 참이라 전 교직원에게 제목이 내려갔다(2026-09-21 실측). 규칙이 질의를
// 걸러주지 않는다는 것을 잊고 "필드가 없으면 허용"을 다시 쓰지 않도록 여기에 박아 둔다.

const calendar = (db) => collection(db, ...path('academicCalendar'))

test('학사일정: 대상이 아닌 교사는 그 항목을 단건으로도, 목록으로도 못 가져온다', async () => {
  await assertFails(getDoc(doc(as(B), ...path('academicCalendar', 'req_secret'))))
  // 컬렉션 통째로 요청하는 질의는 거부돼야 한다 — 예전에는 이게 통과하며 전부 내려갔다
  await assertFails(getDocs(query(calendar(as(B)))))
})

test('학사일정: audience로 좁혀 질의하면 볼 수 있는 것만 내려온다', async () => {
  const shared = await assertSucceeds(getDocs(query(calendar(as(B)), where('audience', '==', 'all'))))
  assert.deepEqual(shared.docs.map(d => d.id), ['open'])

  const mineB = await assertSucceeds(getDocs(query(calendar(as(B)), where('audienceUids', 'array-contains', B))))
  assert.equal(mineB.size, 0, 'B는 대상이 아니다')

  const mineA = await assertSucceeds(getDocs(query(calendar(as(A)), where('audienceUids', 'array-contains', A))))
  assert.deepEqual(mineA.docs.map(d => d.id), ['req_secret'], '대상인 A는 자기 것을 본다')
})

test('학사일정: 학교 관리자도 대상이 아니면 못 본다 (쓰기 권한은 그대로)', async () => {
  await assertFails(getDoc(doc(as(ADMIN), ...path('academicCalendar', 'req_secret'))))
  await assertFails(getDocs(query(calendar(as(ADMIN)))))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('academicCalendar', 'new')), {
    title: '체육대회', type: '학사', date: new Date('2026-10-01'), source: 'manual', audience: 'all',
  }))
})

test('학사일정: 슈퍼 관리자는 전체를 본다 (운영 점검용)', async () => {
  const all = await assertSucceeds(getDocs(query(calendar(asSuper()))))
  assert.equal(all.size, 2)
})

// ── 검·인정도서 선정: 전원 제출 전 마감 금지 (2026-10-01) ──────────────
// A = 과목 대표교사, B·C = 위원. submittedUids는 서버 트리거만 쓴다.
async function seedAdoption(submittedUids) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('textbookAdoptions', 'tb')), {
      subjectName: '과목', status: 'collecting', subjectHeadUid: A,
      committeeUids: [A, B, C], externalMemberIds: [], submittedUids,
    })
  })
}
const tb = (db) => doc(db, ...path('textbookAdoptions', 'tb'))

test('교과서 선정: 미제출 위원이 있으면 대표교사도 관리자도 마감할 수 없다', async () => {
  await seedAdoption([A, B])
  await assertFails(updateDoc(tb(as(A)), { status: 'closed' }))
  await assertFails(updateDoc(tb(as(ADMIN)), { status: 'closed' }))
})

test('교과서 선정: 위원 전원이 제출하면 대표교사가 마감할 수 있다', async () => {
  await seedAdoption([A, B, C])
  await assertSucceeds(updateDoc(tb(as(A)), { status: 'closed', aggregate: {} }))
})

test('교과서 선정: 클라이언트는 submittedUids를 고쳐 마감 조건을 우회할 수 없다', async () => {
  await seedAdoption([A])
  await assertFails(updateDoc(tb(as(A)), { submittedUids: [A, B, C] }))
  await assertFails(updateDoc(tb(as(A)), { submittedUids: [A, B, C], status: 'closed' }))
})

test('교과서 선정: 마감 아닌 일반 수정(추천의견 등)은 미제출 위원이 있어도 된다', async () => {
  await seedAdoption([A])
  await assertSucceeds(updateDoc(tb(as(A)), { rubric: [] }))
})

test('교과서 선정: 마감 후 서식3 추천의견은 과목 대표교사가 쓸 수 있고, 일반 위원은 못 쓴다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('textbookAdoptions', 'tb')), {
      subjectName: '과목', status: 'closed', subjectHeadUid: A,
      committeeUids: [A, B, C], externalMemberIds: [], submittedUids: [A, B, C],
      recommendation: { opinions: [{ candidateId: 'c1', rank: 1, text: '' }] },
    })
  })
  const rec = { opinions: [{ candidateId: 'c1', rank: 1, text: 'ㅇ 1순위로 추천함' }] }
  await assertSucceeds(updateDoc(tb(as(A)), { recommendation: rec }))
  await assertFails(updateDoc(tb(as(B)), { recommendation: rec }))
})

test('교과서 선정: 후보 1개(1책 1도서)는 채점 없이 대표교사가 확정할 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('textbookAdoptions', 'one')), {
      subjectName: '과목', status: 'collecting', subjectHeadUid: A,
      candidates: [{ id: 'c1' }], committeeUids: [A, B], externalMemberIds: [], submittedUids: [],
    })
  })
  const one = (db) => doc(db, ...path('textbookAdoptions', 'one'))
  await assertSucceeds(updateDoc(one(as(A)), { status: 'closed', singleBook: true }))
})

test('교과서 선정: 후보가 2개 이상이면 1책 1도서 표시로도 전원 제출을 건너뛸 수 없다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('textbookAdoptions', 'two')), {
      subjectName: '과목', status: 'collecting', subjectHeadUid: A,
      candidates: [{ id: 'c1' }, { id: 'c2' }], committeeUids: [A, B], externalMemberIds: [], submittedUids: [],
    })
  })
  const two = (db) => doc(db, ...path('textbookAdoptions', 'two'))
  await assertFails(updateDoc(two(as(A)), { status: 'closed', singleBook: true }))
})

// ── 학적·고사 관리 (StudentHub) ───────────────────────────────
// A: 학적·결시 담당자로 지정 / B: 2026학년도 2학년 3반 담임 / C: 아무 역할 없는 교사
async function seedHub() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('studentHubManagers', A)), { roles: ['enrollment', 'absence'] })
    await setDoc(doc(db, ...path('teacherAssignments', `2026_${B}`)), {
      uid: B, year: 2026, isHomeroom: true, homeroomGrade: 2, homeroomClassNo: 3,
    })
    await setDoc(doc(db, ...path('exams', 'e1')), { year: 2026, name: '2학기 중간' })
    await setDoc(doc(db, ...path('exams', 'e1', 'absences', 'w1_2-11')), {
      workspaceUserId: 'w1', subjectCode: '2-11', year: 2026, grade: 2, classNo: 3,
      status: 'reported', type: null, reportedBy: { uid: C, name: 'C' },
    })
  })
}
const change = (uid) => ({
  type: 'transferOut', workspaceUserId: 'w9', year: 2026,
  before: { grade: 2, class: 3, number: 7 }, recordedBy: { uid, name: 'x' },
})
const absence = (db) => doc(db, ...path('exams', 'e1', 'absences', 'w1_2-11'))
const classify = (uid, over = {}) => ({
  type: 'illness', reason: '병원', evidenceSubmitted: true,
  classifiedBy: { uid, name: 'x' }, status: 'classified', ...over,
})

test('학적: 지정된 담당자와 관리자만 학적 변동을 기록한다', async () => {
  await seedHub()
  await assertSucceeds(setDoc(doc(as(A), ...path('enrollmentChanges', 'c1')), change(A)))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('enrollmentChanges', 'c2')), change(ADMIN)))
  await assertFails(setDoc(doc(as(C), ...path('enrollmentChanges', 'c3')), change(C)))
  // 기록자를 남으로 적을 수 없다
  await assertFails(setDoc(doc(as(A), ...path('enrollmentChanges', 'c4')), change(B)))
})

test('학적: 다른 학교 교사는 이력을 읽을 수 없다', async () => {
  await seedHub()
  await assertFails(getDoc(doc(as(SUPER), ...path('enrollmentChanges', 'c1'))))
})

test('학적: 담당자 지정은 관리자만 한다', async () => {
  await seedHub()
  await assertFails(setDoc(doc(as(A), ...path('studentHubManagers', C)), { roles: ['exam'] }))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('studentHubManagers', C)), { roles: ['exam'] }))
})

test('고사: 시험 편집은 고사 담당자만 — 학적 담당만 가진 교사는 안 된다', async () => {
  await seedHub()
  await assertFails(updateDoc(doc(as(A), ...path('exams', 'e1')), { name: 'x' }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('exams', 'e1')), { name: 'x' }))
})

test('결시: 교사 누구나 본인 이름으로 보고 상태로 등록한다', async () => {
  await seedHub()
  const d = doc(as(C), ...path('exams', 'e1', 'absences', 'w2_2-11'))
  await assertSucceeds(setDoc(d, { status: 'reported', reportedBy: { uid: C, name: 'C' }, year: 2026, grade: 2, classNo: 1 }))
  const d2 = doc(as(C), ...path('exams', 'e1', 'absences', 'w3_2-11'))
  await assertFails(setDoc(d2, { status: 'confirmed', reportedBy: { uid: C, name: 'C' } }))
})

test('결시: 담임은 자기 반 학생의 유형만 분류한다', async () => {
  await seedHub()
  await assertSucceeds(updateDoc(absence(as(B)), classify(B)))
})

test('결시: 담임이 아닌 교사는 분류할 수 없다', async () => {
  await seedHub()
  await assertFails(updateDoc(absence(as(C)), classify(C)))
})

test('결시: 다른 반 담임은 분류할 수 없다', async () => {
  await seedHub()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(absence(ctx.firestore()), { classNo: 4 })
  })
  await assertFails(updateDoc(absence(as(B)), classify(B)))
})

test('결시: 담임은 허용 필드 밖(과목·학생)을 못 고치고 확정도 못 한다', async () => {
  await seedHub()
  await assertFails(updateDoc(absence(as(B)), classify(B, { subjectCode: '2-12' })))
  await assertFails(updateDoc(absence(as(B)), classify(B, { status: 'confirmed' })))
  await assertFails(updateDoc(absence(as(B)), classify(B, { type: '무단' })))
})

test('결시: 확정된 건은 담임이 다시 못 고치고, 결시 담당자는 고친다', async () => {
  await seedHub()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(absence(ctx.firestore()), { status: 'confirmed', type: 'illness' })
  })
  await assertFails(updateDoc(absence(as(B)), classify(B)))
  await assertSucceeds(updateDoc(absence(as(A)), { type: 'approved' }))
})

// ── StudentHub 사용자 로그 · 대시보드 · 메타 ─────────────────────
test('로그: 본인 이름·서버 시각·정해진 필드로만 남기고, 고치거나 지울 수 없다', async () => {
  await seedHub()
  const { serverTimestamp, Timestamp } = await import('firebase/firestore')
  const ok = { action: 'login', summary: 's', details: [], uid: C, email: 'c@x', name: 'C', at: serverTimestamp() }
  const d = (db, id) => doc(db, ...path('studentHubLogs', id))
  await assertSucceeds(setDoc(d(as(C), 'l1'), ok))
  await assertFails(setDoc(d(as(C), 'l2'), { ...ok, uid: A }))
  await assertFails(setDoc(d(as(C), 'l3'), { ...ok, at: Timestamp.fromMillis(0) }))
  await assertFails(setDoc(d(as(C), 'l4'), { ...ok, extra: 1 }))
  await assertFails(updateDoc(d(as(C), 'l1'), { summary: 'x' }))
  await assertFails(deleteDoc(d(as(ADMIN), 'l1')))
})

test('로그: 열람은 담당자·관리자만', async () => {
  await seedHub()
  await assertSucceeds(getDoc(doc(as(A), ...path('studentHubLogs', 'l1'))))
  await assertSucceeds(getDoc(doc(as(ADMIN), ...path('studentHubLogs', 'l1'))))
  await assertFails(getDoc(doc(as(C), ...path('studentHubLogs', 'l1'))))
})

test('대시보드: 공용은 관리자만 꾸미고 교사 전체가 본다, 개인은 본인만', async () => {
  await seedHub()
  const shared = { scope: 'shared', ownerUid: null, name: 'TV', widgets: [] }
  await assertFails(setDoc(doc(as(A), ...path('studentHubDashboards', 's1')), shared))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('studentHubDashboards', 's1')), shared))
  await assertSucceeds(getDoc(doc(as(C), ...path('studentHubDashboards', 's1'))))
  await assertFails(updateDoc(doc(as(C), ...path('studentHubDashboards', 's1')), { name: 'x' }))

  const mine = { scope: 'personal', ownerUid: C, name: '내 화면', widgets: [] }
  await assertSucceeds(setDoc(doc(as(C), ...path('studentHubDashboards', 'p1')), mine))
  await assertFails(setDoc(doc(as(A), ...path('studentHubDashboards', 'p2')), mine))
  await assertFails(getDoc(doc(as(A), ...path('studentHubDashboards', 'p1'))))
  // 개인 화면을 공용으로 바꿔치기할 수 없다
  await assertFails(updateDoc(doc(as(C), ...path('studentHubDashboards', 'p1')), { scope: 'shared' }))
  // 쿼리 안전성: 공용 목록 쿼리와 내 화면 쿼리
  await assertSucceeds(getDocs(query(collection(as(C), ...path('studentHubDashboards')), where('scope', '==', 'shared'))))
  await assertSucceeds(getDocs(query(collection(as(C), ...path('studentHubDashboards')), where('ownerUid', '==', C))))
})

test('메타·부담임: 나이스 업로드 기록은 학적 담당자만, 교원 배정(부담임)은 관리자만', async () => {
  await seedHub()
  await assertSucceeds(setDoc(doc(as(A), ...path('studentHubMeta', 'roster')), { neisImportedAt: 1 }))
  await assertFails(setDoc(doc(as(C), ...path('studentHubMeta', 'roster')), { neisImportedAt: 1 }))
  await assertFails(updateDoc(doc(as(A), ...path('teacherAssignments', `2026_${B}`)), { isSubHomeroom: true }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('teacherAssignments', `2026_${B}`)), { isSubHomeroom: true, subHomeroomGrade: 2, subHomeroomClassNo: 4 }))
})

test('학교 공통 설정: 관리자만 고치고 교사 전체가 읽는다(학적 담당자도 못 고친다)', async () => {
  await seedHub()
  const d = (db) => doc(db, ...path('studentHubMeta', 'settings'))
  await assertSucceeds(setDoc(d(as(ADMIN)), { bell: [] }))
  await assertFails(setDoc(d(as(A)), { bell: [] }))
  await assertSucceeds(getDoc(d(as(C))))
})

// ── 교감(principal) = StudentHub 관리자 동급, 교장(headmaster) = 전 화면 열람 ──
const VP = 'vice-principal'
const HM = 'headmaster-u'
async function seedLeaders() {
  await seedHub()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', VP), { role: 'principal', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', HM), { role: 'headmaster', schoolId: SCHOOL })
  })
}

test('교감: 담당자 지정·학적 변동·공통 설정·공용 화면·담임 지정을 관리자처럼 한다', async () => {
  await seedLeaders()
  await assertSucceeds(setDoc(doc(as(VP), ...path('studentHubManagers', C)), { roles: ['exam'] }))
  await assertSucceeds(setDoc(doc(as(VP), ...path('enrollmentChanges', 'v1')), change(VP)))
  await assertSucceeds(setDoc(doc(as(VP), ...path('studentHubMeta', 'settings')), { bell: [] }))
  await assertSucceeds(setDoc(doc(as(VP), ...path('studentHubDashboards', 'vs')), { scope: 'shared', ownerUid: null, widgets: [] }))
  await assertSucceeds(updateDoc(doc(as(VP), ...path('teacherAssignments', `2026_${B}`)), { isSubHomeroom: true }))
  await assertSucceeds(getDoc(doc(as(VP), ...path('studentHubLogs', 'l1'))))
})

test('교장: 모두 읽되(로그 포함) 고치지 못한다', async () => {
  await seedLeaders()
  await assertSucceeds(getDoc(doc(as(HM), ...path('studentHubLogs', 'l1'))))
  await assertSucceeds(getDoc(doc(as(HM), ...path('students', 'any'))))
  await assertSucceeds(getDoc(doc(as(HM), ...path('enrollmentChanges', 'c1'))))
  await assertFails(setDoc(doc(as(HM), ...path('studentHubManagers', C)), { roles: ['exam'] }))
  await assertFails(setDoc(doc(as(HM), ...path('enrollmentChanges', 'h1')), change(HM)))
  await assertFails(setDoc(doc(as(HM), ...path('studentHubMeta', 'settings')), { bell: [] }))
  await assertFails(updateDoc(doc(as(HM), ...path('teacherAssignments', `2026_${B}`)), { isSubHomeroom: true }))
  await assertFails(setDoc(doc(as(HM), ...path('studentHubDashboards', 'hs')), { scope: 'shared', ownerUid: null, widgets: [] }))
})

// ── 학생 명단 쓰기 주체 = StudentHub(2026-10) ──────────────────────────
// SCHOOL은 workspaceSync.enabled 학교, OTHER_SCHOOL은 동기화를 쓰지 않는 학교(문서 없음).
// A: 학적 담당자(seedHub) / C: 선택과목 담당자 / B: 일반 교사
async function seedStudents() {
  await seedLeaders()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('studentHubManagers', C)), { roles: ['elective'] })
    await setDoc(doc(db, ...path('students', 'w1')), { name: '가', grade: 2, class: 3, number: 1, source: 'workspaceSync' })
    await setDoc(doc(db, 'users', 'other-t'), { role: 'teacher', schoolId: OTHER_SCHOOL })
    await setDoc(doc(db, 'schools', OTHER_SCHOOL, 'students', 's1'), { name: '나', grade: 1, class: 1, number: 1 })
  })
}
const stu = (db, id = 'w1') => doc(db, ...path('students', id))

test('학생 명단(동기화 학교): 일반 교사는 만들기·고치기·지우기를 못 한다', async () => {
  await seedStudents()
  await assertSucceeds(getDoc(stu(as(B))))
  await assertFails(setDoc(stu(as(B), 'new'), { name: '다' }))
  await assertFails(updateDoc(stu(as(B)), { class: 5 }))
  await assertFails(deleteDoc(stu(as(B))))
})

test('학생 명단(동기화 학교): 학적 담당자·관리자·교감은 쓴다, 교장은 못 쓴다', async () => {
  await seedStudents()
  await assertSucceeds(updateDoc(stu(as(A)), { class: 5 }))
  await assertSucceeds(setDoc(stu(as(ADMIN), 'm1'), { name: '다', source: 'studentHub' }))
  await assertSucceeds(updateDoc(stu(as(VP)), { number: 2 }))
  await assertFails(updateDoc(stu(as(HM)), { number: 3 }))
  await assertSucceeds(deleteDoc(stu(as(A), 'm1')))
})

test('학생 명단(동기화 학교): 선택과목 담당자는 선택과목 필드만 고친다', async () => {
  await seedStudents()
  await assertSucceeds(updateDoc(stu(as(C)), { electiveSubjects: [{ subjectName: '미적분', semester: 1 }], electiveSubjectsUpdatedAt: new Date() }))
  await assertFails(updateDoc(stu(as(C)), { electiveSubjects: [], class: 9 }))
  await assertFails(setDoc(stu(as(C), 'x'), { electiveSubjects: [] }))
  await assertFails(deleteDoc(stu(as(C))))
})

test('선택과목 표 설정: 교사는 읽기만, 선택과목 담당자·관리자는 쓴다', async () => {
  await seedStudents()
  const lay = (db) => doc(db, ...path('electiveLayouts', '2026_3'))
  const data = { year: 2026, grade: 3, sameSemesters: true, semesters: { 1: { order: ['화법과 작문'], groups: [] } } }
  await assertSucceeds(setDoc(lay(as(C)), data))
  await assertSucceeds(getDoc(lay(as(B))))
  await assertFails(setDoc(lay(as(B)), data))
  await assertSucceeds(setDoc(lay(as(ADMIN)), data))
  await assertFails(setDoc(lay(as(HM)), data))
})

test('학생 명단(동기화를 쓰지 않는 학교): 교사가 예전처럼 출결 그룹 CSV로 등록한다', async () => {
  await seedStudents()
  const db = as('other-t')
  await assertSucceeds(setDoc(doc(db, 'schools', OTHER_SCHOOL, 'students', 's2'), { name: '라' }, { merge: true }))
  await assertSucceeds(updateDoc(doc(db, 'schools', OTHER_SCHOOL, 'students', 's1'), { class: 2 }))
})

test('학교 문서: 학적 담당자는 학생 OU 경로만 고친다', async () => {
  await seedStudents()
  await assertSucceeds(updateDoc(doc(as(A), 'schools', SCHOOL), { 'workspaceSync.studentOuPath': '/학생 2027' }))
  await assertSucceeds(updateDoc(doc(as(VP), 'schools', SCHOOL), { 'workspaceSync.studentOuPath': '/학생 2028' }))
  await assertFails(updateDoc(doc(as(A), 'schools', SCHOOL), { 'workspaceSync.enabled': false }))
  await assertFails(updateDoc(doc(as(A), 'schools', SCHOOL), { 'workspaceSync.studentOuPath': '/x', name: '바뀜' }))
  await assertFails(updateDoc(doc(as(B), 'schools', SCHOOL), { 'workspaceSync.studentOuPath': '/x' }))
  await assertFails(updateDoc(doc(as(C), 'schools', SCHOOL), { 'workspaceSync.studentOuPath': '/x' }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), 'schools', SCHOOL), { 'workspaceSync.adminEmail': 'a@b.kr' }))
})

// ── ExamCore(2026-10): 고사 버전·감독 배정 ──────────────────────────────
// A: 학적·결시 담당(seedHub) — 고사 담당 아님 / C: 고사 담당자로 지정
async function seedExamCore() {
  await seedLeaders()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('studentHubManagers', C)), { roles: ['exam'] })
    await setDoc(doc(db, ...path('exams', 'e1')), { name: '2학기 중간', status: 'preparing', revision: 1, versionCount: 1, plan: [] })
    await setDoc(doc(db, ...path('exams', 'e1', 'versions', 'v1')), { versionNo: 1, summary: 's' })
  })
}

/** ExamCore saveExamDraft와 같은 모양의 저장 — 고사 문서 revision +1 · 학년 시트 · 버전을 한 batch로 */
function saveBatch(db, { from = 1, to = from + 1, v = `v${to}` } = {}) {
  const b = writeBatch(db)
  b.update(doc(db, ...path('exams', 'e1')), { plan: [{ subject: 'x' }], revision: to, versionCount: to, latestVersionId: v })
  b.set(doc(db, ...path('exams', 'e1', 'seatings', '2')), { rows: [] })
  b.set(doc(db, ...path('exams', 'e1', 'versions', v)), { versionNo: to })
  b.set(doc(db, ...path('exams', 'e1', 'versionData', v)), { plan: [] })
  return b.commit()
}

test('고사 버전: 고사 담당자·관리자만 남기고, 아무도 고치거나 지우지 못한다', async () => {
  await seedExamCore()
  await assertSucceeds(saveBatch(as(C)))
  await assertSucceeds(saveBatch(as(VP), { from: 2 }))
  await assertFails(saveBatch(as(A), { from: 3 }))
  await assertFails(updateDoc(doc(as(C), ...path('exams', 'e1', 'versions', 'v1')), { summary: 'x' }))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('exams', 'e1', 'versions', 'v1'))))
  await assertSucceeds(getDoc(doc(as(B), ...path('exams', 'e1', 'versions', 'v1'))))
})

test('고사 저장: revision이 정확히 1 올라야 한다 — 남이 먼저 저장한 뒤 덮어쓰기 차단', async () => {
  await seedExamCore()
  // 내가 연 revision(1)이 아니라 이미 지난 값으로 올리면 거부
  await assertFails(saveBatch(as(C), { from: 1, to: 1 }))
  await assertFails(saveBatch(as(C), { from: 1, to: 3 }))
  // revision 없이 계획만 고치기 거부
  await assertFails(updateDoc(doc(as(C), ...path('exams', 'e1')), { plan: [{ subject: 'y' }] }))
  // 학년 시트·버전만 따로 쓰기 거부(고사 문서 revision이 같이 오르지 않음)
  await assertFails(setDoc(doc(as(C), ...path('exams', 'e1', 'seatings', '1')), { rows: [] }))
  await assertFails(setDoc(doc(as(C), ...path('exams', 'e1', 'versions', 'v9')), { versionNo: 9 }))
  await assertFails(setDoc(doc(as(C), ...path('exams', 'e1', 'versionData', 'v9')), { plan: [] }))
  // 저장 묶음 밖 필드(편성 설정·이름)는 revision 없이
  await assertSucceeds(updateDoc(doc(as(C), ...path('exams', 'e1')), { autoSetup: { dates: [] } }))
  await assertSucceeds(updateDoc(doc(as(C), ...path('exams', 'e1')), { name: '바뀜' }))
})

test('고사 마감: 다시 열기 말고는 고사 담당자도 못 고친다 — 결시는 예외', async () => {
  await seedHub()
  await seedExamCore()
  await assertSucceeds(updateDoc(doc(as(C), ...path('exams', 'e1')), { status: 'closed' }))
  await assertFails(saveBatch(as(C)))
  await assertFails(saveBatch(as(ADMIN)))
  await assertFails(updateDoc(doc(as(C), ...path('exams', 'e1')), { autoSetup: { dates: [] } }))
  await assertFails(updateDoc(doc(as(C), ...path('exams', 'e1')), { status: 'preparing', name: 'x' }))
  await assertFails(setDoc(doc(as(C), ...path('exams', 'e1', 'proctor', 'main')), { rev: 1 }))
  // 결시는 마감 뒤에도 등록·확정
  await assertSucceeds(setDoc(doc(as(B), ...path('exams', 'e1', 'absences', 'w5_2-11')),
    { status: 'reported', reportedBy: { uid: B, name: 'B' }, year: 2026, grade: 2, classNo: 3 }))
  // 다시 열면 저장된다
  await assertSucceeds(updateDoc(doc(as(C), ...path('exams', 'e1')), { status: 'preparing' }))
  await assertSucceeds(saveBatch(as(C)))
})

test('고사 만들기·지우기: 만들기는 고사 담당자(revision 0·마감 아님), 지우기는 학교 관리자·교감만', async () => {
  await seedExamCore()
  const e = (db, id) => doc(db, ...path('exams', id))
  await assertSucceeds(setDoc(e(as(C), 'e2'), { name: '새 고사', plan: [], status: 'preparing' }))
  await assertFails(setDoc(e(as(C), 'e3'), { name: 'x', revision: 5 }))
  await assertFails(setDoc(e(as(C), 'e4'), { name: 'x', status: 'closed' }))
  await assertFails(setDoc(e(as(A), 'e5'), { name: 'x' }))
  await assertFails(deleteDoc(e(as(C), 'e1')))
  await assertFails(deleteDoc(e(as(HM), 'e1')))
  await assertSucceeds(deleteDoc(e(as(VP), 'e1')))
  await assertSucceeds(deleteDoc(e(as(ADMIN), 'e2')))
})

test('고사 통째로 지우기: 고사 문서가 없어진 뒤에만 관리자 동급이 하위 문서(버전 포함)를 지운다', async () => {
  await seedExamCore()
  const p = (...segs) => path('exams', 'e1', ...segs)
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...p('seatings', '1')), { rows: {} })
    await setDoc(doc(db, ...p('versionData', 'v1')), { plan: [] })
    await setDoc(doc(db, ...p('proctor', 'main')), { rev: 1 })
    await setDoc(doc(db, ...p('absences', 'w1_1-1')), { status: 'confirmed' })
  })
  // 고사가 있는 동안: 관리자도 버전·학년 시트·감독을 따로 못 지운다
  await assertFails(deleteDoc(doc(as(ADMIN), ...p('versions', 'v1'))))
  await assertFails(deleteDoc(doc(as(ADMIN), ...p('seatings', '1'))))
  await assertFails(deleteDoc(doc(as(ADMIN), ...p('proctor', 'main'))))
  // 고사 담당자는 고사와 함께라도 못 지운다
  const all = (db) => {
    const b = writeBatch(db)
    b.delete(doc(db, ...path('exams', 'e1')))
    for (const s of [['seatings', '1'], ['versions', 'v1'], ['versionData', 'v1'], ['proctor', 'main'], ['absences', 'w1_1-1']]) b.delete(doc(db, ...p(...s)))
    return b.commit()
  }
  await assertFails(all(as(C)))
  // 관리자 동급(교감)은 한 batch로 고사와 하위 문서를 함께 지운다
  await assertSucceeds(all(as(VP)))
})

test('고사 통째로 지우기: 고사가 먼저 지워졌으면 남은 하위 문서도 관리자 동급만 지운다', async () => {
  await seedExamCore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), ...path('exams', 'e1')))
  })
  const v = (db) => doc(db, ...path('exams', 'e1', 'versions', 'v1'))
  await assertFails(deleteDoc(v(as(C))))
  await assertFails(deleteDoc(v(as(HM))))
  await assertSucceeds(deleteDoc(v(as(ADMIN))))
})

test('고사: 다른 학교 관리자는 우리 학교 고사를 못 고치고 못 지운다', async () => {
  await seedExamCore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', 'other-admin'), { role: 'school_admin', schoolId: OTHER_SCHOOL })
  })
  await assertFails(updateDoc(doc(as('other-admin'), ...path('exams', 'e1')), { name: 'x' }))
  await assertFails(deleteDoc(doc(as('other-admin'), ...path('exams', 'e1'))))
})

test('감독 배정: 교사 전체가 보고, 고사 담당자·관리자만 고친다(교장은 못 고친다)', async () => {
  await seedExamCore()
  const d = (db) => doc(db, ...path('exams', 'e1', 'proctor', 'main'))
  await assertSucceeds(setDoc(d(as(C)), { rev: 1, assignments: [] }))
  await assertSucceeds(setDoc(d(as(ADMIN)), { rev: 2, assignments: [] }))
  await assertFails(setDoc(d(as(B)), { rev: 3 }))
  await assertFails(setDoc(d(as(HM)), { rev: 3 }))
  await assertSucceeds(getDoc(d(as(B))))
})

// ── 교시별 버튼 출석(periodLogs) ────────────────────────────────
// 학생은 열린 교시에, 본인 학번으로, 교실 화면의 코드를 맞혀야만 출석을 쓸 수 있다.
const STU = 'student-s'
const STU2 = 'student-t'
const OUTSIDER = 'student-x'
const TODAY = '2026-10-22'

async function seedPeriodEvent(session = { date: TODAY, period: 5, sessionId: 'sess1' }) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', STU), { role: 'student', schoolId: SCHOOL, studentId: '10101' })
    await setDoc(doc(db, 'users', STU2), { role: 'student', schoolId: SCHOOL, studentId: '10102' })
    await setDoc(doc(db, 'users', OUTSIDER), { role: 'student', schoolId: SCHOOL, studentId: '20101' })
    await setDoc(doc(db, ...path('studentGroups', 'g1')), { name: '잔류', studentIds: ['10101', '10102'], createdBy: A })
    await setDoc(doc(db, ...path('events', 'pe')), {
      name: '잔류학생 지도', type: '기타', checkinMode: 'button', studentGroupId: 'g1',
      qrToken: 'qr', createdBy: A, periodSession: session,
    })
    await setDoc(doc(db, ...path('events', 'pe', 'periodSessionSecrets', 'sess1')), { code: '47' })
  })
}

async function periodCheckin(db, over = {}) {
  const { serverTimestamp } = await import('firebase/firestore')
  const data = {
    studentId: '10101', studentName: '학생', grade: 1, class: 1, number: 1,
    date: TODAY, period: 5, sessionId: 'sess1', code: '47', method: 'button',
    checkedAt: serverTimestamp(), ...over,
  }
  const id = over.id ?? `${data.date}-p${data.period}-${data.studentId}`
  delete data.id
  return setDoc(doc(db, ...path('events', 'pe', 'periodLogs', id)), data)
}

test('교시 출석: 열린 교시에 본인 학번·맞는 코드면 학생이 쓸 수 있다', async () => {
  await seedPeriodEvent()
  await assertSucceeds(periodCheckin(as(STU)))
})

test('교시 출석: 코드가 틀리면 거부', async () => {
  await seedPeriodEvent()
  await assertFails(periodCheckin(as(STU), { code: '12' }))
})

test('교시 출석: 다른 학생 학번으로 대신 쓸 수 없다', async () => {
  await seedPeriodEvent()
  await assertFails(periodCheckin(as(STU), { studentId: '10102' }))
})

test('교시 출석: 그룹 명단에 없는 학생은 코드를 알아도 못 쓴다', async () => {
  await seedPeriodEvent()
  await assertFails(periodCheckin(as(OUTSIDER), { studentId: '20101' }))
})

test('교시 출석: 마감됐거나 다른 교시·다른 세션이면 거부', async () => {
  await seedPeriodEvent(null)
  await assertFails(periodCheckin(as(STU)))
  await seedPeriodEvent()
  await assertFails(periodCheckin(as(STU), { period: 6 }))
  await assertFails(periodCheckin(as(STU), { sessionId: 'old' }))
  await assertFails(periodCheckin(as(STU), { id: 'wrong-id' }))
})

test('교시 출석: 시각 조작·추가 필드·수동 출석 흉내는 거부', async () => {
  await seedPeriodEvent()
  const { Timestamp } = await import('firebase/firestore')
  await assertFails(periodCheckin(as(STU), { checkedAt: Timestamp.fromMillis(0) }))
  await assertFails(periodCheckin(as(STU), { extra: 1 }))
  await assertFails(periodCheckin(as(STU), { method: 'manual' }))
})

test('교시 출석: 학생은 한 번 쓴 기록을 고치거나 지울 수 없고, 교사는 수동 처리한다', async () => {
  await seedPeriodEvent()
  await assertSucceeds(periodCheckin(as(STU)))
  const log = (db) => doc(db, ...path('events', 'pe', 'periodLogs', `${TODAY}-p5-10101`))
  await assertFails(periodCheckin(as(STU)))
  await assertFails(deleteDoc(log(as(STU))))
  await assertSucceeds(updateDoc(log(as(A)), { method: 'absent', reason: '조퇴' }))
  await assertSucceeds(deleteDoc(log(as(A))))
})

test('교시 출석: 코드 문서는 교사만 읽고, 학생은 본인 기록만 get', async () => {
  await seedPeriodEvent()
  await assertFails(getDoc(doc(as(STU), ...path('events', 'pe', 'periodSessionSecrets', 'sess1'))))
  await assertSucceeds(getDoc(doc(as(A), ...path('events', 'pe', 'periodSessionSecrets', 'sess1'))))
  await assertSucceeds(periodCheckin(as(STU2), { studentId: '10102' }))
  await assertFails(getDoc(doc(as(STU), ...path('events', 'pe', 'periodLogs', `${TODAY}-p5-10102`))))
  await assertSucceeds(getDoc(doc(as(STU), ...path('events', 'pe', 'periodLogs', `${TODAY}-p5-10101`))))
  await assertFails(getDocs(collection(as(STU), ...path('events', 'pe', 'periodLogs'))))
  await assertSucceeds(getDocs(collection(as(A), ...path('events', 'pe', 'periodLogs'))))
})

test('출결 이벤트: 공동 담당교사는 coTeacherUids 조회로 이벤트를 찾고 출석 세션을 다룰 수 있다', async () => {
  await seedPeriodEvent()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), ...path('events', 'pe')), { coTeacherUids: [B], coTeachers: [{ uid: B, name: 'B' }] })
  })
  const q = (db) => query(collection(db, ...path('events')), where('coTeacherUids', 'array-contains', B))
  const snap = await assertSucceeds(getDocs(q(as(B))))
  assert.equal(snap.size, 1)
  await assertSucceeds(updateDoc(doc(as(B), ...path('events', 'pe')), { periodSession: null }))
})

// ── 학사일정 제작 도구(2026-10) ──────────────────────────────────
// A: 2027 학년도 편집자(부장) / B: 편집자 아님 / ADMIN: 학교 관리자
async function seedAcademicPlan() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('academicPlanYears', '2027')), { editorUids: [A], confirmedPlanId: null })
    await setDoc(doc(db, ...path('academicPlans', 'p1')), {
      year: 2027, name: '초안 A', status: 'draft', events: [], holidays: [],
      revision: 1, versionCount: 1, latestVersionId: 'v1', createdBy: A,
    })
    await setDoc(doc(db, ...path('academicPlans', 'p1', 'versions', 'v1')), { versionNo: 1 })
  })
}

/** planRepo.savePlan과 같은 모양 — 초안 revision +1 · 요약 · 스냅숏을 한 batch로 */
function savePlanBatch(db, { from = 1, to = from + 1, v = `v${to}`, extra = {} } = {}) {
  const b = writeBatch(db)
  b.update(doc(db, ...path('academicPlans', 'p1')), {
    events: [{ id: 'e1', date: '2027-03-02', title: '개학', kind: '개학' }],
    revision: to, versionCount: to, latestVersionId: v, ...extra,
  })
  b.set(doc(db, ...path('academicPlans', 'p1', 'versions', v)), { versionNo: to })
  b.set(doc(db, ...path('academicPlans', 'p1', 'versionData', v)), { events: [] })
  return b.commit()
}

test('학사일정: 교직원 전체가 초안과 수정 기록을 읽는다', async () => {
  await seedAcademicPlan()
  await assertSucceeds(getDoc(doc(as(B), ...path('academicPlans', 'p1'))))
  await assertSucceeds(getDocs(query(collection(as(B), ...path('academicPlans')), where('year', '==', 2027))))
  await assertSucceeds(getDoc(doc(as(B), ...path('academicPlans', 'p1', 'versions', 'v1'))))
  await assertFails(getDoc(doc(as(SUPER), ...path('academicPlans', 'p1'))))
})

test('학사일정: 편집자 명단(학년도 설정)은 학교 관리자만 고친다', async () => {
  await seedAcademicPlan()
  await assertFails(updateDoc(doc(as(A), ...path('academicPlanYears', '2027')), { editorUids: [A, B] }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('academicPlanYears', '2027')), { editorUids: [A, B] }))
})

test('학사일정: 단계(stage)·확정 판(confirmations)은 관리자만 바꾼다', async () => {
  await seedAcademicPlan()
  await assertFails(savePlanBatch(as(A), { extra: { stage: 'detail' } }))
  await assertFails(savePlanBatch(as(A), { extra: { confirmations: [{ no: 1, stage: 'frame' }] } }))
  await assertSucceeds(savePlanBatch(as(ADMIN), { extra: { stage: 'detail', confirmations: [{ no: 1, stage: 'frame' }] } }))
})

test('학사일정: 접속 표시(viewers)는 자기 것만, 의견은 쓴 사람만 고친다', async () => {
  await seedAcademicPlan()
  const viewer = (who, uid) => doc(as(who), ...path('academicPlans', 'p1', 'viewers', uid))
  await assertSucceeds(setDoc(viewer(B, B), { name: 'B', lastSeen: 1 }))
  await assertFails(setDoc(viewer(B, A), { name: 'A', lastSeen: 1 }))
  await assertSucceeds(getDocs(collection(as(A), ...path('academicPlans', 'p1', 'viewers'))))
  await assertFails(deleteDoc(viewer(A, B)))
  await assertSucceeds(deleteDoc(viewer(B, B)))

  const c = (who) => doc(as(who), ...path('academicPlans', 'p1', 'comments', 'c1'))
  await assertFails(setDoc(c(B), { text: '가', by: { uid: A, name: 'A' } }))
  await assertSucceeds(setDoc(c(B), { text: '5/14는 비 오면 연기', by: { uid: B, name: 'B' } }))
  await assertSucceeds(getDoc(c(A)))
  await assertFails(updateDoc(c(A), { text: '고침' }))
  await assertSucceeds(updateDoc(c(B), { text: '5/14 우천 시 5/21' }))
  await assertFails(updateDoc(c(B), { by: { uid: A, name: 'A' } }))
  await assertFails(deleteDoc(c(A)))
  await assertSucceeds(deleteDoc(c(ADMIN)))
})

test('학사일정: 부서 색은 편집자도 고치지만, 같이 편집자 명단을 바꾸면 거부', async () => {
  await seedAcademicPlan()
  await assertSucceeds(updateDoc(doc(as(A), ...path('academicPlanYears', '2027')), { deptColors: { 교무부: 'teal' } }))
  await assertFails(updateDoc(doc(as(A), ...path('academicPlanYears', '2027')), { deptColors: { 교무부: 'pink' }, editorUids: [A, B] }))
  await assertFails(updateDoc(doc(as(B), ...path('academicPlanYears', '2027')), { deptColors: { 교무부: 'pink' } }))
})

test('학사일정 저장: 편집자·관리자만, revision이 정확히 1 올라야 한다', async () => {
  await seedAcademicPlan()
  await assertFails(savePlanBatch(as(B)))
  await assertFails(savePlanBatch(as(A), { from: 1, to: 1 }))
  await assertFails(savePlanBatch(as(A), { from: 1, to: 3 }))
  await assertSucceeds(savePlanBatch(as(A)))
  await assertSucceeds(savePlanBatch(as(ADMIN), { from: 2 }))
  // revision 없이 일정만 고치기, 버전만 따로 쓰기 거부
  await assertFails(updateDoc(doc(as(A), ...path('academicPlans', 'p1')), { events: [] }))
  await assertFails(setDoc(doc(as(A), ...path('academicPlans', 'p1', 'versions', 'v9')), { versionNo: 9 }))
  // 이름은 revision 없이
  await assertSucceeds(updateDoc(doc(as(A), ...path('academicPlans', 'p1')), { name: '초안 B' }))
  // 수정 기록은 아무도 고치지 못한다
  await assertFails(updateDoc(doc(as(ADMIN), ...path('academicPlans', 'p1', 'versions', 'v1')), { versionNo: 0 }))
})

test('학사일정 확정: 편집자는 못 하고 관리자만', async () => {
  await seedAcademicPlan()
  await assertFails(updateDoc(doc(as(A), ...path('academicPlans', 'p1')), { status: 'confirmed' }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('academicPlans', 'p1')), { status: 'confirmed', confirmedBy: ADMIN }))
  await assertFails(updateDoc(doc(as(A), ...path('academicPlans', 'p1')), { year: 2028 }))
})

test('학사일정 초안 만들기: 그 학년도 편집자만, revision 0·초안 상태로', async () => {
  await seedAcademicPlan()
  const plan = (over) => ({ year: 2027, name: '초안 C', status: 'draft', events: [], holidays: [], revision: 0, createdBy: A, ...over })
  await assertSucceeds(setDoc(doc(as(A), ...path('academicPlans', 'p2')), plan()))
  await assertFails(setDoc(doc(as(B), ...path('academicPlans', 'p3')), plan({ createdBy: B })))
  await assertFails(setDoc(doc(as(A), ...path('academicPlans', 'p4')), plan({ status: 'confirmed' })))
  await assertFails(setDoc(doc(as(A), ...path('academicPlans', 'p5')), plan({ year: 2028 }))) // 2028 편집자 아님
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('academicPlans', 'p6')), plan({ year: 2028, createdBy: ADMIN })))
})

test('학사일정 지우기: 초안은 만든 사람이 기록까지 한 batch로, 남의 초안은 못 지운다', async () => {
  await seedAcademicPlan()
  await assertFails(deleteDoc(doc(as(B), ...path('academicPlans', 'p1'))))
  // 초안이 있는 동안 기록만 지우기 거부
  await assertFails(deleteDoc(doc(as(A), ...path('academicPlans', 'p1', 'versions', 'v1'))))
  const db = as(A)
  const b = writeBatch(db)
  b.delete(doc(db, ...path('academicPlans', 'p1')))
  b.delete(doc(db, ...path('academicPlans', 'p1', 'versions', 'v1')))
  await assertSucceeds(b.commit())
})

// ── 업무분장 만들기(2026-10) ──────────────────────────────────────
// A: 2027 학년도 편집자(인사자문위원) / B: 편집자 아님 / ADMIN: 학교 관리자 / PRIN: 교감(편집자 명단에 없어도 관리자)
const PRIN = 'principal-u'
const dp = (...segs) => path('dutyPlanYears', '2027', ...segs)
async function seedDutyPlan() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', PRIN), { role: 'principal', schoolId: SCHOOL })
    await setDoc(doc(db, ...dp()), { editorUids: [A], wish: { open: false } })
    const plan = (over) => ({
      year: 2027, name: '업무분장안', kind: 'cards', stage: 'draft', shared: false,
      departments: [], duties: [], homerooms: [], subjectHeads: [], staffPool: [],
      revision: 1, versionCount: 1, latestVersionId: 'v1', createdBy: A, ...over,
    })
    await setDoc(doc(db, ...dp('plans', 'draft1')), plan())
    await setDoc(doc(db, ...dp('plans', 'review1')), plan({ stage: 'review', shared: true }))
    await setDoc(doc(db, ...dp('plans', 'final1')), plan({ stage: 'confirmed', shared: true }))
    await setDoc(doc(db, ...dp('plans', 'draft1', 'versions', 'v1')), { versionNo: 1 })
    await setDoc(doc(db, ...path('dutyCatalog', 'k1')), { title: '고사1', holderUids: [A], holders: [{ year: 2026, uid: A }] })
  })
}

/** dutyPlanRepo.savePlan과 같은 모양 — revision +1 · 요약 · 스냅숏을 한 batch로 */
function saveDutyBatch(db, planId, { from = 1, to = from + 1, v = `v${to}`, extra = {} } = {}) {
  const b = writeBatch(db)
  b.update(doc(db, ...dp('plans', planId)), {
    duties: [{ id: 'd1', title: '고사1' }], revision: to, versionCount: to, latestVersionId: v, ...extra,
  })
  b.set(doc(db, ...dp('plans', planId, 'versions', v)), { versionNo: to })
  b.set(doc(db, ...dp('plans', planId, 'versionData', v)), { duties: [] })
  return b.commit()
}

test('업무분장: 1차 초안은 편집자·관리자만, 공람·확정본은 교직원 누구나 읽는다', async () => {
  await seedDutyPlan()
  await assertSucceeds(getDoc(doc(as(A), ...dp('plans', 'draft1'))))
  await assertSucceeds(getDoc(doc(as(PRIN), ...dp('plans', 'draft1'))))
  await assertFails(getDoc(doc(as(B), ...dp('plans', 'draft1'))))
  await assertSucceeds(getDoc(doc(as(B), ...dp('plans', 'review1'))))
  await assertSucceeds(getDoc(doc(as(B), ...dp('plans', 'final1'))))
  await assertFails(getDoc(doc(as(SUPER, {}), ...dp('plans', 'final1')))) // 다른 학교 교사
})

test('업무분장 [쿼리]: 비편집자는 shared 조건을 붙여야 목록이 뜨고, 편집자는 조건 없이 본다', async () => {
  await seedDutyPlan()
  const col = (who) => collection(as(who), ...dp('plans'))
  await assertFails(getDocs(col(B)))
  const shared = await assertSucceeds(getDocs(query(col(B), where('shared', '==', true))))
  assert.equal(shared.size, 2)
  const all = await assertSucceeds(getDocs(col(A)))
  assert.equal(all.size, 3)
  await assertSucceeds(getDocs(col(PRIN)))
})

test('업무분장: 수정 기록은 편집자만 본다 — 공람 중이라도 1차 때 기록이 섞여 있다', async () => {
  await seedDutyPlan()
  await assertSucceeds(getDoc(doc(as(A), ...dp('plans', 'draft1', 'versions', 'v1'))))
  await assertFails(getDocs(collection(as(B), ...dp('plans', 'review1', 'versions'))))
})

test('업무분장 저장: 편집자만, revision +1, 확정본은 관리자만 고친다', async () => {
  await seedDutyPlan()
  await assertFails(saveDutyBatch(as(B), 'draft1'))
  await assertFails(saveDutyBatch(as(A), 'draft1', { to: 3 }))
  await assertSucceeds(saveDutyBatch(as(A), 'draft1'))
  await assertSucceeds(saveDutyBatch(as(A), 'review1'))
  await assertFails(saveDutyBatch(as(A), 'final1'))
  await assertSucceeds(saveDutyBatch(as(PRIN), 'final1'))
  await assertFails(updateDoc(doc(as(A), ...dp('plans', 'draft1')), { duties: [] })) // revision 없이
  await assertSucceeds(updateDoc(doc(as(A), ...dp('plans', 'draft1')), { name: '업무분장안 2' }))
})

test('업무분장 단계: 관리자만 바꾸고, shared는 단계와 늘 맞아야 한다', async () => {
  await seedDutyPlan()
  const ref = (who) => doc(as(who), ...dp('plans', 'draft1'))
  await assertFails(updateDoc(ref(A), { stage: 'review', shared: true }))
  await assertFails(updateDoc(ref(ADMIN), { stage: 'review' })) // shared를 같이 안 켜면 거부
  await assertFails(updateDoc(ref(ADMIN), { shared: true })) // 1차 초안을 공개로 돌리기 거부
  await assertSucceeds(updateDoc(ref(PRIN), { stage: 'review', shared: true }))
})

test('업무분장 만들기: 편집자는 1차 초안으로만, 확정본 들여오기는 관리자만', async () => {
  await seedDutyPlan()
  const plan = (over) => ({ year: 2027, name: '새 안', kind: 'cards', stage: 'draft', shared: false, duties: [], revision: 0, createdBy: A, ...over })
  await assertSucceeds(setDoc(doc(as(A), ...dp('plans', 'n1')), plan()))
  await assertFails(setDoc(doc(as(B), ...dp('plans', 'n2')), plan({ createdBy: B })))
  await assertFails(setDoc(doc(as(A), ...dp('plans', 'n3')), plan({ stage: 'confirmed', shared: true })))
  await assertFails(setDoc(doc(as(A), ...dp('plans', 'n4')), plan({ year: 2028 }))) // 경로와 다른 학년도
  await assertSucceeds(setDoc(doc(as(ADMIN), ...dp('plans', 'n5')), plan({ stage: 'confirmed', shared: true, createdBy: ADMIN })))
})

test('업무분장 의견: 편집자는 언제나, 교직원은 2차 공람 중에만', async () => {
  await seedDutyPlan()
  const c = (who, planId, id) => doc(as(who), ...dp('plans', planId, 'comments', id))
  const body = (uid) => ({ text: '이 업무는 나누면 좋겠습니다', by: { uid, name: uid } })
  await assertSucceeds(setDoc(c(A, 'draft1', 'c1'), body(A)))
  await assertFails(setDoc(c(B, 'draft1', 'c2'), body(B)))
  await assertSucceeds(setDoc(c(B, 'review1', 'c3'), body(B)))
  await assertFails(setDoc(c(B, 'final1', 'c4'), body(B)))
  await assertFails(getDocs(collection(as(B), ...dp('plans', 'draft1', 'comments'))))
  await assertSucceeds(getDocs(collection(as(B), ...dp('plans', 'review1', 'comments'))))
})

test('업무분장 접속 표시: 읽을 수 있는 편성안에서 자기 것만', async () => {
  await seedDutyPlan()
  await assertFails(setDoc(doc(as(B), ...dp('plans', 'draft1', 'viewers', B)), { lastSeen: 1 }))
  await assertSucceeds(setDoc(doc(as(B), ...dp('plans', 'review1', 'viewers', B)), { lastSeen: 1 }))
  await assertFails(setDoc(doc(as(B), ...dp('plans', 'review1', 'viewers', A)), { lastSeen: 1 }))
})

test('업무분장 학년도 설정: 편집자 명단은 관리자, 편집자는 희망원 기간·학급 수만', async () => {
  await seedDutyPlan()
  await assertFails(updateDoc(doc(as(A), ...dp()), { editorUids: [A, B] }))
  await assertSucceeds(updateDoc(doc(as(A), ...dp()), { wish: { open: true, deadline: null } }))
  await assertFails(updateDoc(doc(as(B), ...dp()), { wish: { open: true } }))
  await assertSucceeds(updateDoc(doc(as(PRIN), ...dp()), { editorUids: [A, B] }))
})

test('업무분장 희망원: 기간 중 본인만 쓰고, 본인과 편집자만 본다', async () => {
  await seedDutyPlan()
  const w = (who, uid) => doc(as(who), ...dp('wishes', uid))
  const body = (uid) => ({ year: 2027, uid, choices: [{ rank: 1, dutyKey: 'k1' }] })
  await assertFails(setDoc(w(B, B), body(B))) // 기간 아님
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), ...dp()), { wish: { open: true, deadline: null } }))
  await assertSucceeds(setDoc(w(B, B), body(B)))
  await assertFails(setDoc(w(B, C), body(C)))
  await assertFails(getDoc(w(C, B)))
  await assertSucceeds(getDoc(w(A, B)))
  await assertSucceeds(getDocs(collection(as(A), ...dp('wishes'))))
  await assertFails(getDocs(collection(as(B), ...dp('wishes'))))
  // 마감이 지나면 못 고친다
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), ...dp()), { wish: { open: true, deadline: new Date('2020-01-01') } }))
  await assertFails(setDoc(w(B, B), body(B)))
})

test('업무 안내·인수인계: 전·현 담당자는 안내를 고치고 노트를 쓴다, 다른 교사는 읽기만', async () => {
  await seedDutyPlan()
  const k = (who) => doc(as(who), ...path('dutyCatalog', 'k1'))
  await assertSucceeds(getDoc(k(B)))
  await assertSucceeds(updateDoc(k(A), { guide: { overview: '정기고사 정담당' } }))
  await assertFails(updateDoc(k(A), { holderUids: [A, B] }))
  await assertFails(updateDoc(k(B), { guide: { overview: '내 마음대로' } }))
  const n = (who, id) => doc(as(who), ...path('dutyCatalog', 'k1', 'notes', id))
  const note = (uid) => ({ year: 2026, kind: '인수인계', text: '시감표는 3주 전에', by: { uid, name: uid } })
  await assertSucceeds(setDoc(n(A, 'n1'), note(A)))
  await assertFails(setDoc(n(B, 'n2'), note(B)))
  await assertSucceeds(setDoc(n(ADMIN, 'n3'), note(ADMIN)))
  await assertSucceeds(getDoc(n(B, 'n1')))
  await assertFails(updateDoc(n(B, 'n1'), { text: '고침' }))
  await assertSucceeds(updateDoc(n(A, 'n1'), { text: '시감표는 4주 전에' }))
  await assertSucceeds(deleteDoc(n(ADMIN, 'n1')))
})

test('업무분장 지우기: 1차 초안은 만든 사람이 기록까지 한 batch로', async () => {
  await seedDutyPlan()
  await assertFails(deleteDoc(doc(as(B), ...dp('plans', 'draft1'))))
  await assertFails(deleteDoc(doc(as(A), ...dp('plans', 'draft1', 'versions', 'v1'))))
  await assertFails(deleteDoc(doc(as(A), ...dp('plans', 'review1'))))
  const db = as(A)
  const b = writeBatch(db)
  b.delete(doc(db, ...dp('plans', 'draft1')))
  b.delete(doc(db, ...dp('plans', 'draft1', 'versions', 'v1')))
  await assertSucceeds(b.commit())
})

// ── 선택과목 분반 배정(smart-class-flow, 2026-11) ─────────────────
// A: 작업을 만든 선택과목 담당자 / B: 다른 선택과목 담당자 / C: 담당자 아닌 교사 / H: 교장(열람) / ADMIN: 학교 관리자
// SUPER(토큰 없이): 다른 학교 교사
const sp = (...segs) => path('sectioningProjects', ...segs)
const H = 'headmaster-h'
async function seedSectioning() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', H), { role: 'headmaster', schoolId: SCHOOL })
    await setDoc(doc(db, ...path('studentHubManagers', A)), { roles: ['elective'] })
    await setDoc(doc(db, ...path('studentHubManagers', B)), { roles: ['elective', 'exam'] })
    await setDoc(doc(db, ...path('studentHubManagers', C)), { roles: ['exam'] })
    await setDoc(doc(db, ...sp('p1')), { title: '2-2', requests: { 10101: [0, 1] }, revision: 1, createdBy: A })
    await setDoc(doc(db, ...sp('p1', 'versions', 'v1')), { name: '1차', data: {}, createdBy: B })
  })
}

test('분반 배정: 선택과목 담당자만 읽고 만든다, 교장은 읽기만, 다른 교사·다른 학교는 못 본다', async () => {
  await seedSectioning()
  await assertSucceeds(getDoc(doc(as(B), ...sp('p1'))))
  await assertSucceeds(getDocs(collection(as(B), ...sp())))
  await assertSucceeds(getDoc(doc(as(H), ...sp('p1'))))
  await assertSucceeds(getDoc(doc(as(ADMIN), ...sp('p1'))))
  await assertFails(getDoc(doc(as(C), ...sp('p1'))))
  await assertFails(getDoc(doc(as(SUPER), ...sp('p1'))))
  await assertSucceeds(setDoc(doc(as(B), ...sp('p2')), { title: 'x', revision: 0, createdBy: B }))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...sp('p5')), { title: 'x', revision: 0, createdBy: ADMIN }))
  await assertFails(setDoc(doc(as(C), ...sp('p6')), { title: 'x', revision: 0, createdBy: C }))
  await assertFails(setDoc(doc(as(H), ...sp('p7')), { title: 'x', revision: 0, createdBy: H }))
  await assertFails(setDoc(doc(as(B), ...sp('p3')), { title: 'x', revision: 0, createdBy: A }))
  await assertFails(setDoc(doc(as(B), ...sp('p4')), { title: 'x', revision: 5, createdBy: B }))
})

test('분반 배정: 저장은 담당자가 revision +1일 때만, 만든 사람은 못 바꾼다', async () => {
  await seedSectioning()
  const ref = doc(as(B), ...sp('p1'))
  await assertSucceeds(updateDoc(ref, { title: '고침', revision: 2 }))
  await assertFails(updateDoc(ref, { title: '덮어쓰기', revision: 2 }))
  await assertFails(updateDoc(ref, { revision: 3, createdBy: B }))
  await assertFails(updateDoc(doc(as(H), ...sp('p1')), { title: '교장', revision: 3 }))
  await assertFails(updateDoc(doc(as(C), ...sp('p1')), { title: '일반', revision: 3 }))
})

test('분반 배정: 삭제는 만든 담당자·관리자, 버전은 고치지 않는다', async () => {
  await seedSectioning()
  await assertFails(updateDoc(doc(as(B), ...sp('p1', 'versions', 'v1')), { name: '바꿈' }))
  await assertFails(setDoc(doc(as(B), ...sp('p1', 'versions', 'v2')), { name: 'x', createdBy: A }))
  await assertSucceeds(setDoc(doc(as(B), ...sp('p1', 'versions', 'v2')), { name: 'x', createdBy: B }))
  await assertFails(setDoc(doc(as(C), ...sp('p1', 'versions', 'v3')), { name: 'x', createdBy: C }))
  await assertSucceeds(deleteDoc(doc(as(A), ...sp('p1', 'versions', 'v1'))))  // 작업 만든 사람은 남의 버전도
  await assertFails(deleteDoc(doc(as(B), ...sp('p1'))))
  await assertSucceeds(deleteDoc(doc(as(A), ...sp('p1'))))
})

test('ClassFlow 사용자 로그: 본인 이름·서버 시각으로만 쓰고, 담당자·교장만 읽고, 고치지 못한다', async () => {
  await seedSectioning()
  const log = (uid) => ({ action: 'login', summary: '접속', details: [], targetId: null, uid, email: '', name: uid, at: serverTimestamp() })
  await assertSucceeds(setDoc(doc(as(C), ...path('classflowLogs', 'l1')), log(C)))
  await assertFails(setDoc(doc(as(C), ...path('classflowLogs', 'l2')), log(A)))
  await assertFails(setDoc(doc(as(C), ...path('classflowLogs', 'l3')), { ...log(C), extra: 1 }))
  await assertSucceeds(getDoc(doc(as(A), ...path('classflowLogs', 'l1'))))
  await assertSucceeds(getDoc(doc(as(H), ...path('classflowLogs', 'l1'))))
  await assertFails(getDoc(doc(as(C), ...path('classflowLogs', 'l1'))))
  await assertFails(updateDoc(doc(as(A), ...path('classflowLogs', 'l1')), { summary: 'x' }))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('classflowLogs', 'l1'))))
})

// ── 수능 시험장 양식(CSAT-Docs) — 암호문 작업공간 ────────────────
// A: 수능 담당자(csat) / B: 담당자 아님 / ADMIN: 학교 관리자 / CH: 교장
const CH = 'headmaster-csat'
const ws = (...segs) => path('csatWorkspaces', '2027', ...segs)
const sealed = (ver, uid) => ({ iv: 'aXY=', ct: 'Y3Q=', ver, updatedBy: uid, updatedByName: '이름', updatedAt: serverTimestamp() })
async function seedCsat() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', CH), { role: 'headmaster', schoolId: SCHOOL })
    await setDoc(doc(db, ...path('studentHubManagers', A)), { roles: ['csat'] })
    await setDoc(doc(db, ...path('studentHubManagers', B)), { roles: ['exam'] })
  })
}

test('CSAT 작업공간: 수능 담당자·관리자·교장만 만들고 읽는다, 다른 교사·다른 학교는 못 본다', async () => {
  await seedCsat()
  const wsDoc = (uid) => ({ key: { salt: 's', iter: 600000, wrapped: { iv: 'i', ct: 'c' } }, createdBy: uid, createdByName: uid, createdAt: serverTimestamp() })
  await assertFails(setDoc(doc(as(B), ...ws()), wsDoc(B)))
  await assertFails(setDoc(doc(as(A), ...ws()), wsDoc(B)))                      // 만든 사람은 본인
  await assertFails(setDoc(doc(as(A), ...ws()), { ...wsDoc(A), names: ['평문'] })) // 다른 필드 금지
  await assertSucceeds(setDoc(doc(as(A), ...ws()), wsDoc(A)))
  await assertSucceeds(getDoc(doc(as(A), ...ws())))
  await assertSucceeds(getDoc(doc(as(ADMIN), ...ws())))
  await assertSucceeds(getDoc(doc(as(CH), ...ws())))
  await assertFails(getDoc(doc(as(B), ...ws())))
  await assertFails(getDoc(doc(as(SUPER), ...ws())))
  // 비밀번호 바꾸기 — key만 바꿀 수 있다
  await assertSucceeds(updateDoc(doc(as(A), ...ws()), { key: { salt: 's2', iter: 600000, wrapped: { iv: 'i2', ct: 'c2' } } }))
  await assertFails(updateDoc(doc(as(A), ...ws()), { createdBy: B }))
})

test('CSAT 섹션: 암호문 필드만, 버전은 정확히 1씩, 쓴 사람은 본인, 파기는 담당자', async () => {
  await seedCsat()
  const ref = (uid, s = 'proctors') => doc(as(uid), ...ws('sections', s))
  await assertFails(setDoc(ref(A), { ...sealed(1, A), names: ['홍길동'] }))  // 평문 필드 거부
  await assertFails(setDoc(ref(A, 'other'), sealed(1, A)))                   // 정해진 섹션만
  await assertFails(setDoc(ref(A), sealed(2, A)))                            // 처음은 1
  await assertFails(setDoc(ref(A), sealed(1, B)))                            // 쓴 사람은 본인
  await assertFails(setDoc(ref(B), sealed(1, B)))                            // 담당자 아님
  await assertSucceeds(setDoc(ref(A), sealed(1, A)))
  await assertFails(setDoc(ref(ADMIN), sealed(1, ADMIN)))                    // 다른 PC 변경을 덮어쓰기(버전 그대로) 거부
  await assertSucceeds(setDoc(ref(ADMIN), sealed(2, ADMIN)))
  await assertFails(getDoc(ref(B)))
  await assertSucceeds(getDoc(ref(CH)))
  await assertFails(deleteDoc(ref(B)))
  await assertSucceeds(deleteDoc(ref(A)))
})

// ── 학교 규정집(Codex-Edu) ────────────────────────────────────────
// A: 규정 담당자(regulation) / B: 담당자 아님 / ADMIN: 학교 관리자 / RH: 교장
const RH = 'headmaster-reg'
async function seedRegulation() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', RH), { role: 'headmaster', schoolId: SCHOOL })
    await setDoc(doc(db, 'users', 'student-r'), { role: 'student', schoolId: SCHOOL })
    await setDoc(doc(db, ...path('studentHubManagers', A)), { roles: ['regulation'] })
    await setDoc(doc(db, ...path('regulationBooks', 'main')), { title: '규정집', regulations: [] })
    await setDoc(doc(db, ...path('regulations', 'r1')), { title: '학칙', currentVersionId: 'v1' })
    await setDoc(doc(db, ...path('regulations', 'r1', 'versions', 'v1')), { nodes: [] })
    await setDoc(doc(db, ...path('regulationAmendments', 'done')), { regId: 'r1', status: 'applied', createdBy: A })
  })
}

test('규정집 열람: 교직원·교장은 읽고, 학생·다른 학교는 못 읽는다', async () => {
  await seedRegulation()
  for (const uid of [A, B, RH, ADMIN]) {
    await assertSucceeds(getDoc(doc(as(uid), ...path('regulationBooks', 'main'))))
    await assertSucceeds(getDoc(doc(as(uid), ...path('regulations', 'r1', 'versions', 'v1'))))
  }
  await assertFails(getDoc(doc(as('student-r'), ...path('regulationBooks', 'main'))))
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), ...path('regulations', 'r1'))))
  await assertFails(getDoc(doc(as('outsider'), ...path('regulations', 'r1'))))
})

test('규정집 현행본: 관리자만 쓰고, 버전은 만든 뒤 고치거나 지울 수 없다', async () => {
  await seedRegulation()
  await assertFails(setDoc(doc(as(A), ...path('regulations', 'r2')), { title: 'x' }))        // 담당자도 현행본 직접 쓰기 불가
  await assertFails(setDoc(doc(as(B), ...path('regulationBooks', 'main')), { title: 'x' }))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('regulations', 'r2')), { title: 'x' }))
  await assertSucceeds(setDoc(doc(as(ADMIN), ...path('regulations', 'r1', 'versions', 'v2')), { nodes: [] }))
  await assertFails(updateDoc(doc(as(ADMIN), ...path('regulations', 'r1', 'versions', 'v1')), { nodes: [1] }))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('regulations', 'r1', 'versions', 'v1'))))
})

test('규정 개정안: 담당자가 만들고 고치며, 확정은 관리자만, 확정된 안은 그대로 둔다', async () => {
  await seedRegulation()
  const amd = (uid, over = {}) => ({ regId: 'r1', status: 'draft', createdBy: uid, ...over })
  await assertFails(setDoc(doc(as(B), ...path('regulationAmendments', 'a1')), amd(B)))           // 담당자 아님
  await assertFails(setDoc(doc(as(A), ...path('regulationAmendments', 'a1')), amd(B)))           // 만든 사람은 본인
  await assertFails(setDoc(doc(as(A), ...path('regulationAmendments', 'a1')), amd(A, { status: 'applied' })))
  await assertSucceeds(setDoc(doc(as(A), ...path('regulationAmendments', 'a1')), amd(A)))
  await assertFails(getDoc(doc(as(B), ...path('regulationAmendments', 'a1'))))                   // 작업 중인 안은 담당자·교장만
  await assertSucceeds(getDoc(doc(as(RH), ...path('regulationAmendments', 'a1'))))
  await assertSucceeds(updateDoc(doc(as(A), ...path('regulationAmendments', 'a1')), { status: 'review' }))
  await assertFails(updateDoc(doc(as(A), ...path('regulationAmendments', 'a1')), { status: 'applied' }))
  await assertSucceeds(updateDoc(doc(as(ADMIN), ...path('regulationAmendments', 'a1')), { status: 'applied' }))
  await assertFails(updateDoc(doc(as(ADMIN), ...path('regulationAmendments', 'done')), { status: 'draft' }))
  await assertFails(deleteDoc(doc(as(ADMIN), ...path('regulationAmendments', 'done'))))
  // 작업 기록 — 본인 이름으로 쌓기만
  const log = (uid) => ({ uid, action: 'modify', nodeId: 'n1', at: serverTimestamp() })
  await assertFails(setDoc(doc(as(A), ...path('regulationAmendments', 'a1', 'log', 'l1')), log(B)))
  await assertSucceeds(setDoc(doc(as(A), ...path('regulationAmendments', 'a1', 'log', 'l1')), log(A)))
  await assertFails(updateDoc(doc(as(A), ...path('regulationAmendments', 'a1', 'log', 'l1')), { action: 'add' }))
})

test('규정집 외부 공개 사본: 누구나 읽고, 그 학교 관리자만 쓴다', async () => {
  await seedRegulation()
  const anon = env.unauthenticatedContext().firestore()
  await assertSucceeds(setDoc(doc(as(ADMIN), 'publicRegulationBooks', SCHOOL), { title: '규정집', regulations: [] }))
  await assertSucceeds(setDoc(doc(as(ADMIN), 'publicRegulationBooks', SCHOOL, 'regulations', 'r1'), { title: '학칙', nodes: [] }))
  await assertSucceeds(setDoc(doc(as(ADMIN), 'publicRegulationBooks', SCHOOL, 'search', '0'), { entries: [] }))
  await assertFails(setDoc(doc(as(ADMIN), 'publicRegulationBooks', SCHOOL, 'secret', 'x'), { a: 1 }))      // 정해진 하위만
  await assertFails(setDoc(doc(as(A), 'publicRegulationBooks', SCHOOL, 'regulations', 'r2'), { title: 'x' })) // 규정 담당자도 불가
  await assertFails(setDoc(doc(as(ADMIN), 'publicRegulationBooks', OTHER_SCHOOL), { title: 'x' }))           // 다른 학교
  await assertSucceeds(getDoc(doc(anon, 'publicRegulationBooks', SCHOOL)))
  await assertSucceeds(getDoc(doc(anon, 'publicRegulationBooks', SCHOOL, 'regulations', 'r1')))
  await assertSucceeds(getDocs(collection(anon, 'publicRegulationBooks', SCHOOL, 'regulations')))
  await assertFails(setDoc(doc(anon, 'publicRegulationBooks', SCHOOL), { title: 'x' }))
})


// ── ExamCore(2026-11): 대기실 출석 대시보드 ───────────────────────────
// 태블릿(로그인 없음)은 대시보드 코드(TOKEN)로, 학생은 학생용 코드(CODE)로. C: 고사 담당 / B: 일반 교사
const ST = 'student-1'
const ST2 = 'student-2'
const OST = 'student-other'
const TOKEN = 'T'.repeat(32)
const CODE = 'C'.repeat(20)
const SESSION = '2026-12-14_0930'
const anon = () => env.unauthenticatedContext().firestore()
const board = (db, t = TOKEN) => doc(db, ...path('exams', 'e1', 'waitingBoards', t))
const mark = (db, t = TOKEN, id = `${SESSION}_k1`) => doc(db, ...path('exams', 'e1', 'waitingBoards', t, 'marks', id))
const codeDoc = (db, c = CODE) => doc(db, ...path('exams', 'e1', 'waitingCodes', c))
const checkin = (db, uid = ST, id = `${SESSION}_${uid}`, c = CODE) => doc(db, ...path('exams', 'e1', 'waitingCodes', c, 'checkins', id))
const asStudent = (uid = ST, email = `${uid}@s.test`) => as(uid, { email })
const checkinData = (uid = ST, over = {}) => ({ slot: SESSION, uid, email: `${uid}@s.test`, at: serverTimestamp(), ...over })
const later = () => new Date(Date.now() + 86400000)
const boardData = (over = {}) => ({ room: '멀티미디어실', dateStr: '2026-12-14', code: CODE, examName: '기말', sessions: [{ id: SESSION, students: [{ key: 'k1', name: '가' }] }], expiresAt: later(), ...over })

async function seedBoard({ expired = false } = {}) {
  await seedExamCore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'users', ST), { role: 'student', schoolId: SCHOOL, studentId: '20204' })
    await setDoc(doc(db, 'users', ST2), { role: 'student', schoolId: SCHOOL, studentId: '20205' })
    await setDoc(doc(db, 'users', OST), { role: 'student', schoolId: OTHER_SCHOOL, studentId: '20204' })
    const expiresAt = expired ? new Date(Date.now() - 1000) : later()
    await setDoc(board(db), boardData({ expiresAt }))
    await setDoc(codeDoc(db), { room: '멀티미디어실', dateStr: '2026-12-14', expiresAt })
  })
}

test('[출석 대시보드] 대시보드 코드를 아는 태블릿은 로그인 없이 명단을 읽고 수동 출석을 쓴다', async () => {
  await seedBoard()
  await assertSucceeds(getDoc(board(anon())))
  await assertSucceeds(setDoc(mark(anon()), { present: true, at: serverTimestamp() }))
  await assertSucceeds(getDocs(collection(anon(), ...path('exams', 'e1', 'waitingBoards', TOKEN, 'marks'))))
  await assertSucceeds(deleteDoc(mark(anon())))
  await assertFails(setDoc(mark(anon()), { present: true, at: serverTimestamp(), who: 'x' }))
})

test('[출석 대시보드] 코드를 모르면 못 연다 — 목록 조회·없는 코드·짧은 코드 모두 막힘', async () => {
  await seedBoard()
  await assertFails(getDocs(collection(anon(), ...path('exams', 'e1', 'waitingBoards'))))
  await assertFails(getDoc(board(anon(), 'X'.repeat(32))))
  await assertFails(getDocs(collection(anon(), ...path('exams', 'e1', 'waitingCodes'))))
  await assertFails(setDoc(mark(anon(), 'X'.repeat(32)), { present: true, at: serverTimestamp() }))
  await assertFails(setDoc(board(anon(), 'Y'.repeat(32)), boardData()))
  await assertFails(updateDoc(board(anon()), { room: 'x' }))
})

test('[출석 대시보드] 기간이 지나면 태블릿도 학생도 막힌다', async () => {
  await seedBoard({ expired: true })
  await assertFails(getDoc(board(anon())))
  await assertFails(setDoc(mark(anon()), { present: true, at: serverTimestamp() }))
  await assertFails(setDoc(checkin(asStudent()), checkinData()))
  await assertSucceeds(getDoc(board(as(B)))) // 교사는 계속 본다
})

test('[출석 대시보드] 학생은 자기 출석을 세션마다 한 건 — 고치기·남의 이름·다른 이메일·다른 학교 막힘', async () => {
  await seedBoard()
  await assertSucceeds(setDoc(checkin(asStudent()), checkinData()))
  await assertFails(setDoc(checkin(asStudent()), checkinData(ST, { slot: SESSION })))
  await assertFails(setDoc(checkin(asStudent(), ST2), checkinData(ST2)))
  await assertFails(setDoc(checkin(asStudent(), ST, `${SESSION}_${ST2}`), checkinData(ST)))
  await assertFails(setDoc(checkin(asStudent(ST2), ST2), checkinData(ST2, { email: 'other@s.test' })))
  await assertFails(setDoc(checkin(asStudent(OST), OST), checkinData(OST)))
  await assertFails(setDoc(checkin(asStudent(ST2), ST2, `${SESSION}_${ST2}`, 'Z'.repeat(20)), checkinData(ST2)))
  // 태블릿은 학생용 코드로 출석을 읽는다(로그인 없음), 학생은 대시보드를 못 연다(코드가 다르다)
  await assertSucceeds(getDocs(collection(anon(), ...path('exams', 'e1', 'waitingCodes', CODE, 'checkins'))))
  await assertSucceeds(getDoc(codeDoc(anon())))
  await assertFails(getDoc(board(asStudent(), 'Q'.repeat(32))))
})

test('[출석 대시보드] 만들기·지우기는 고사 담당만, 교사는 목록을 본다', async () => {
  await seedBoard()
  const T2 = 'U'.repeat(32)
  await assertFails(setDoc(board(as(B), T2), boardData()))
  await assertSucceeds(setDoc(board(as(C), T2), boardData()))
  await assertFails(setDoc(board(as(C), 'V'.repeat(32)), boardData({ expiresAt: new Date(Date.now() + 200 * 86400000) })))
  await assertSucceeds(getDocs(collection(as(B), ...path('exams', 'e1', 'waitingBoards'))))
  await assertFails(deleteDoc(board(as(B))))
  await assertSucceeds(deleteDoc(board(as(C))))
  await assertFails(getDoc(board(anon()))) // 지우면 태블릿도 못 연다
})

// ── 시험장 무선 점검(2026-11): 기기 코드로 로그인 없이 전송 ─────────────────
const DEV = 'D'.repeat(32)
const DEV_OFF = 'E'.repeat(32)
const DEV_OTHER = 'F'.repeat(32) // 다른 고사 배정
const rfRecord = (over = {}) => ({
  recordId: 'r1', deviceKey: DEV, deviceName: '무선신호탐지기1', examId: 'e1', examName: '기말', sessionKey: '2026-12-14|08:30', sessionLabel: '08:30~09:20',
  date: '2026-12-14', floor: '2층', room: '2-1', startedAt: 1, endedAt: 2, state: 'complete', findings: [], note: '', summary: '',
  wifi: [], ble: [], hasPhoto: false, floorClosed: false, schemaVersion: 2, uploadedAt: serverTimestamp(), ...over,
})
const rfDoc = (db, col, id = 'r1', exam = 'e1') => doc(db, ...path('exams', exam, col, id))

async function seedRf() {
  await seedExamCore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('rfDevices', DEV)), { name: '무선신호탐지기1', active: true, assign: { examId: 'e1', sessions: [] } })
    await setDoc(doc(db, ...path('rfDevices', DEV_OFF)), { name: '꺼진 기기', active: false, assign: { examId: 'e1', sessions: [] } })
    await setDoc(doc(db, ...path('rfDevices', DEV_OTHER)), { name: '다른 고사', active: true, assign: { examId: 'e2', sessions: [] } })
  })
}

test('[무선 점검] 사용 중인 기기는 로그인 없이 자기 문서(배정)를 읽고, 꺼진 기기·목록은 막힌다', async () => {
  await seedRf()
  await assertSucceeds(getDoc(doc(anon(), ...path('rfDevices', DEV))))
  await assertFails(getDoc(doc(anon(), ...path('rfDevices', DEV_OFF))))
  await assertFails(getDocs(collection(anon(), ...path('rfDevices'))))
  await assertSucceeds(getDocs(collection(as(B), ...path('rfDevices'))))
})

test('[무선 점검] 기기 등록·끄기는 고사 담당만', async () => {
  await seedRf()
  const K = 'G'.repeat(32)
  await assertFails(setDoc(doc(as(B), ...path('rfDevices', K)), { name: 'x', active: true }))
  await assertFails(setDoc(doc(anon(), ...path('rfDevices', K)), { name: 'x', active: true }))
  await assertSucceeds(setDoc(doc(as(C), ...path('rfDevices', K)), { name: '무선신호탐지기2', active: true }))
  await assertSucceeds(updateDoc(doc(as(C), ...path('rfDevices', DEV)), { active: false }))
  await assertFails(getDoc(doc(anon(), ...path('rfDevices', DEV))))
})

test('[무선 점검] 기기 코드로 기록·최초 수신·사진을 올린다 — 수신은 한 번만, 재전송은 같은 기기만', async () => {
  await seedRf()
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord()))
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ hasPhoto: true }))) // 재전송
  // 0.4.0 — 기준선 유무·비교한 기준선·기준선 수집 시각, SSID 든 관측값
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ hasBaseline: true, baselineAt: 1, baselineWifi: [{ token: 't', rssi: -50, frequency: 2412, ssid: 'SCHOOL', width: 20, randomMac: false }], wifi: [{ token: 't', rssi: -45, frequency: 5765, ssid: 'iPhone', width: 40, randomMac: true }] })))
  // 0.5.0 — Wi-Fi MAC(bssid)·Bluetooth 기기별 목록
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ wifi: [{ token: 't', rssi: -45, frequency: 5765, ssid: 'iPhone', bssid: '06:aa:bb:cc:dd:ee' }], bleDevices: [{ address: 'aa:bb:cc:00:00:01', name: 'Buds2', max: -50, avg: -55, count: 2, firstSec: 0, lastSec: 2 }] })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ secret: 1 }))) // 모르는 칸
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfReceipts'), { recordId: 'r1', deviceKey: DEV, firstReceivedAt: serverTimestamp() }))
  await assertFails(setDoc(rfDoc(anon(), 'rfReceipts'), { recordId: 'r1', deviceKey: DEV, firstReceivedAt: serverTimestamp() })) // 덮어쓰기 금지
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfPhotos'), { recordId: 'r1', deviceKey: DEV, jpeg: 'AAAA', uploadedAt: serverTimestamp() }))
  await assertSucceeds(getDoc(rfDoc(as(B), 'rfRecords')))
  await assertFails(getDoc(rfDoc(anon(), 'rfRecords'))) // 기기는 기록을 읽지 못한다
})

test('[무선 점검] 꺼진 기기·다른 고사 배정 기기·없는 코드·필드 위반은 막힌다', async () => {
  await seedRf()
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ deviceKey: DEV_OFF })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ deviceKey: DEV_OTHER })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ deviceKey: 'H'.repeat(32) })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ extra: 1 })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ recordId: 'r2' })))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ state: 'running' })))
  await assertFails(setDoc(rfDoc(anon(), 'rfPhotos'), { recordId: 'r1', deviceKey: DEV, jpeg: 'A'.repeat(900001), uploadedAt: serverTimestamp() }))
})

test('[무선 점검] 점검 기록 지우기는 고사 담당만 — 기록·최초 수신·본부 처리·사진', async () => {
  await seedRf()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore()
    for (const col of ['rfRecords', 'rfReceipts', 'rfReviews', 'rfPhotos']) await setDoc(doc(f, ...path('exams', 'e1', col, 'r1')), { recordId: 'r1' })
  })
  for (const col of ['rfRecords', 'rfReceipts', 'rfReviews', 'rfPhotos']) {
    await assertFails(deleteDoc(rfDoc(as(B), col)))
    await assertFails(deleteDoc(rfDoc(anon(), col)))
    await assertSucceeds(deleteDoc(rfDoc(as(C), col)))
  }
})

test('[무선 점검] 남의 기기 기록은 덮어쓰지 못하고, 본부 처리는 교사가 자기 이름으로', async () => {
  await seedRf()
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), ...path('rfDevices', 'J'.repeat(32))), { name: '2번', active: true, assign: { examId: 'e1', sessions: [] } })
  })
  await assertSucceeds(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord()))
  await assertFails(setDoc(rfDoc(anon(), 'rfRecords'), rfRecord({ deviceKey: 'J'.repeat(32) })))
  await assertSucceeds(setDoc(rfDoc(as(B), 'rfReviews'), { checked: true, memo: '연락함', by: { uid: B, name: 'B' }, at: serverTimestamp() }))
  await assertFails(setDoc(rfDoc(as(B), 'rfReviews', 'r2'), { checked: true, memo: '', by: { uid: A, name: 'A' }, at: serverTimestamp() }))
  await assertFails(setDoc(rfDoc(anon(), 'rfReviews', 'r3'), { checked: true, memo: '', by: { uid: 'x', name: '' }, at: serverTimestamp() }))
})

test('[무선 점검] 특이사항별 처리(items)·학교의 알려진 신호(MAC)', async () => {
  await seedRf()
  const item = { 'newWifi|t1': { status: 'dismissed', reason: '학교 공유기', by: 'B', at: 1 } }
  await assertSucceeds(setDoc(rfDoc(as(B), 'rfReviews'), { checked: true, memo: '', items: item, by: { uid: B, name: 'B' }, at: serverTimestamp() }))
  await assertFails(setDoc(rfDoc(as(B), 'rfReviews', 'r2'), { checked: true, memo: '', items: 'x', by: { uid: B, name: 'B' }, at: serverTimestamp() }))
  const mac = '00:01:42:5e:aa:01'
  const known = (uid, extra = {}) => ({ bssid: mac, ssid: 'BROADCAST', reason: '방송·시설 장비', examId: 'e1', by: { uid, name: '' }, at: serverTimestamp(), ...extra })
  const kref = (ctx, id = mac) => doc(ctx, ...path('rfKnownSignals', id))
  await assertSucceeds(setDoc(kref(as(B)), known(B)))
  await assertSucceeds(getDoc(kref(as(A))))
  await assertFails(getDoc(kref(anon())))
  await assertFails(setDoc(kref(as(B)), known(A))) // 남의 이름
  await assertFails(setDoc(kref(as(B), 'AA:BB:CC:DD:EE:FF'), known(B, { bssid: 'AA:BB:CC:DD:EE:FF' }))) // 소문자 MAC만
  await assertFails(setDoc(kref(as(B), '00:01:42:5e:aa:02'), known(B))) // 문서 ID와 다른 MAC
  await assertFails(setDoc(kref(as(B)), known(B, { extra: 1 })))
  await assertFails(setDoc(kref(anon()), known('x')))
  await assertFails(deleteDoc(kref(as(A)))) // 등록하지 않은 교사
  await assertSucceeds(deleteDoc(kref(as(B)))) // 등록한 사람
  await assertSucceeds(setDoc(kref(as(B)), known(B)))
  await assertSucceeds(deleteDoc(kref(as(C)))) // 고사 담당
})

// ── 시험 안내·Q&A 공개 페이지(/exam-guide) ─────────────────────
// C: 고사 담당(exam) / B: 아무 역할 없는 교사 / 비로그인: 학생·학부모
async function seedExamGuide() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('studentHubManagers', C)), { roles: ['exam'] })
    await setDoc(doc(db, ...path('examGuides', 'g1')), { title: '기말고사 안내', intro: '', sections: [], updatedBy: C, updatedByName: 'C', updatedAt: serverTimestamp() })
    await setDoc(doc(db, ...path('examGuides', 'g1', 'qna', 'q1')), { category: '필기구', q: '샤프?', a: '금지', order: 10, updatedBy: C, updatedByName: 'C', updatedAt: serverTimestamp() })
  })
}
const guideDoc = (db) => doc(db, ...path('examGuides', 'g1'))
const qnaDoc = (db, id = 'q1') => doc(db, ...path('examGuides', 'g1', 'qna', id))
const guideData = (uid, over = {}) => ({ title: '안내', intro: '', sections: [{ id: 's1', title: '시간표', body: '' }], updatedBy: uid, updatedByName: 'x', updatedAt: serverTimestamp(), ...over })
const qnaData = (uid, over = {}) => ({ category: '가방', q: '가방은?', a: '복도', order: 20, updatedBy: uid, updatedByName: 'x', updatedAt: serverTimestamp(), ...over })

test('[시험 안내] 로그인 없이 안내와 Q&A를 읽는다', async () => {
  await seedExamGuide()
  await assertSucceeds(getDoc(guideDoc(anon())))
  await assertSucceeds(getDocs(collection(anon(), ...path('examGuides', 'g1', 'qna'))))
})

test('[시험 안내] 고사 담당·관리자만 쓰고, 일반 교사·비로그인은 못 쓴다', async () => {
  await seedExamGuide()
  await assertSucceeds(setDoc(guideDoc(as(C)), guideData(C)))
  await assertSucceeds(setDoc(guideDoc(as(ADMIN)), guideData(ADMIN)))
  await assertFails(setDoc(guideDoc(as(B)), guideData(B)))
  await assertFails(setDoc(guideDoc(anon()), guideData('x')))
  await assertSucceeds(setDoc(qnaDoc(as(C), 'q2'), qnaData(C)))
  await assertFails(setDoc(qnaDoc(as(B), 'q3'), qnaData(B)))
  await assertFails(setDoc(qnaDoc(anon(), 'q4'), qnaData('x')))
  await assertFails(deleteDoc(qnaDoc(as(B))))
  await assertSucceeds(deleteDoc(qnaDoc(as(C))))
})

test('[시험 안내] 쓴 사람은 본인, 정해진 필드만', async () => {
  await seedExamGuide()
  await assertFails(setDoc(guideDoc(as(C)), guideData(ADMIN)))
  await assertFails(setDoc(guideDoc(as(C)), guideData(C, { extra: 1 })))
  await assertFails(setDoc(qnaDoc(as(C), 'q5'), qnaData(C, { order: '1' })))
  await assertFails(setDoc(qnaDoc(as(C), 'q6'), qnaData(C, { a: 'x'.repeat(4001) })))
})

// ── 연수 서명부 — 서명 지우기(주관자·관리자) ──────────────────────
test('연수 서명: 본인만 쓰고, 주관자·관리자는 남의 서명을 지울 수 있다', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, ...path('trainings', 't1')), { title: '연수', createdBy: A, members: [], status: 'open' })
    await setDoc(doc(db, ...path('trainings', 't1', 'signatures', B)), { uid: B, name: 'B' })
    await setDoc(doc(db, ...path('trainings', 't1', 'signatures', 'x_guest')), { uid: null, name: '외부', via: 'guest' })
  })
  const asA = env.authenticatedContext(A).firestore()
  const asC = env.authenticatedContext(C).firestore()
  const asAdmin = env.authenticatedContext(ADMIN).firestore()
  // 쓰기는 본인 문서만
  await assertSucceeds(setDoc(doc(asC, ...path('trainings', 't1', 'signatures', C)), { uid: C, name: 'C' }))
  await assertFails(setDoc(doc(asC, ...path('trainings', 't1', 'signatures', B)), { uid: B, name: '가짜' }))
  await assertFails(setDoc(doc(asA, ...path('trainings', 't1', 'signatures', 'x_new')), { name: '외부' }))
  // 지우기: 주관자 A·관리자 O, 다른 교사 C X
  await assertFails(deleteDoc(doc(asC, ...path('trainings', 't1', 'signatures', B))))
  await assertSucceeds(deleteDoc(doc(asA, ...path('trainings', 't1', 'signatures', 'x_guest'))))
  await assertSucceeds(deleteDoc(doc(asAdmin, ...path('trainings', 't1', 'signatures', B))))
  // 본인 서명은 본인이 지울 수 있다(예전과 같음)
  await assertSucceeds(deleteDoc(doc(asC, ...path('trainings', 't1', 'signatures', C))))
})
