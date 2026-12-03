const { initializeApp } = require('firebase-admin/app')
const { getFirestore, Timestamp } = require('firebase-admin/firestore')
const { getAuth } = require('firebase-admin/auth')
const { getStorage } = require('firebase-admin/storage')
const { onSchedule } = require('firebase-functions/v2/scheduler')
const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { setGlobalOptions } = require('firebase-functions/v2')
const { defineString } = require('firebase-functions/params')
const evaluationPlanParser = require('./evaluationPlanParser')
const evaluationPlanSync = require('./evaluationPlanSync')

initializeApp()
setGlobalOptions({ region: 'asia-northeast3', maxInstances: 10 })

const SUPER_ADMIN_EMAIL = defineString('SUPER_ADMIN_EMAIL')

const { syncWorkspaceDirectory, runWorkspaceSyncNow } = require('./workspaceSync')
exports.syncWorkspaceDirectory = syncWorkspaceDirectory
exports.runWorkspaceSyncNow = runWorkspaceSyncNow

const { syncAcademicCalendar, runAcademicCalendarSyncNow } = require('./academicCalendarSync')
exports.syncAcademicCalendar = syncAcademicCalendar
exports.runAcademicCalendarSyncNow = runAcademicCalendarSyncNow

// 학사일정 제작 도구 — 공휴일 조회, 확정본을 학교 구글 캘린더에 반영
const academicPlanPublish = require('./academicPlanPublish')
exports.fetchKoreanHolidays = academicPlanPublish.fetchKoreanHolidays
exports.publishAcademicPlan = academicPlanPublish.publishAcademicPlan
// 새 초안 — 나이스 학사일정 가져오기
exports.neisSchedule = require('./neisSchedule').neisSchedule

const callSystem = require('./callSystem')
exports.generatePairingCode = callSystem.generatePairingCode
exports.claimKioskDevice = callSystem.claimKioskDevice
exports.getKioskTeachers = callSystem.getKioskTeachers
exports.lookupStudentName = callSystem.lookupStudentName
exports.submitCallRequest = callSystem.submitCallRequest
exports.expireCallRequests = callSystem.expireCallRequests

// 마이그레이션 함수
const postDeletion = require('./postDeletion')
exports.deletePostDeep = postDeletion.deletePostDeep

// 채널 완전 삭제 — 채널 안 캔버스·메시지·첨부까지 함께
const channelDeletion = require('./channelDeletion')
exports.deleteChannelDeep = channelDeletion.deleteChannelDeep

// 캔버스 북마크(링크 미리보기) — CanvasEditor.jsx
const linkPreview = require('./linkPreview')
exports.fetchLinkPreview = linkPreview.fetchLinkPreview

const migrations = require('./migrations/migrateStudentsToWorkspaceId')
exports.migrateStudentsToWorkspaceId = migrations.migrateStudentsToWorkspaceId
exports.rollbackStudentsMigration = migrations.rollbackStudentsMigration

const groupMigrations = require('./migrations/migrateStudentGroups')
exports.migrateStudentGroups = groupMigrations.migrateStudentGroups

// 소속·직군을 인증 토큰에 심는다 — Storage 규칙이 Firestore를 읽지 않아도 되게
// 연수 서명부 — 로그인 없이 서명(QR)
exports.trainingGuestSign = require('./trainingGuestSign').trainingGuestSign

const userClaims = require('./userClaims')
exports.syncUserClaims = userClaims.syncUserClaims
exports.refreshMyClaims = userClaims.refreshMyClaims

// 사전 등록 구성원 로그인 없이 활성화 (강사 등)
const staffActivation = require('./staffActivation')
exports.activatePreApprovedStaff = staffActivation.activatePreApprovedStaff

// 스마트교무실 → StudentHub(학적·고사 관리) 재로그인 없이 이동
const studentHub = require('./studentHub')
exports.issueHubHandoffToken = studentHub.issueHubHandoffToken

// ExamCore 감독 배정 — 컴시간 공개 시간표에서 교사별 수업 시각(수업 시간 피하기)
exports.fetchComciganTimetable = require('./comcigan').fetchComciganTimetable

// 평가 운영 계획 확정 → 교직원 관리(기본배정·과목배정) 자동 반영
exports.syncEvaluationPlanToStaff = evaluationPlanSync.syncEvaluationPlanToStaff

// 채널 업무 글 마감일 → 학사일정 자동 반영(대상자 한정)
const requestCalendarSync = require('./requestCalendarSync')
exports.syncRequestToCalendar = requestCalendarSync.syncRequestToCalendar

// 캔버스 공개 링크(링크가 있는 누구나 보기) — 원본 글의 publicShare에 맞춰 공개용 사본 동기화
const publicCanvasSync = require('./publicCanvasSync')
exports.syncPublicCanvas = publicCanvasSync.syncPublicCanvas

// 검·인정도서 선정 — 위원 제출 현황(점수 제외, 제출자 id만)을 선정 건 문서에 요약
const textbookScoreSync = require('./textbookScoreSync')
exports.syncTextbookSubmitted = textbookScoreSync.syncTextbookSubmitted
exports.syncTextbookSubmittedOnCandidates = textbookScoreSync.syncTextbookSubmittedOnCandidates

// 이메일 발송(교사 → 학생) — emailJobs 문서가 'queued'로 (즉시든 예약 승격이든) 바뀌면
// Gmail API로 실제 발송, 매분 예약 발송 예정 시각 도래 여부 확인
const emailSend = require('./emailSend')
exports.onEmailJobWrite = emailSend.onEmailJobWrite
exports.promoteScheduledEmailJobs = emailSend.promoteScheduledEmailJobs

/**
 * superAdmin Custom Claims 초기 부여 (1회 실행용)
 *
 * 호출 조건: 로그인 상태 + .env에 설정된 SUPER_ADMIN_EMAIL 과 일치
 * 이후 firestore.rules의 isSuperAdmin()은 request.auth.token.superAdmin == true 로 동작
 */
exports.bootstrapSuperAdmin = onCall(
  { region: 'asia-northeast3' },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.')

    const allowedEmail = SUPER_ADMIN_EMAIL.value()
    if (request.auth.token.email !== allowedEmail) {
      throw new HttpsError('permission-denied', '권한이 없습니다.')
    }

    await getAuth().setCustomUserClaims(request.auth.uid, { superAdmin: true })
    return { success: true }
  }
)

// Functions 런타임은 UTC로 동작한다. toISOString()을 그대로 쓰면 KST 00~09시에
// 날짜가 하루 밀리므로(예: KST 8/20 07:00 → UTC 8/19), 항상 이 함수로 KST 날짜를 얻는다.
function kstDateStr(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/**
 * 라이브 세션 자동 관리 — KST 06:00~21:59, 1분 주기
 *
 * liveLateCutoff 도달 시:
 *   - liveToken null (QR 마감)
 *   - lateWindowProcessed: true
 *   - 미출석 학생 → absent 로그 생성 (reason: '1/3 이상 지각 자동처리')
 *
 * liveClosesAt 도달 시:
 *   - 미복귀 외출 자동 마감 (returnAt 기록, 1/3 초과 시 outingOverLimit 기록)
 *   - 세션 필드 전체 초기화 (liveToken, liveOpenedAt, liveLateCutoff, liveClosesAt, lateWindowProcessed)
 *
 * 조회 대상은 collectionGroup + liveOpenedAt 필터로 좁힌다. 예전에는 schools → events
 * 전체를 순회하며 JS에서 걸러냈는데, 진행 중인 세션이 하나도 없는 시간대에도 매분
 * 모든 이벤트를 읽어 Firestore 무료 할당량(읽기 5만/일)을 하루 종일 소모했다.
 * 필터를 쿼리로 내리면 세션이 없는 동안 읽기가 0건이다.
 *
 * 22시 이후 수동으로 연 세션은 교사가 "출석 마감"으로 닫고, 닫지 않은 채 남으면
 * 다음 날 06:00 첫 실행의 "전날 세션 강제 초기화"가 정리한다.
 */
exports.autoManageLiveSessions = onSchedule(
  {
    schedule: '*/1 6-21 * * *',
    timeZone: 'Asia/Seoul',
    region: 'asia-northeast3',
  },
  async () => {
    const db = getFirestore()
    const now = new Date()
    const todayStr = kstDateStr(now)

    // liveOpenedAt이 Timestamp인 문서만 매칭된다.
    // 세션 종료 시 null로 덮어쓰므로(processSessionClose) 닫힌 세션은 자동 제외된다.
    const activeSnap = await db.collectionGroup('events')
      .where('liveOpenedAt', '>', new Date(0))
      .get()

    for (const eventDoc of activeSnap.docs) {
      const ev = eventDoc.data()

      // /schools/{schoolId}/events/{eventId} → 상위 학교 문서 ID
      const schoolId = eventDoc.ref.parent.parent.id

      const liveLateCutoff = ev.liveLateCutoff?.toDate?.()
      const liveClosesAt = ev.liveClosesAt?.toDate?.()

      // 전날(또는 그 이전) 세션이 남아있으면 즉시 강제 초기화
      // (Cloud Function 오류 등으로 processSessionClose가 실행되지 못한 경우)
      //
      // 보관된(archived) 이벤트도 여기서는 거른다. 예전에는 archived를 루프 맨 앞에서
      // 걸러냈는데, 그러면 세션을 연 채로 보관된 이벤트는 liveOpenedAt이 영원히 남아
      // 위 collectionGroup 쿼리에 매분 계속 잡혔다 — 한번 생기면 하루 960건씩 영구히
      // 읽히는 누수였다. 정리를 먼저 하고, 보관 여부는 그 뒤에 본다.
      const openedAt = ev.liveOpenedAt?.toDate?.() ?? new Date(ev.liveOpenedAt)
      const openedDateStr = kstDateStr(openedAt)
      if (openedDateStr < todayStr) {
        console.log(`[${schoolId}] 전날 세션 강제 초기화 — 이벤트: ${eventDoc.id} (세션 날짜: ${openedDateStr})`)
        await processSessionClose(db, schoolId, eventDoc.id, ev)
        continue
      }

      // 오늘 열린 세션이라면 보관된 이벤트는 자동 처리 대상이 아니다.
      if (ev.archived) continue

      // 1/3 지점 자동 처리 (미처리 + 시간 경과)
      if (!ev.lateWindowProcessed && liveLateCutoff && now >= liveLateCutoff) {
        await processLateCutoff(db, schoolId, eventDoc.id, ev)
      }

      // 수업 종료 처리
      if (liveClosesAt && now >= liveClosesAt) {
        await processSessionClose(db, schoolId, eventDoc.id, ev)
      }
    }
  }
)

// ── 1/3 지점 자동 처리 ────────────────────────────────────────────────────────
async function processLateCutoff(db, schoolId, eventId, ev) {
  console.log(`[${schoolId}] 1/3 자동처리 시작 — 이벤트: ${eventId}`)

  // QR 마감 + 1/3 처리 완료 표시
  await db.collection('schools').doc(schoolId)
    .collection('events').doc(eventId)
    .update({ liveToken: null, lateWindowProcessed: true })

  if (!ev.studentGroupId) return

  // 학생 그룹 조회
  const groupDoc = await db.collection('schools').doc(schoolId)
    .collection('studentGroups').doc(ev.studentGroupId).get()
  if (!groupDoc.exists) return

  const groupData = groupDoc.data()
  const workspaceUserIds = groupData.workspaceUserIds || groupData.studentIds || []
  if (!workspaceUserIds.length) return

  // 현재 출결 로그 조회
  const logsSnap = await db.collection('schools').doc(schoolId)
    .collection('events').doc(eventId)
    .collection('attendanceLogs').get()

  const existingIds = new Set(logsSnap.docs.map(d => d.id))
  const checkedStudentIds = new Set(
    logsSnap.docs
      .filter(d => d.data().method === 'QR' || d.data().method === 'manual')
      .map(d => d.data().studentId)
  )

  // 학생 정보 맵 (workspaceUserId → student data)
  const studentsSnap = await db.collection('schools').doc(schoolId)
    .collection('students').get()
  const studentsMap = {}
  studentsSnap.docs.forEach(d => {
    studentsMap[d.id] = d.data()
  })

  // 반복 이벤트는 오늘 날짜 prefix 사용 (클라이언트와 동일하게 KST 기준)
  const todayStr = kstDateStr()
  const isRecurring = ev.isRecurring || false

  const batch = db.batch()
  let count = 0

  for (const wId of workspaceUserIds) {
    const student = studentsMap[wId]
    if (!student) continue

    const studentId = student.studentId
    if (checkedStudentIds.has(studentId)) continue

    const attendLogId = isRecurring ? `${todayStr}-${studentId}` : studentId
    const absentLogId = isRecurring ? `${todayStr}-${studentId}-absent` : `${studentId}-absent`

    if (existingIds.has(attendLogId) || existingIds.has(absentLogId)) continue

    const ref = db.collection('schools').doc(schoolId)
      .collection('events').doc(eventId)
      .collection('attendanceLogs').doc(absentLogId)

    batch.set(ref, {
      studentId,
      studentName: student.name,
      grade: student.grade,
      class: student.class,
      number: student.number,
      method: 'absent',
      reason: '1/3 이상 지각 자동처리',
      recordedAt: Timestamp.now(),
      qrToken: ev.qrToken,
      lateAutoProcessed: true,
    })
    count++
  }

  if (count > 0) {
    await batch.commit()
    console.log(`[${schoolId}] 1/3 지각 자동결석 ${count}명 처리 — 이벤트: ${eventId}`)
  }
}

// ── 수업 종료 처리 ────────────────────────────────────────────────────────────
async function processSessionClose(db, schoolId, eventId, ev) {
  console.log(`[${schoolId}] 세션 종료 처리 시작 — 이벤트: ${eventId}`)

  const closeAt = Timestamp.now()
  const closeDate = closeAt.toDate()
  const classDuration = ev.classDuration || 50

  // 미복귀 외출 자동 마감
  const logsSnap = await db.collection('schools').doc(schoolId)
    .collection('events').doc(eventId)
    .collection('attendanceLogs').get()

  const batch = db.batch()

  for (const logDoc of logsSnap.docs) {
    const logData = logDoc.data()
    if (logData.method !== 'QR' && logData.method !== 'manual') continue
    if (!logData.outings?.length) continue

    const hasOpenOuting = logData.outings.some(o => !o.returnAt)
    if (!hasOpenOuting) continue

    const updatedOutings = logData.outings.map(o => {
      if (o.returnAt) return o
      return { ...o, returnAt: closeAt }
    })

    // 1/3 초과 여부 계산
    const totalMs = updatedOutings.reduce((sum, o) => {
      const exit = o.exitAt?.toDate?.() ?? new Date(o.exitAt)
      const ret = o.returnAt?.toDate?.() ?? closeDate
      return sum + Math.max(0, ret - exit)
    }, 0)
    const isOver = totalMs > classDuration * 60000 / 3

    const updateData = { outings: updatedOutings }
    if (isOver && !logData.outingOverLimit) {
      updateData.outingOverLimit = true
      updateData.outingWarnedAt = closeAt
    }

    batch.update(logDoc.ref, updateData)
  }

  await batch.commit()

  // 세션 필드 전체 초기화
  await db.collection('schools').doc(schoolId)
    .collection('events').doc(eventId)
    .update({
      liveToken: null,
      liveOpenedAt: null,
      liveLateCutoff: null,
      liveClosesAt: null,
      lateWindowProcessed: null,
    })

  console.log(`[${schoolId}] 세션 종료 완료 — 이벤트: ${eventId}`)
}

// ── 성취평가제 체크리스트 PDF 생성 (Puppeteer) ──────────────────────
exports.generateAsaChecklistPdf = onCall(
  { region: 'asia-northeast3', memory: '1GiB', timeoutSeconds: 120 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.')

    const { submissionId, schoolId } = request.data
    if (!submissionId || !schoolId) {
      throw new HttpsError('invalid-argument', 'submissionId와 schoolId가 필요합니다.')
    }

    const db = getFirestore()

    // 권한 확인: 관리자 또는 배정 교사 또는 교감
    const userDoc = await db.collection('users').doc(request.auth.uid).get()
    if (!userDoc.exists) throw new HttpsError('permission-denied', '사용자 정보를 찾을 수 없습니다.')
    const userData = userDoc.data()
    if (userData.schoolId !== schoolId) throw new HttpsError('permission-denied', '해당 학교 접근 권한이 없습니다.')

    const submissionDoc = await db
      .collection('schools').doc(schoolId)
      .collection('asaSubmissions').doc(submissionId).get()
    if (!submissionDoc.exists) throw new HttpsError('not-found', '제출물을 찾을 수 없습니다.')

    const submission = submissionDoc.data()
    const userEmail = request.auth.token.email

    const isAdmin = userData.role === 'admin' || userData.role === 'school_admin'
    const isPrincipal = userData.role === 'principal'
    // 담당 교사 식별은 uid(teacherUids) 우선, 아직 백필 안 된 문서는 이메일(teacherEmails) 폴백
    const isAssigned =
      submission.teacherUids?.includes(request.auth.uid) ||
      submission.teacherEmails?.includes(userEmail)
    if (!isAdmin && !isPrincipal && !isAssigned) {
      throw new HttpsError('permission-denied', '이 체크리스트에 접근 권한이 없습니다.')
    }

    // HTML 생성
    const html = buildChecklistHtml(submission)

    // Puppeteer로 PDF 생성
    let puppeteer
    try {
      puppeteer = require('puppeteer')
    } catch {
      throw new HttpsError('internal', 'PDF 생성 모듈이 설치되지 않았습니다.')
    }

    const browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
    try {
      const page = await browser.newPage()
      await page.setContent(html, { waitUntil: 'networkidle0' })
      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' },
      })
      return { pdfBase64: Buffer.from(pdfBuffer).toString('base64') }
    } finally {
      await browser.close()
    }
  }
)

// ── 교수학습 및 평가 운영 계획 hwpx 파싱 ──────────────────────
//
// storagePath는 프런트에서 uploadAttachment()로 이미 올린 Storage 객체 경로
// (schools/{schoolId}/evaluationPlans/{planId}/{timestamp}_{파일명}) — 이 시점에는
// evaluationPlans Firestore 문서가 아직 없다. 파싱 결과를 폼에 보여주고 교사가
// 확인·수정한 뒤 확정할 때 비로소 문서를 생성한다(클라이언트에서 addDoc).
exports.parseEvaluationPlan = onCall(
  { region: 'asia-northeast3', memory: '512MiB', timeoutSeconds: 60 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.')

    const { schoolId, storagePath, fileName } = request.data
    if (!schoolId || !storagePath) {
      throw new HttpsError('invalid-argument', 'schoolId와 storagePath가 필요합니다.')
    }
    if (!/\.hwpx$/i.test(fileName || storagePath)) {
      throw new HttpsError(
        'invalid-argument',
        'hwpx 파일만 업로드할 수 있습니다. 한글(HWP)에서 "다른 이름으로 저장" → 파일 형식을 ' +
        '"한글 표준 문서(*.hwpx)"로 선택해 다시 저장한 뒤 업로드해주세요.',
      )
    }

    const db = getFirestore()
    const userDoc = await db.collection('users').doc(request.auth.uid).get()
    if (!userDoc.exists || userDoc.data().schoolId !== schoolId) {
      throw new HttpsError('permission-denied', '해당 학교 접근 권한이 없습니다.')
    }

    // 본인이 방금 올린 evaluationPlans 폴더 안의 파일인지만 확인 (다른 학교/다른 폴더 파일을
    // storagePath로 지정해 임의로 읽어가는 것을 막는다 — Storage 규칙과는 별개의 방어)
    const expectedPrefix = `schools/${schoolId}/evaluationPlans/`
    if (!storagePath.startsWith(expectedPrefix)) {
      throw new HttpsError('permission-denied', '잘못된 파일 경로입니다.')
    }

    const bucket = getStorage().bucket()
    let buffer
    try {
      ;[buffer] = await bucket.file(storagePath).download()
    } catch (err) {
      throw new HttpsError('not-found', `파일을 찾을 수 없습니다: ${err.message}`)
    }

    let extracted
    try {
      extracted = evaluationPlanParser.extractFromHwpx(buffer, fileName)
    } catch (err) {
      // adm-zip이 zip이 아닌 파일(구버전 .hwp 바이너리를 확장자만 바꿔치기한 경우 포함)을
      // 열려고 하면 여기서 실패한다. section*.xml이 없는 경우도 동일하게 처리.
      console.error('[parseEvaluationPlan] parse error', err)
      throw new HttpsError(
        'invalid-argument',
        '유효한 hwpx 파일이 아니거나 손상되었습니다. 한글(HWP)에서 "다른 이름으로 저장" → ' +
        '"한글 표준 문서(*.hwpx)"로 선택해 다시 저장한 뒤 업로드해주세요.',
      )
    }

    return { extracted }
  }
)

function buildChecklistHtml(submission) {
  const isProcess = submission.checklistType === 'process'
  const answers = submission.answers || {}
  const signatures = submission.signatures || {}

  // 과정 체크리스트 문항 데이터 (함수 내 인라인 정의 — Functions는 ESM 미사용)
  const PROCESS_GROUPS = [
    { groupName: '평가계획', questions: [
      { id: 'p1', text: '평가계획(지필평가와 수행평가의 비율, 방식 등) 수립 시 시·도교육청의 지침과 학교의 학업성적관리 규정을 준수하였는가?', evidence: ['시·도 학업성적관리 시행 지침', '학업성적관리규정', '과목별 평가계획'] },
      { id: 'p2', text: '평가계획 수립 시 학기단위 성취수준 진술을 고려하였는가?', evidence: ['과목별 평가계획'] },
      { id: 'p3', text: '학교 및 교과 특성에 맞게 수행평가의 기본 점수 부여 기준을 적절하게 설정하였는가?', evidence: ['과목별 평가계획'] },
      { id: 'p4', text: '학교 교육과정 운영 상황과 교과 및 학생 특성을 고려하여 분할점수 설정 방법(성취수준별 고정분할점수/성취수준별 추정분할점수)를 결정하고 평가계획에 포함하였는가?', evidence: ['과목별 평가계획'] },
      { id: 'p5', text: '과목별 평가계획을 학생 및 학부모에게 공지하였는가?', evidence: ['가정통신문 또는 학교 홈페이지 공지 내역'] },
      { id: 'p6', text: '학기 중에 평가계획을 수정할 경우 교과협의회와 학업성적관리위원회의 심의 및 학교장의 결재를 거쳤는가?', evidence: ['과목별 평가계획', '학업성적관리위원회 회의록'] },
    ]},
    { groupName: '평가 문항 출제', questions: [
      { id: 'p7', text: '학교장의 결재를 받은 지필평가 및 수행평가 계획과 실제 평가도구가 일치하는가?(문항 수, 고사 범위 등)', evidence: ['과목별 평가계획', '지필평가 도구', '수행평가 도구'] },
      { id: 'p8', text: '평가도구가 각 성취수준 도달 여부를 판단할 수 있도록 다양한 수준의 문항을 출제하였는가?', evidence: ['문항정보표'] },
    ]},
    { groupName: '분할점수 산출', questions: [
      { id: 'p9', text: '성취수준별 추정분할점수 적용 시, 성취수준별 분할점수 산출을 위한 프로그램을 사용하고, 교사별 분할점수 설정 과정을 2회 이상 반복하였는가?(예. NEIS) ※(9~12번) 고정분할점수 사용 과목은 모두 미체크', evidence: ['성취수준별 분할점수 산출 결과 출력물'] },
      { id: 'p10', text: '성취수준별 최종 분할점수는 평가 시행 전에 내부결재를 거쳤는가?', evidence: ['관련 내부 결재문서'] },
      { id: 'p11', text: '평가 시행 전에 성취수준별 최종 분할점수를 학생과 학부모에게 공지하였는가?', evidence: ['가정통신문 또는 학교 홈페이지 공지 내역'] },
      { id: 'p12', text: '분할점수 산출을 평가 시행 전에 확정하고 시행 후에는 수정하지 않았는가?', evidence: ['성취수준별 분할점수 공지 내역'] },
    ]},
    { groupName: '평가결과 분석 및 피드백', questions: [
      { id: 'p13', text: '채점이 끝난 후 학생들에게 채점 결과를 알려주고 이의신청할 기회를 제공하였는가?', evidence: ['이의신청 절차 공지 내역'] },
      { id: 'p14', text: '평가 시행 후 그 결과에 대한 분석(예. 과목별, 학급별 평균 분석, 평가 문항 정답률 분석 등)을 실시하고 이를 교수·학습 방법의 개선과 이후 평가 문항 출제를 위한 기초 자료로 활용하였는가?', evidence: [] },
      { id: 'p15', text: '평가 시행 후 그 결과에 대한 분석을 활용하여 개별 학생의 학습 수준에 따라 피드백을 제공하였는가?', evidence: [] },
    ]},
    { groupName: '의사소통', questions: [
      { id: 'p16', text: '평가계획은 교과(학년)협의회를 통해 교사 간 충분한 협의를 거쳐 작성하였는가?', evidence: [] },
      { id: 'p17', text: '평가 문항 개발 시 교과 공동 출제 및 공동 검토를 하였는가?', evidence: [] },
      { id: 'p18', text: '교과협의회에서 평가 결과 산출 제반 사항을 협의하고 실행하였는가?', evidence: [] },
      { id: 'p19', text: '성취수준별 비율이 특정 수준에 편중된 경우 교과협의회 등을 통해 원인을 분석하였는가?', evidence: [] },
    ]},
  ]

  let qNum = 1
  let rows = ''
  for (const group of PROCESS_GROUPS) {
    const groupRowCount = group.questions.length
    let firstInGroup = true
    for (const q of group.questions) {
      const ans = answers[q.id] || {}
      const val = ans.value || ''
      const checkedEvidence = ans.evidenceChecks || []

      const evidenceHtml = q.evidence.length > 0
        ? q.evidence.map(e => `<span class="ev-item">${checkedEvidence.includes(e) ? '☑' : '☐'} ${e}</span>`).join(' ')
        : ''

      rows += `<tr>
        ${firstInGroup ? `<td class="group-cell" rowspan="${groupRowCount}">${group.groupName}</td>` : ''}
        <td class="num-cell">${qNum++}</td>
        <td class="q-cell">
          <div class="q-text">${q.text}</div>
          ${evidenceHtml ? `<div class="evidence">${evidenceHtml}</div>` : ''}
        </td>
        <td class="ans-cell">${val === '예' ? '● 예<br>○ 아니오' : val === '아니오' ? '○ 예<br>● 아니오' : '○ 예<br>○ 아니오'}</td>
      </tr>`
      firstInGroup = false
    }
  }

  // 서명 HTML
  const teacherSigs = (submission.teacherEmails || []).map((email, i) => {
    const sig = signatures[email]
    return `<div class="sig-box">
      <div class="sig-label">공동출제교사 ${i + 1}<br><span class="sig-email">${email}</span></div>
      ${sig?.dataUrl ? `<img class="sig-img" src="${sig.dataUrl}" />` : '<div class="sig-empty"></div>'}
    </div>`
  }).join('')

  const principalSig = submission.principalSignature
  const principalHtml = `<div class="sig-box">
    <div class="sig-label">확인자(교감)</div>
    ${principalSig?.dataUrl ? `<img class="sig-img" src="${principalSig.dataUrl}" />` : '<div class="sig-empty"></div>'}
  </div>`

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; font-size: 10px; color: #000; }
  h1 { text-align: center; font-size: 14px; margin-bottom: 8px; }
  .meta { display: flex; gap: 24px; margin-bottom: 8px; font-size: 10px; }
  .meta span { border-bottom: 1px solid #000; min-width: 120px; padding-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #666; padding: 4px 6px; vertical-align: top; }
  th { background: #f0f0f0; text-align: center; font-size: 10px; }
  .group-cell { text-align: center; font-weight: bold; font-size: 9px; vertical-align: middle; white-space: nowrap; }
  .num-cell { text-align: center; vertical-align: middle; width: 24px; }
  .q-cell { width: auto; }
  .q-text { margin-bottom: 3px; line-height: 1.4; }
  .evidence { font-size: 9px; color: #333; }
  .ev-item { margin-right: 6px; }
  .ans-cell { text-align: center; vertical-align: middle; white-space: nowrap; width: 60px; line-height: 1.8; }
  .sig-section { display: flex; gap: 8px; margin-top: 8px; }
  .sig-box { border: 1px solid #666; padding: 4px; width: 120px; text-align: center; }
  .sig-label { font-size: 9px; margin-bottom: 4px; line-height: 1.4; }
  .sig-email { font-size: 8px; color: #555; }
  .sig-img { width: 100px; height: 50px; object-fit: contain; }
  .sig-empty { width: 100px; height: 50px; border: 1px dashed #ccc; margin: 0 auto; }
</style>
</head>
<body>
  <h1>단위학교(과목별) 성취평가 운영 과정 점검 체크리스트</h1>
  <div class="meta">
    <span>학교명: ${submission.schoolName || ''}</span>
    <span>점검 과목: ${submission.subjectName || ''} (${submission.grade || ''}학년 ${submission.semester || ''}학기)</span>
    <span>점검일자: ${submission.checkDate || ''}</span>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:70px">단계</th>
        <th style="width:24px">번호</th>
        <th>점검 내용</th>
        <th style="width:60px">예/아니오</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="sig-section">
    ${teacherSigs}
    ${principalHtml}
  </div>
</body>
</html>`
}

// 학교 규정집(Codex-Edu) 도우미 AI 답변 — 근거는 DB 색인의 조문만(functions/regulationAi.js)
exports.askRegulation = require('./regulationAi').askRegulation
