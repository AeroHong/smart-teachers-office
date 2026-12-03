import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { collection, doc, onSnapshot } from 'firebase/firestore'
import { db } from '@shared/lib/firebase'
import { useAuth } from '@shared/contexts/AuthContext'
import { STAFF_TYPE_STYLE } from '@shared/lib/staffType'
import { newGuestToken } from '@shared/lib/trainingSign'
import SignaturePadBox from './SignaturePadBox'
import { callGuestSign, saveLoginSignature } from './trainingActions'

/**
 * QR 서명 화면(모바일, 사이드바 없음). 로그인 없이도 열린다(라우트에 ProtectedRoute 없음).
 *  · 로그인돼 있고 명단에 있으면 → 본인 이름으로 바로 서명(지금까지와 같음)
 *  · 로그인 안 했으면(또는 명단 밖·승인 대기) → QR 주소의 학교(s)·열쇠(k)로 「로그인 없이 서명」:
 *    명단에서 내 이름을 골라 서명. Cloud Function trainingGuestSign이 확인하고 쓴다.
 *    기기 번호(이 브라우저에 저장한 무작위 값)를 같이 보내 같은 기기에서 여러 사람이 서명하면 주관자 화면에 묶여 보인다.
 */
export default function TrainingSign() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { user, role, schoolId, schoolName, loading: authLoading } = useAuth()
  const guestSchool = params.get('s') || ''
  const guestToken = params.get('k') || ''

  const loggedIn = !!user && !!schoolId && role && !['pending', 'rejected'].includes(role) && (!guestSchool || guestSchool === schoolId)
  const [training, setTraining] = useState(undefined)   // undefined = 읽는 중, null = 없음
  const [signatures, setSignatures] = useState({})

  useEffect(() => {
    if (!loggedIn) return
    const unsub = onSnapshot(doc(db, 'schools', schoolId, 'trainings', id),
      (d) => setTraining(d.exists() ? { id: d.id, ...d.data() } : null), () => setTraining(null))
    return unsub
  }, [loggedIn, schoolId, id])

  useEffect(() => {
    if (!loggedIn) return
    const unsub = onSnapshot(collection(db, 'schools', schoolId, 'trainings', id, 'signatures'), (snap) => {
      const map = {}
      snap.forEach((d) => { map[d.id] = d.data() })
      setSignatures(map)
    }, () => {})
    return unsub
  }, [loggedIn, schoolId, id])

  if (authLoading || (loggedIn && training === undefined)) {
    return <SignLayout><Box display="flex" justifyContent="center" py={12}><CircularProgress /></Box></SignLayout>
  }

  const isMember = loggedIn && training?.members?.some((m) => m.uid === user.uid)

  // 로그인 + 명단에 있음 → 본인 이름으로
  if (isMember) {
    return (
      <SignLayout schoolName={schoolName}>
        <TrainingHeader training={training} />
        {training.status === 'closed'
          ? <Closed />
          : <LoginSign id={id} user={user} training={training} existing={signatures[user.uid]} schoolId={schoolId} />}
      </SignLayout>
    )
  }

  // QR에 로그인 없이 서명 열쇠가 있으면 → 이름 골라 서명
  if (guestSchool && guestToken) {
    return (
      <SignLayout schoolName={loggedIn ? schoolName : ''}>
        <GuestSign schoolId={guestSchool} trainingId={id} token={guestToken} />
      </SignLayout>
    )
  }

  if (loggedIn && training === null) {
    return <SignLayout><Box textAlign="center" py={8} color="text.secondary"><Typography fontSize="1.5rem" mb={1}>😕</Typography><Typography>연수를 찾을 수 없습니다.</Typography></Box></SignLayout>
  }
  if (loggedIn) {
    return (
      <SignLayout schoolName={schoolName}>
        <TrainingHeader training={training} />
        <NotMember training={training} />
      </SignLayout>
    )
  }
  return <SignLayout><NeedLogin pending={role === 'pending'} /></SignLayout>
}

// ── 로그인 서명(본인) ────────────────────────────────────────────────────────

function LoginSign({ id, user, training, existing, schoolId }) {
  const [showPad, setShowPad] = useState(false)
  const name = training.members?.find((m) => m.uid === user.uid)?.name || user.displayName || ''

  const save = async (dataUrl) => {
    try {
      await saveLoginSignature({ schoolId, id, user, name, dataUrl })
      setShowPad(false)
    } catch (e) {
      console.error(e)
      alert('서명 저장 중 오류가 발생했습니다.')
    }
  }

  if (existing && !showPad) {
    return (
      <Box>
        <Done name={name} at={existing.signedAt?.toDate?.()} />
        <Box sx={{ border: '1px solid #e2e8f0', borderRadius: 2, p: 1.5, bgcolor: '#fafafa', mb: 2.5, display: 'inline-block', maxWidth: '100%' }}>
          <img src={existing.signatureData} alt="내 서명" style={{ display: 'block', maxWidth: '100%', maxHeight: 130 }} />
        </Box>
        <Box><Button variant="outlined" color="warning" size="small" onClick={() => setShowPad(true)}>재서명</Button></Box>
      </Box>
    )
  }
  return (
    <Box>
      <Typography fontSize="0.9rem" mb={1.5}><b>{name}</b> 선생님으로 서명합니다.</Typography>
      <SignaturePadBox title={existing ? '재서명' : '서명 입력'} onSave={save} onCancel={existing ? () => setShowPad(false) : null} />
    </Box>
  )
}

// ── 로그인 없이 서명 ─────────────────────────────────────────────────────────

const DEVICE_KEY = 'trainingSignDevice'
function deviceIdOf() {
  try {
    let v = localStorage.getItem(DEVICE_KEY)
    if (!v) { v = newGuestToken(); localStorage.setItem(DEVICE_KEY, v) }
    return v
  } catch {
    return ''   // 저장소를 못 쓰는 브라우저(일부 시크릿 창)는 기기 번호 없이
  }
}

const errText = (e) => (e?.code === 'functions/internal' || !e?.message ? '오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.' : e.message)

function GuestSign({ schoolId, trainingId, token }) {
  const deviceId = useMemo(deviceIdOf, [])
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)       // { key, name, staffType }
  const [confirmed, setConfirmed] = useState(false) // 같은 기기 경고를 확인함
  const [done, setDone] = useState(null)            // 서명한 이름

  const load = () => {
    setError('')
    callGuestSign({ action: 'info', schoolId, trainingId, token, deviceId })
      .then(setInfo)
      .catch((e) => setError(errText(e)))
  }
  useEffect(load, [schoolId, trainingId, token, deviceId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !info) return <Box py={6}><Alert severity="warning">{error}</Alert></Box>
  if (!info) return <Box display="flex" justifyContent="center" py={12}><CircularProgress /></Box>

  const header = <TrainingHeader training={info} />

  if (done) {
    return (
      <Box>
        {header}
        <Done name={done} />
        <Typography fontSize="0.84rem" color="text.secondary" mb={2}>서명이 저장되었습니다. 창을 닫으셔도 됩니다.</Typography>
        <Button size="small" onClick={() => { setDone(null); setPicked(null); setConfirmed(false); setQ(''); load() }}>처음 화면으로</Button>
      </Box>
    )
  }

  if (picked) {
    const warnDevice = info.deviceSigned?.length > 0 && !confirmed
    const save = async (dataUrl) => {
      try {
        const r = await callGuestSign({
          action: 'sign', schoolId, trainingId, token, deviceId, memberKey: picked.key, signatureData: dataUrl,
          userAgent: navigator.userAgent,
        })
        setDone(r.name || picked.name)
      } catch (e) {
        alert(errText(e))
        throw e
      }
    }
    return (
      <Box>
        {header}
        <Typography fontSize="1rem" mb={1.5}><b>{picked.name}</b> 선생님으로 서명합니다.</Typography>
        {warnDevice ? (
          <Alert severity="warning" sx={{ mb: 2 }}
            action={<Button color="inherit" size="small" onClick={() => setConfirmed(true)}>계속</Button>}>
            이 기기에서 이미 <b>{info.deviceSigned.join(', ')}</b> 선생님이 서명했습니다. 다른 분이 맞으면 「계속」을 눌러 주세요.
            <Box component="span" sx={{ display: 'block', fontSize: '0.8rem', mt: 0.5 }}>같은 기기에서 서명한 기록은 주관자에게 함께 표시됩니다.</Box>
          </Alert>
        ) : (
          <SignaturePadBox onSave={save} onCancel={() => { setPicked(null); setConfirmed(false) }} />
        )}
        {warnDevice && <Button size="small" onClick={() => setPicked(null)}>이름 다시 고르기</Button>}
      </Box>
    )
  }

  const list = info.members.filter((m) => !q.trim() || m.name.includes(q.trim()))
  const signedN = info.members.filter((m) => m.signed).length
  return (
    <Box>
      {header}
      <Typography fontWeight={700} mb={0.5}>내 이름을 눌러 주세요</Typography>
      <Typography fontSize="0.82rem" color="text.secondary" mb={1.5}>로그인 없이 서명합니다 · 서명 {signedN}/{info.members.length}명</Typography>
      {info.members.length > 12 && (
        <TextField size="small" fullWidth placeholder="이름 검색" value={q} onChange={(e) => setQ(e.target.value)} sx={{ mb: 1.5 }} autoComplete="off" />
      )}
      {error && <Alert severity="warning" sx={{ mb: 1.5 }}>{error}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(7.5rem, 1fr))', gap: 1 }}>
        {list.map((m) => (
          <Button key={m.key} variant="outlined" disabled={m.signed} onClick={() => setPicked(m)}
            sx={{
              justifyContent: 'flex-start', py: 1.1, px: 1.25, textTransform: 'none', borderColor: '#cbd5e1', color: '#1e293b',
              bgcolor: m.signed ? '#f1f5f9' : '#fff', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.25,
            }}>
            <Box component="span" sx={{ fontWeight: 700, fontSize: '0.95rem' }}>{m.signed ? '✓ ' : ''}{m.name}</Box>
            {m.staffType && <Box component="span" sx={{ fontSize: '0.72rem', color: STAFF_TYPE_STYLE[m.staffType]?.color || '#64748b' }}>{m.staffType}</Box>}
          </Button>
        ))}
      </Box>
      {!list.length && <Typography color="text.secondary" fontSize="0.88rem" py={3} textAlign="center">해당하는 이름이 없습니다. 명단에 없으면 주관자{info.createdByName ? `(${info.createdByName})` : ''}에게 문의해 주세요.</Typography>}
      <Typography fontSize="0.78rem" color="text.secondary" mt={2}>✓ 표시는 이미 서명한 분입니다. 잘못 서명했으면 주관자에게 서명 지우기를 요청해 주세요.</Typography>
    </Box>
  )
}

// ── 공용 조각 ────────────────────────────────────────────────────────────────

function Done({ name, at }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, bgcolor: '#f0fdf4', color: '#15803d', px: 1.5, py: 0.5, borderRadius: 2, fontSize: '0.9rem', fontWeight: 700 }}>
        ✓ {name ? `${name} 선생님 ` : ''}서명 완료
      </Box>
      {at && <Typography fontSize="0.82rem" color="text.secondary">{at.toLocaleString('ko-KR')}</Typography>}
    </Box>
  )
}

function Closed() {
  return (
    <Box textAlign="center" py={6} color="text.secondary">
      <Typography fontSize="1.5rem" mb={1}>🔒</Typography>
      <Typography fontWeight={600}>서명이 마감되었습니다</Typography>
    </Box>
  )
}

function NotMember({ training }) {
  return (
    <Box textAlign="center" py={6} color="text.secondary">
      <Typography fontSize="2rem" mb={1}>🔒</Typography>
      <Typography fontWeight={600} mb={0.5} color="text.primary">서명 대상자가 아닙니다</Typography>
      <Typography fontSize="0.84rem">명단에 포함되어 있지 않습니다. 주관자에게 문의하세요.</Typography>
      {training?.createdByName && <Typography fontSize="0.84rem" mt={1.5}>주관자: <strong style={{ color: '#1e293b' }}>{training.createdByName}</strong></Typography>}
    </Box>
  )
}

function NeedLogin({ pending }) {
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <Box textAlign="center" py={8}>
      <Typography fontSize="2.2rem" mb={1.5}>{pending ? '⏳' : '✍️'}</Typography>
      <Typography fontWeight={700} fontSize="1.05rem" mb={1}>{pending ? '승인 대기 중입니다' : '로그인이 필요한 QR입니다'}</Typography>
      <Typography fontSize="0.88rem" color="text.secondary" mb={2.5}>
        {pending ? '관리자 승인 뒤 서명할 수 있습니다.' : '학교 계정으로 로그인하거나, 주관자에게 「로그인 없이 서명받기」 QR을 요청해 주세요.'}
      </Typography>
      {!pending && <Button variant="contained" onClick={() => navigate('/login', { state: { from: `${location.pathname}${location.search}` } })}>로그인</Button>}
    </Box>
  )
}

function SignLayout({ children, schoolName }) {
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f8fafc', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ bgcolor: '#3d5872', color: '#fff', px: 2.5, py: 1.5, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <Typography fontWeight={700} fontSize="0.9rem" letterSpacing="-0.01em">🏫 {schoolName || '스마트교무실'} · 연수 서명</Typography>
      </Box>
      <Box sx={{ flex: 1, maxWidth: 600, width: '100%', mx: 'auto', px: 2.5, py: 3 }}>{children}</Box>
    </Box>
  )
}

function TrainingHeader({ training }) {
  if (!training) return null
  const timeStr = training.startTime && training.endTime ? `${training.startTime}–${training.endTime}` : training.startTime || ''
  const metaStr = [training.date, timeStr, training.location].filter(Boolean).join(' · ')
  return (
    <Box sx={{ mb: 3, pb: 2.5, borderBottom: '1px solid #e2e8f0' }}>
      <Typography variant="h5" fontWeight={700} mb={0.5}>{training.title}</Typography>
      {metaStr && <Typography fontSize="0.88rem" color="text.secondary">{metaStr}</Typography>}
      {training.description && <Typography fontSize="0.84rem" color="text.secondary" mt={0.25}>{training.description}</Typography>}
    </Box>
  )
}
