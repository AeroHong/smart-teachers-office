/**
 * 시험 안내·Q&A 공개 페이지 — /exam-guide/:schoolId/:guideId
 * 가정통신문 QR로 학생·학부모가 로그인 없이 읽는다. 고사 담당(StudentHub 담당자 'exam')·관리자·교감은
 * 로그인하면 같은 화면에서 안내와 Q&A를 고친다. 개인정보는 넣지 않는다(누구나 읽는 문서).
 */
import { Fragment, useMemo, useState } from 'react'
import { Link as RouterLink, useLocation, useParams } from 'react-router-dom'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'
import Chip from '@mui/material/Chip'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import FormControlLabel from '@mui/material/FormControlLabel'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Autocomplete from '@mui/material/Autocomplete'
import CircularProgress from '@mui/material/CircularProgress'
import IconButton from '@mui/material/IconButton'
import Alert from '@mui/material/Alert'
import InputAdornment from '@mui/material/InputAdornment'
import SearchIcon from '@mui/icons-material/Search'
import EditIcon from '@mui/icons-material/Edit'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import { useAuth } from '@shared/contexts/AuthContext'
import { filterQna, groupQna, orderForNew, parseGuideText, parseInline } from '@shared/lib/examGuideText'
import { addQna, createGuideFromSeed, removeQna, saveGuide, updateQna, useCanEditExamGuide, useExamGuide } from './examGuideData'
import { SEED_GUIDE_ID, seedGuide, seedQna } from './examGuideSeed'

const BRAND = '#1e3a8a'

function Inline({ text }) {
  return parseInline(text).map((p, i) => (p.bold ? <strong key={i} style={{ color: '#b91c1c' }}>{p.text}</strong> : <Fragment key={i}>{p.text}</Fragment>))
}

/** 가벼운 글 형식(## 소제목 · - 목록 · | 표 | · **굵게**)을 그린다 */
function GuideText({ text }) {
  const blocks = useMemo(() => parseGuideText(text), [text])
  return blocks.map((b, i) => {
    if (b.type === 'h') return <Typography key={i} sx={{ fontWeight: 700, mt: 1.5, mb: 0.5 }}>{b.text}</Typography>
    if (b.type === 'ul') return (
      <Box key={i} component="ul" sx={{ pl: 2.5, my: 1, '& li': { mb: 0.5 } }}>
        {b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}
      </Box>
    )
    if (b.type === 'table') return (
      <Box key={i} sx={{ overflowX: 'auto', my: 1 }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', fontSize: 14, '& th, & td': { border: '1px solid #cbd5e1', px: 1, py: 0.75, textAlign: 'left', verticalAlign: 'top' }, '& th': { bgcolor: '#f1f5f9', whiteSpace: 'nowrap' } }}>
          <thead><tr>{b.head.map((c, j) => <th key={j}><Inline text={c} /></th>)}</tr></thead>
          <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}><Inline text={c} /></td>)}</tr>)}</tbody>
        </Box>
      </Box>
    )
    return <Typography key={i} sx={{ my: 1 }}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}</Typography>
  })
}

const FORMAT_HELP = '## 소제목 · - 목록 · | 칸 | 칸 | 표(첫 줄은 머리) · **굵게(빨간 글씨)**'

/** 안내 본문 편집기 — 제목·소개·섹션 목록 */
function GuideEditor({ guide, onSave, onCancel }) {
  const [title, setTitle] = useState(guide.title || '')
  const [intro, setIntro] = useState(guide.intro || '')
  const [sections, setSections] = useState(guide.sections || [])
  const [saving, setSaving] = useState(false)
  const set = (i, patch) => setSections((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const move = (i, d) => setSections((s) => {
    const n = [...s]; const j = i + d
    if (j < 0 || j >= n.length) return s
    ;[n[i], n[j]] = [n[j], n[i]]
    return n
  })
  const save = async () => {
    setSaving(true)
    try { await onSave({ title, intro, sections }) } finally { setSaving(false) }
  }
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2, borderColor: BRAND }}>
      <Typography sx={{ fontWeight: 700, mb: 1.5 }}>✏️ 안내 고치기</Typography>
      <TextField label="페이지 제목" fullWidth value={title} onChange={(e) => setTitle(e.target.value)} sx={{ mb: 1.5 }} />
      <TextField label="소개 글" fullWidth multiline minRows={2} value={intro} onChange={(e) => setIntro(e.target.value)} sx={{ mb: 2 }} />
      <Typography variant="caption" color="text.secondary">글 형식: {FORMAT_HELP}</Typography>
      {sections.map((s, i) => (
        <Paper key={s.id} variant="outlined" sx={{ p: 1.5, my: 1.5, bgcolor: '#f8fafc' }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <TextField label="섹션 제목" size="small" fullWidth value={s.title} onChange={(e) => set(i, { title: e.target.value })} />
            <IconButton aria-label="위로" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUpwardIcon /></IconButton>
            <IconButton aria-label="아래로" onClick={() => move(i, 1)} disabled={i === sections.length - 1}><ArrowDownwardIcon /></IconButton>
            <IconButton aria-label="섹션 삭제" color="error" onClick={() => window.confirm(`「${s.title || '제목 없음'}」 섹션을 지울까요?`) && setSections((x) => x.filter((_, j) => j !== i))}><DeleteIcon /></IconButton>
          </Stack>
          <TextField fullWidth multiline minRows={4} value={s.body} onChange={(e) => set(i, { body: e.target.value })} inputProps={{ style: { fontFamily: 'monospace', fontSize: 13 } }} />
        </Paper>
      ))}
      <Button onClick={() => setSections((s) => [...s, { id: `s-${Date.now().toString(36)}`, title: '새 안내', body: '' }])}>＋ 섹션 추가</Button>
      <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
        <Button onClick={onCancel} disabled={saving}>취소</Button>
        <Button variant="contained" onClick={save} disabled={saving}>{saving ? '저장 중…' : '저장'}</Button>
      </Stack>
    </Paper>
  )
}

/** Q&A 한 개 추가·수정 창 */
function QnaDialog({ open, initial, categories, onClose, onSave }) {
  const [category, setCategory] = useState(initial?.category || '')
  const [q, setQ] = useState(initial?.q || '')
  const [a, setA] = useState(initial?.a || '')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try { await onSave({ category: category.trim(), q: q.trim(), a: a.trim() }) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial?.id ? 'Q&A 고치기' : 'Q&A 추가'}</DialogTitle>
      <DialogContent>
        <Autocomplete freeSolo options={categories} value={category} onInputChange={(_, v) => setCategory(v)}
          renderInput={(p) => <TextField {...p} label="주제 (고르거나 새로 쓰기)" margin="dense" />} />
        <TextField label="질문" fullWidth multiline minRows={2} margin="dense" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ maxLength: 1000 }} />
        <TextField label="답변" fullWidth multiline minRows={3} margin="dense" value={a} onChange={(e) => setA(e.target.value)} inputProps={{ maxLength: 4000 }} helperText="**굵게** 쓰면 빨간 굵은 글씨로 보여요" />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>취소</Button>
        <Button variant="contained" onClick={save} disabled={saving || !q.trim() || !a.trim()}>{saving ? '저장 중…' : '저장'}</Button>
      </DialogActions>
    </Dialog>
  )
}

export default function ExamGuidePage() {
  const { schoolId, guideId } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const live = useExamGuide(schoolId, guideId)
  // ?preview=1 — 아직 없는 페이지를 초안으로 미리 보기(저장 안 함, 편집 불가)
  const preview = new URLSearchParams(location.search).has('preview') && live.guide === null && guideId === SEED_GUIDE_ID
  const { guide, qna, error } = preview
    ? { guide: { ...seedGuide, id: guideId }, qna: seedQna.map((x, i) => ({ ...x, id: `p${i}` })), error: null }
    : live
  const canEdit = useCanEditExamGuide(schoolId) && !preview
  const [editMode, setEditMode] = useState(false)
  const [editingGuide, setEditingGuide] = useState(false)
  const [dialog, setDialog] = useState(null) // null | {} (새로) | qna 문서
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('')
  const [msg, setMsg] = useState(null)

  const categories = useMemo(() => groupQna(qna).map((g) => g.category), [qna])
  const groups = useMemo(() => groupQna(filterQna(qna, search)).filter((g) => !cat || g.category === cat), [qna, search, cat])
  const editing = canEdit && editMode
  const fail = (e) => { console.error(e); setMsg({ type: 'error', text: `저장하지 못했어요: ${e.message || e}` }) }

  const loginLink = (
    <Button component={RouterLink} to="/login" state={{ from: location.pathname }} size="small" sx={{ color: 'text.secondary' }}>
      고사 담당 선생님 로그인
    </Button>
  )

  if (guide === undefined) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>

  if (guide === null) {
    return (
      <Box sx={{ maxWidth: 720, mx: 'auto', p: 3, textAlign: 'center' }}>
        <Typography variant="h6" sx={{ mt: 6, mb: 1 }}>안내 페이지를 찾을 수 없어요.</Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>주소를 다시 확인해 주세요.</Typography>
        {error && <Alert severity="error" sx={{ mb: 2, textAlign: 'left' }}>읽기 오류: {error.message}</Alert>}
        {canEdit ? (
          <Stack spacing={1} alignItems="center">
            {guideId === SEED_GUIDE_ID && (
              <Button variant="contained" onClick={() => createGuideFromSeed(schoolId, guideId, user, seedGuide, seedQna).catch(fail)}>
                가정통신문 초안으로 만들기 (안내 {seedGuide.sections.length}개 · Q&A {seedQna.length}개)
              </Button>
            )}
            <Button variant="outlined" onClick={() => saveGuide(schoolId, guideId, user, { title: '시험 안내 · Q&A', intro: '', sections: [] }).catch(fail)}>빈 안내 페이지 만들기</Button>
          </Stack>
        ) : !user && loginLink}
        {msg && <Alert severity={msg.type} sx={{ mt: 2 }}>{msg.text}</Alert>}
      </Box>
    )
  }

  const updated = guide.updatedAt?.toDate?.()

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <Box sx={{ bgcolor: BRAND, color: '#fff', px: 2, py: 3 }}>
        <Box sx={{ maxWidth: 820, mx: 'auto' }}>
          <Typography variant="h5" sx={{ fontWeight: 800, lineHeight: 1.3 }}>{guide.title}</Typography>
          {guide.intro && <Typography sx={{ mt: 1, opacity: 0.9 }}>{guide.intro}</Typography>}
          {updated && <Typography variant="caption" sx={{ display: 'block', mt: 1, opacity: 0.75 }}>마지막 수정 {updated.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}</Typography>}
        </Box>
      </Box>

      <Box sx={{ maxWidth: 820, mx: 'auto', px: 2, py: 2 }}>
        {canEdit && (
          <Paper variant="outlined" sx={{ px: 2, py: 1, mb: 2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <FormControlLabel control={<Switch checked={editMode} onChange={(e) => { setEditMode(e.target.checked); setEditingGuide(false) }} />} label="✏️ 편집 모드" />
            <Typography variant="caption" color="text.secondary">고사 담당 선생님에게만 보여요. 저장하면 학생·학부모 화면에 바로 반영돼요.</Typography>
          </Paper>
        )}
        {preview && <Alert severity="warning" sx={{ mb: 2 }}>미리보기예요. 아직 저장되지 않은 초안입니다.</Alert>}
        {msg && <Alert severity={msg.type} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}

        {/* 바로가기 */}
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 2 }}>
          <Chip label="❓ Q&A" component="a" href="#qna" clickable color="primary" />
          {(guide.sections || []).map((s) => <Chip key={s.id} label={s.title} component="a" href={`#${s.id}`} clickable variant="outlined" sx={{ bgcolor: '#fff' }} />)}
        </Stack>

        {editing && editingGuide ? (
          <GuideEditor guide={guide} onCancel={() => setEditingGuide(false)}
            onSave={(v) => saveGuide(schoolId, guideId, user, v).then(() => { setEditingGuide(false); setMsg({ type: 'success', text: '안내를 저장했어요.' }) }).catch(fail)} />
        ) : (
          <>
            {editing && <Button startIcon={<EditIcon />} variant="outlined" onClick={() => setEditingGuide(true)} sx={{ mb: 2 }}>안내 고치기 (제목·소개·섹션)</Button>}
          </>
        )}

        {/* Q&A */}
        <Paper id="qna" variant="outlined" sx={{ p: 2, mb: 2, scrollMarginTop: 16 }}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
            <Typography variant="h6" sx={{ fontWeight: 800, color: BRAND, flex: 1 }}>❓ 자주 묻는 질문 ({qna.length})</Typography>
            {editing && <Button variant="contained" size="small" onClick={() => setDialog({})}>＋ Q&A 추가</Button>}
          </Stack>
          <TextField fullWidth size="small" placeholder="궁금한 것을 검색해 보세요 (예: 샤프, 가방, 안경)" value={search} onChange={(e) => setSearch(e.target.value)}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> }} sx={{ mb: 1.5 }} />
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1 }}>
            <Chip label="전체" onClick={() => setCat('')} color={cat ? 'default' : 'primary'} />
            {categories.map((c) => <Chip key={c} label={c} onClick={() => setCat(c === cat ? '' : c)} color={c === cat ? 'primary' : 'default'} />)}
          </Stack>
          {groups.length === 0 && <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>찾는 질문이 없어요. 담임 선생님께 물어봐 주세요.</Typography>}
          {groups.map((g) => (
            <Box key={g.category} sx={{ mt: 2 }}>
              <Typography sx={{ fontWeight: 700, color: '#fff', bgcolor: BRAND, px: 1.5, py: 0.5, borderRadius: 1, mb: 1 }}>{g.category}</Typography>
              {g.items.map((it) => (
                <Box key={it.id} sx={{ border: '1px solid #cbd5e1', borderRadius: 1.5, mb: 1, overflow: 'hidden', bgcolor: '#fff' }}>
                  <Stack direction="row" alignItems="flex-start" sx={{ bgcolor: '#f1f5f9', px: 1.5, py: 1 }}>
                    <Typography sx={{ fontWeight: 700, flex: 1 }}><span style={{ color: BRAND }}>Q. </span>{it.q}</Typography>
                    {editing && (
                      <>
                        <IconButton size="small" aria-label="고치기" onClick={() => setDialog(it)}><EditIcon fontSize="small" /></IconButton>
                        <IconButton size="small" aria-label="지우기" color="error" onClick={() => window.confirm('이 Q&A를 지울까요?') && removeQna(schoolId, guideId, it.id).catch(fail)}><DeleteIcon fontSize="small" /></IconButton>
                      </>
                    )}
                  </Stack>
                  <Typography sx={{ px: 1.5, py: 1, whiteSpace: 'pre-wrap' }}><strong style={{ color: '#b91c1c' }}>A. </strong><Inline text={it.a} /></Typography>
                </Box>
              ))}
            </Box>
          ))}
        </Paper>

        {/* 안내 섹션 */}
        {(guide.sections || []).map((s) => (
          <Paper key={s.id} id={s.id} variant="outlined" sx={{ p: 2, mb: 2, scrollMarginTop: 16 }}>
            <Typography variant="h6" sx={{ fontWeight: 800, color: BRAND, mb: 0.5 }}>{s.title}</Typography>
            <GuideText text={s.body} />
          </Paper>
        ))}

        <Box sx={{ textAlign: 'center', py: 3 }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>궁금한 점은 담임 선생님이나 교무기획부로 문의해 주세요.</Typography>
          {!user && loginLink}
        </Box>
      </Box>

      {dialog && (
        <QnaDialog open initial={dialog} categories={categories} onClose={() => setDialog(null)}
          onSave={(v) => {
            const sameCat = dialog.id && (dialog.category || '') === v.category
            const order = sameCat ? dialog.order : orderForNew(qna.filter((x) => x.id !== dialog.id), v.category)
            const p = dialog.id ? updateQna(schoolId, guideId, user, dialog.id, { ...v, order }) : addQna(schoolId, guideId, user, { ...v, order })
            return p.then(() => setDialog(null)).catch(fail)
          }} />
      )}
    </Box>
  )
}
