/**
 * 시험 안내 공개 페이지 테마 — ExamCore 밝은 테마(ExamCore src/theme/index.jsx)와 같은 색·글꼴.
 * 포털 기본 테마(파란색·Noto Sans KR) 대신 이 페이지만 감싼다. Pretendard는 포털 index.html에서 불러온다.
 */
import { createTheme } from '@mui/material/styles'

export const examGuideTheme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#14532d', light: '#2f7a4f', dark: '#0b3a1f', contrastText: '#fff' },
    secondary: { main: '#c2410c' },
    warning: { main: '#b45309' },
    background: { default: '#f4f5f2', paper: '#ffffff' },
    divider: '#e3e5df',
    text: { primary: '#1b1f1c', secondary: '#5d665f' },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: "'Pretendard Variable', Pretendard, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif",
    button: { fontWeight: 600, textTransform: 'none' },
  },
  components: {
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: { defaultProps: { disableElevation: true } },
  },
})
