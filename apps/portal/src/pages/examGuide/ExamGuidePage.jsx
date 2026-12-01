/**
 * 시험 안내·Q&A 공개 페이지 — /exam-guide/:schoolId/:guideId
 * 가정통신문 QR로 학생·학부모가 로그인 없이 읽는다. 화면은 공유 컴포넌트(ExamGuideView)이고 ExamCore 「안내·Q&A」 메뉴도 같은 것을 쓴다.
 * ?preview=1 — 아직 없는 페이지를 초안으로 미리 보기(저장 안 함, 편집 불가)
 */
import { Link as RouterLink, useLocation, useParams } from 'react-router-dom'
import { ThemeProvider } from '@mui/material/styles'
import Button from '@mui/material/Button'
import ExamGuideView from '@shared/components/examGuide/ExamGuideView'
import { examGuideTheme } from '@shared/components/examGuide/examGuideTheme'

export default function ExamGuidePage() {
  const { schoolId, guideId } = useParams()
  const location = useLocation()
  const loginLink = (
    <Button component={RouterLink} to="/login" state={{ from: location.pathname }} size="small" sx={{ color: 'text.secondary' }}>
      고사 담당 선생님 로그인
    </Button>
  )
  return (
    <ThemeProvider theme={examGuideTheme}>
      <ExamGuideView schoolId={schoolId} guideId={guideId} preview={new URLSearchParams(location.search).has('preview')} loginLink={loginLink} />
    </ThemeProvider>
  )
}
