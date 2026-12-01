/**
 * 시험 안내·Q&A 화면 — 스마트교무실 공개 페이지(/exam-guide, 로그인 없이 읽기)와 ExamCore 「안내·Q&A」 메뉴가 함께 쓴다.
 * 색은 테마(primary·divider·background)를 따른다. 공개 페이지는 examGuideTheme(ExamCore와 같은 초록·Pretendard)로 감싸고,
 * ExamCore 안에서는 ExamCore 테마(다크 포함)를 그대로 쓴다.
 * 고사 담당(StudentHub 담당자 'exam')·관리자·교감은 같은 화면에서 편집 모드를 켜고 고친다. 개인정보는 넣지 않는다(누구나 읽는 문서).
 */
import { Fragment, useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'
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
import EditIcon from '@mui/icons-material/EditOutlined'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import AddIcon from '@mui/icons-material/Add'
import { useAuth } from '@shared/contexts/AuthContext'
import { filterQna, groupQna, orderForNew, parseGuideText, parseInline, plainLabel } from '@shared/lib/examGuideText'
import { addQna, createGuideFromSeed, removeQna, saveGuide, updateQna, useCanEditExamGuide, useExamGuide } from './examGuideData'
import { SEED_GUIDE_ID, seedGuide, seedQna } from './examGuideSeed'

const FONT = "'Pretendard Variable', Pretendard, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif"
const QNA_ANCHOR = 'qna'

function Inline({ text }) {
  return parseInline(text).map((p, i) => (p.bold
    ? <Box key={i} component="strong" sx={{ color: 'secondary.main', fontWeight: 700 }}>{p.text}</Box>
    : <Fragment key={i}>{p.text}</Fragment>))
}

/** 가벼운 글 형식(## 소제목 · - 목록 · | 표 | · **굵게**)을 그린다 */
function GuideText({ text, assetBase = '' }) {
  const blocks = useMemo(() => parseGuideText(text), [text])
  return blocks.map((b, i) => {
    if (b.type === 'img') return (
      <Box key={i} component="figure" sx={{ m: 0, my: 1.5 }}>
        <Box component="img" src={b.src.startsWith('/') ? `${assetBase}${b.src}` : b.src} alt={b.alt} loading="lazy"
          sx={{ display: 'block', width: '100%', maxWidth: 560, height: 'auto', borderRadius: 1.5, border: 1, borderColor: 'divider' }} />
      </Box>
    )
    if (b.type === 'h') return <Typography key={i} sx={{ fontWeight: 700, mt: 2, mb: 0.5 }}>{b.text}</Typography>
    if (b.type === 'ul') return (
      <Box key={i} component="ul" sx={{ pl: 2.5, my: 1, '& li': { mb: 0.5, lineHeight: 1.7 } }}>
        {b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}
      </Box>
    )
    if (b.type === 'table') return (
      <Box key={i} sx={{ overflowX: 'auto', my: 1.5, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        <Box component="table" sx={{
          borderCollapse: 'collapse', width: '100%', fontSize: { xs: '0.84rem', md: '0.9rem' }, wordBreak: 'keep-all',
          '& th, & td': { borderBottom: 1, borderColor: 'divider', px: { xs: 1, md: 1.5 }, py: 1, textAlign: 'left', verticalAlign: 'top' },
          '& tbody tr:last-of-type td': { borderBottom: 0 },
          '& th': { bgcolor: 'background.default', fontWeight: 700, whiteSpace: 'nowrap', color: 'text.secondary', fontSize: '0.82rem' },
        }}>
          <thead><tr>{b.head.map((c, j) => <th key={j}><Inline text={c} /></th>)}</tr></thead>
          <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={c.length <= 16 ? { whiteSpace: 'nowrap' } : undefined}><Inline text={c} /></td>)}</tr>)}</tbody>
        </Box>
      </Box>
    )
    return <Typography key={i} sx={{ my: 1, lineHeight: 1.75 }}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}</Typography>
  })
}

const FORMAT_HELP = '## 소제목 · - 목록 · | 칸 | 칸 | 표(첫 줄은 머리) · **굵게(강조색)** · ![설명](/images/…) 사진'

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
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, mb: 3, borderColor: 'primary.main' }}>
      <Typography sx={{ fontWeight: 800, mb: 2 }}>안내 고치기</Typography>
      <TextField label="페이지 제목" fullWidth value={title} onChange={(e) => setTitle(e.target.value)} sx={{ mb: 1.5 }} />
      <TextField label="소개 글" fullWidth multiline minRows={2} value={intro} onChange={(e) => setIntro(e.target.value)} sx={{ mb: 2 }} />
      <Typography variant="caption" color="text.secondary">글 형식: {FORMAT_HELP}</Typography>
      {sections.map((s, i) => (
        <Box key={s.id} sx={{ p: 1.5, my: 1.5, border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.default' }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <TextField label="섹션 제목" size="small" fullWidth value={s.title} onChange={(e) => set(i, { title: e.target.value })} sx={{ bgcolor: 'background.paper' }} />
            <IconButton aria-label="위로" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUpwardIcon /></IconButton>
            <IconButton aria-label="아래로" onClick={() => move(i, 1)} disabled={i === sections.length - 1}><ArrowDownwardIcon /></IconButton>
            <IconButton aria-label="섹션 삭제" color="error" onClick={() => window.confirm(`「${s.title || '제목 없음'}」 섹션을 지울까요?`) && setSections((x) => x.filter((_, j) => j !== i))}><DeleteIcon /></IconButton>
          </Stack>
          <TextField fullWidth multiline minRows={4} value={s.body} onChange={(e) => set(i, { body: e.target.value })} sx={{ bgcolor: 'background.paper' }}
            inputProps={{ style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 } }} />
        </Box>
      ))}
      <Button startIcon={<AddIcon />} onClick={() => setSections((s) => [...s, { id: `s-${Date.now().toString(36)}`, title: '새 안내', body: '' }])}>섹션 추가</Button>
      <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
        <Button onClick={onCancel} disabled={saving}>취소</Button>
        <Button variant="contained" onClick={save} disabled={saving}>{saving ? '저장 중…' : '저장'}</Button>
      </Stack>
    </Paper>
  )
}

/** Q&A 한 개 추가·수정 창 */
function QnaDialog({ open, initial, categories, onClose, onSave }) {
  const [category, setCategory] = useState(plainLabel(initial?.category))
  const [q, setQ] = useState(initial?.q || '')
  const [a, setA] = useState(initial?.a || '')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try { await onSave({ category: category.trim(), q: q.trim(), a: a.trim() }) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontWeight: 800 }}>{initial?.id ? '질문 고치기' : '질문 추가'}</DialogTitle>
      <DialogContent>
        <Autocomplete freeSolo options={categories} value={category} onInputChange={(_, v) => setCategory(v)}
          renderInput={(p) => <TextField {...p} label="주제 (고르거나 새로 쓰기)" margin="dense" />} />
        <TextField label="질문" fullWidth multiline minRows={2} margin="dense" value={q} onChange={(e) => setQ(e.target.value)} inputProps={{ maxLength: 1000 }} />
        <TextField label="답변" fullWidth multiline minRows={3} margin="dense" value={a} onChange={(e) => setA(e.target.value)} inputProps={{ maxLength: 4000 }} helperText="**굵게** 쓰면 강조색 굵은 글씨로 보여요" />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>취소</Button>
        <Button variant="contained" onClick={save} disabled={saving || !q.trim() || !a.trim()}>{saving ? '저장 중…' : '저장'}</Button>
      </DialogActions>
    </Dialog>
  )
}

/** 섹션 제목 — 본문 글보다 한 단계 크고 굵게, 장식 없이 */
function SectionTitle({ children, extra }) {
  return (
    <Stack direction="row" alignItems="baseline" spacing={1} sx={{ mb: 1.5 }}>
      <Typography component="h2" sx={{ fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.01em', flex: 1 }}>{children}</Typography>
      {extra}
    </Stack>
  )
}

/** 목차 — 넓은 화면은 왼쪽에 고정, 좁은 화면은 위에 가로로 */
function Toc({ items, variant }) {
  if (variant === 'row') {
    return (
      <Box component="nav" aria-label="목차" sx={{ display: 'flex', gap: 2.5, overflowX: 'auto', py: 1.25, mb: 2, borderBottom: 1, borderColor: 'divider', whiteSpace: 'nowrap', fontSize: '0.92rem', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
        {items.map((x) => (
          <Box key={x.id} component="a" href={`#${x.id}`} sx={{ color: 'text.secondary', textDecoration: 'none', fontWeight: 600, '&:hover': { color: 'primary.main' } }}>{x.label}</Box>
        ))}
      </Box>
    )
  }
  return (
    <Box component="nav" aria-label="목차" sx={{ position: 'sticky', top: 24, alignSelf: 'start' }}>
      <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'text.secondary', mb: 1, pl: 1.5 }}>목차</Typography>
      {items.map((x) => (
        <Box key={x.id} component="a" href={`#${x.id}`} sx={{
          display: 'block', py: 0.75, pl: 1.5, borderLeft: 2, borderColor: 'divider', color: 'text.primary', textDecoration: 'none', fontSize: '0.9rem', lineHeight: 1.4,
          '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
        }}>{x.label}</Box>
      ))}
    </Box>
  )
}

/**
 * @param {{ schoolId: string, guideId: string, embedded?: boolean, preview?: boolean, loginLink?: React.ReactNode, assetBase?: string }} props
 *   assetBase — 사진 경로(/images/…) 앞에 붙일 사이트 주소. 공개 페이지는 ''(같은 사이트), ExamCore는 포털 주소.
 *   embedded — ExamCore 안: 페이지 바탕·고정 목차 없이 본문만. preview — 저장 전 초안을 읽기 전용으로.
 */
export default function ExamGuideView({ schoolId, guideId, embedded = false, preview: wantPreview = false, loginLink = null, assetBase = '' }) {
  const { user } = useAuth()
  const live = useExamGuide(schoolId, guideId)
  const preview = wantPreview && live.guide === null && guideId === SEED_GUIDE_ID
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

  const allGroups = useMemo(() => groupQna(qna), [qna])
  const categories = useMemo(() => allGroups.map((g) => g.category), [allGroups])
  const groups = useMemo(() => groupQna(filterQna(qna, search)).filter((g) => !cat || g.category === cat), [qna, search, cat])
  const editing = canEdit && editMode
  const fail = (e) => { console.error(e); setMsg({ type: 'error', text: `저장하지 못했어요: ${e.message || e}` }) }

  const shell = (children) => (
    <Box sx={{ fontFamily: FONT, color: 'text.primary', ...(embedded ? {} : { bgcolor: 'background.default', minHeight: '100vh' }) }}>{children}</Box>
  )

  if (guide === undefined) return shell(<Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>)

  if (guide === null) {
    return shell(
      <Box sx={{ maxWidth: 560, mx: 'auto', px: 3, py: 8, textAlign: 'center' }}>
        <Typography sx={{ fontSize: '1.2rem', fontWeight: 800, mb: 1 }}>안내 페이지를 찾을 수 없어요.</Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>{canEdit ? '아직 만들지 않은 페이지예요.' : '주소를 다시 확인해 주세요.'}</Typography>
        {error && <Alert severity="error" sx={{ mb: 2, textAlign: 'left' }}>읽기 오류: {error.message}</Alert>}
        {canEdit ? (
          <Stack spacing={1} alignItems="center">
            {guideId === SEED_GUIDE_ID && (
              <Button variant="contained" onClick={() => createGuideFromSeed(schoolId, guideId, user, seedGuide, seedQna).catch(fail)}>
                가정통신문 초안으로 만들기 (안내 {seedGuide.sections.length}개 · 질문 {seedQna.length}개)
              </Button>
            )}
            <Button variant="outlined" onClick={() => saveGuide(schoolId, guideId, user, { title: '시험 안내 · Q&A', intro: '', sections: [] }).catch(fail)}>빈 안내 페이지 만들기</Button>
          </Stack>
        ) : !user && loginLink}
        {msg && <Alert severity={msg.type} sx={{ mt: 2 }}>{msg.text}</Alert>}
      </Box>,
    )
  }

  const updated = guide.updatedAt?.toDate?.()
  const sections = (guide.sections || []).map((s) => ({ ...s, label: plainLabel(s.title) || '제목 없음' }))
  // 초안에 나중에 더한 안내(예: 필기구 세트) — 이미 만든 페이지에는 편집 모드에서 버튼으로 넣는다
  const missingSeed = guideId === SEED_GUIDE_ID ? seedGuide.sections.filter((x) => !(guide.sections || []).some((y) => y.id === x.id)) : []
  const addMissingSeed = () => {
    const next = [...(guide.sections || [])]
    for (const m of missingSeed) {
      const before = seedGuide.sections.slice(0, seedGuide.sections.indexOf(m)).map((x) => x.id)
      const at = next.reduce((pos, x, k) => (before.includes(x.id) ? k + 1 : pos), next.length && before.length ? 0 : next.length)
      next.splice(at, 0, m)
    }
    return saveGuide(schoolId, guideId, user, { title: guide.title, intro: guide.intro, sections: next })
      .then(() => setMsg({ type: 'success', text: `안내 ${missingSeed.length}개를 넣었어요.` })).catch(fail)
  }
  const tocItems = [{ id: QNA_ANCHOR, label: '자주 묻는 질문' }, ...sections.map((s) => ({ id: s.id, label: s.label }))]

  const header = (
    <Box sx={embedded
      ? { mb: 3 }
      : { bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={embedded ? {} : { maxWidth: 1080, mx: 'auto', px: { xs: 2.5, md: 4 }, pt: { xs: 4, md: 6 }, pb: { xs: 3, md: 4 } }}>
        <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'primary.main', mb: 1 }}>시험 안내</Typography>
        <Typography component="h1" sx={{ fontSize: { xs: '1.6rem', md: '2.1rem' }, fontWeight: 800, lineHeight: 1.3, letterSpacing: '-0.025em', wordBreak: 'keep-all' }}>
          {guide.title}
        </Typography>
        {guide.intro && <Typography sx={{ mt: 1.5, color: 'text.secondary', lineHeight: 1.7, maxWidth: 680, wordBreak: 'keep-all' }}>{guide.intro}</Typography>}
        {updated && (
          <Typography sx={{ mt: 2, fontSize: '0.82rem', color: 'text.secondary' }}>
            마지막 수정 {updated.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}
          </Typography>
        )}
      </Box>
    </Box>
  )

  const qnaSection = (
    <Box component="section" id={QNA_ANCHOR} sx={{ mb: 5, scrollMarginTop: 16 }}>
      <SectionTitle extra={<>
        <Typography sx={{ color: 'text.secondary', fontSize: '0.9rem' }}>{qna.length}개</Typography>
        {editing && <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => setDialog({})} sx={{ alignSelf: 'center' }}>질문 추가</Button>}
      </>}>자주 묻는 질문</SectionTitle>

      <TextField fullWidth size="small" placeholder="검색 (예: 샤프, 가방, 안경)" value={search} onChange={(e) => setSearch(e.target.value)}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
        sx={{ mb: 1.5, bgcolor: 'background.paper' }} />
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 2.5 }}>
        {[{ category: '', label: '전체', n: qna.length }, ...allGroups.map((g) => ({ category: g.category, label: g.category, n: g.items.length }))].map((x) => {
          const on = cat === x.category
          return (
            <Button key={x.label} size="small" onClick={() => setCat(on && x.category ? '' : x.category)}
              variant={on ? 'contained' : 'outlined'} color={on ? 'primary' : 'inherit'}
              sx={{ borderRadius: 999, px: 1.5, fontWeight: on ? 700 : 500, ...(on ? {} : { borderColor: 'divider', color: 'text.secondary', bgcolor: 'background.paper' }) }}>
              {x.label}<Box component="span" sx={{ ml: 0.75, opacity: 0.7, fontWeight: 500 }}>{x.n}</Box>
            </Button>
          )
        })}
      </Box>

      {groups.length === 0 && (
        <Paper variant="outlined" sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>찾는 질문이 없어요. 담임 선생님께 물어봐 주세요.</Paper>
      )}
      <Stack spacing={2}>
        {groups.map((g) => (
          <Paper key={g.category} variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ px: { xs: 2, md: 2.5 }, py: 1.25, bgcolor: 'background.default', borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'baseline', gap: 1 }}>
              <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.95rem' }}>{g.category}</Typography>
              <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary' }}>{g.items.length}</Typography>
            </Box>
            {g.items.map((it, k) => (
              <Box key={it.id} sx={{ px: { xs: 2, md: 2.5 }, py: 2, borderTop: k ? 1 : 0, borderColor: 'divider' }}>
                <Stack direction="row" alignItems="flex-start" spacing={1.25}>
                  <Typography component="span" sx={{ fontWeight: 800, color: 'primary.main', lineHeight: 1.6, minWidth: '1.1em' }}>Q</Typography>
                  <Typography sx={{ fontWeight: 700, flex: 1, lineHeight: 1.6, wordBreak: 'keep-all' }}>{it.q}</Typography>
                  {editing && (
                    <Stack direction="row" sx={{ mt: -0.5 }}>
                      <IconButton size="small" aria-label="고치기" onClick={() => setDialog(it)}><EditIcon fontSize="small" /></IconButton>
                      <IconButton size="small" aria-label="지우기" color="error" onClick={() => window.confirm('이 질문을 지울까요?') && removeQna(schoolId, guideId, it.id).catch(fail)}><DeleteIcon fontSize="small" /></IconButton>
                    </Stack>
                  )}
                </Stack>
                <Stack direction="row" alignItems="flex-start" spacing={1.25} sx={{ mt: 0.75 }}>
                  <Typography component="span" sx={{ fontWeight: 800, color: 'text.secondary', lineHeight: 1.75, minWidth: '1.1em' }}>A</Typography>
                  <Typography sx={{ flex: 1, lineHeight: 1.75, whiteSpace: 'pre-wrap', wordBreak: 'keep-all' }}><Inline text={it.a} /></Typography>
                </Stack>
              </Box>
            ))}
          </Paper>
        ))}
      </Stack>
    </Box>
  )

  const body = (
    <>
      {canEdit && (
        <Paper variant="outlined" sx={{ px: 2, py: 0.75, mb: 3, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <FormControlLabel control={<Switch checked={editMode} onChange={(e) => { setEditMode(e.target.checked); setEditingGuide(false) }} />}
            label={<Typography sx={{ fontWeight: 700 }}>편집 모드</Typography>} />
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>고사 담당 선생님에게만 보여요. 저장하면 학생·학부모 화면에 바로 반영돼요.</Typography>
          {editing && !editingGuide && <Button size="small" startIcon={<EditIcon />} onClick={() => setEditingGuide(true)}>제목·소개·안내 고치기</Button>}
        </Paper>
      )}
      {editing && !editingGuide && missingSeed.length > 0 && (
        <Alert severity="info" sx={{ mb: 3 }} action={<Button color="inherit" size="small" onClick={addMissingSeed}>넣기</Button>}>
          초안에 새로 생긴 안내가 있어요: {missingSeed.map((x) => x.title).join(', ')}
        </Alert>
      )}
      {preview && <Alert severity="warning" sx={{ mb: 3 }}>미리보기예요. 아직 저장되지 않은 초안입니다.</Alert>}
      {msg && <Alert severity={msg.type} onClose={() => setMsg(null)} sx={{ mb: 3 }}>{msg.text}</Alert>}

      {editing && editingGuide && (
        <GuideEditor guide={guide} onCancel={() => setEditingGuide(false)}
          onSave={(v) => saveGuide(schoolId, guideId, user, v).then(() => { setEditingGuide(false); setMsg({ type: 'success', text: '안내를 저장했어요.' }) }).catch(fail)} />
      )}

      {qnaSection}

      {sections.map((s) => (
        <Box component="section" key={s.id} id={s.id} sx={{ mb: 5, scrollMarginTop: 16 }}>
          <SectionTitle>{s.label}</SectionTitle>
          <Paper variant="outlined" sx={{ px: { xs: 2, md: 3 }, py: { xs: 1, md: 1.5 } }}>
            <GuideText text={s.body} assetBase={assetBase} />
          </Paper>
        </Box>
      ))}

      <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 3, pb: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: '0.85rem', color: 'text.secondary' }}>궁금한 점은 담임 선생님이나 교무기획부로 문의해 주세요.</Typography>
        {!user && loginLink}
      </Box>
    </>
  )

  return shell(
    <>
      {embedded ? (
        <>
          {header}
          <Toc items={tocItems} variant="row" />
          {body}
        </>
      ) : (
        <>
          {header}
          <Box sx={{ maxWidth: 1080, mx: 'auto', px: { xs: 2.5, md: 4 }, py: { xs: 2, md: 4 }, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '190px minmax(0, 1fr)' }, gap: { md: 5 } }}>
            <Box sx={{ display: { xs: 'none', md: 'block' } }}><Toc items={tocItems} /></Box>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: { md: 'none' } }}><Toc items={tocItems} variant="row" /></Box>
              {body}
            </Box>
          </Box>
        </>
      )}

      {dialog && (
        <QnaDialog open initial={dialog} categories={categories} onClose={() => setDialog(null)}
          onSave={(v) => {
            const sameCat = dialog.id && plainLabel(dialog.category) === v.category
            const order = sameCat ? dialog.order : orderForNew(qna.filter((x) => x.id !== dialog.id), v.category)
            const p = dialog.id ? updateQna(schoolId, guideId, user, dialog.id, { ...v, order }) : addQna(schoolId, guideId, user, { ...v, order })
            return p.then(() => setDialog(null)).catch(fail)
          }} />
      )}
    </>,
  )
}
