import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import { parseStudentQuery } from '@shared/lib/sectioning'

/**
 * 학번·이름 검색 칸 — 쉼표로 여러 명. 엑셀 열을 붙여 넣으면(줄바꿈·탭) 쉼표로 바꿔 넣는다
 * (한 줄 입력칸은 붙여 넣은 줄바꿈을 지워 학번이 이어 붙기 때문).
 * missing: 아무 학생도 맞지 않은 검색어 — 칸 옆에 「못 찾음」으로 보인다.
 */
export default function StudentSearchField({ value, onChange, missing = [], width = 200 }) {
  const onPaste = (e) => {
    const text = e.clipboardData?.getData('text') || ''
    if (!/[\n\r\t]/.test(text)) return
    e.preventDefault()
    const el = e.target
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const before = value.slice(0, start).replace(/[,\s]*$/, '')
    const after = value.slice(end).replace(/^[,\s]*/, '')
    onChange([before, parseStudentQuery(text).join(', '), after].filter(Boolean).join(', '))
  }
  const n = parseStudentQuery(value).length
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Tooltip title="여러 명은 쉼표로 구분합니다. 엑셀에서 학번 열을 복사해 붙여 넣어도 됩니다." placement="bottom-start">
        <TextField size="small" placeholder="학번·이름 검색 (쉼표로 여러 명)" value={value}
          onChange={(e) => onChange(e.target.value)} onPaste={onPaste} sx={{ width }}
          InputProps={n > 1 ? { endAdornment: <Box component="span" sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>{n}개</Box> } : undefined} />
      </Tooltip>
      {missing.length > 0 && (
        <Tooltip title={missing.join(', ')}>
          <Chip size="small" color="warning" variant="outlined"
            label={`못 찾음: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` 외 ${missing.length - 3}` : ''}`} />
        </Tooltip>
      )}
    </Box>
  )
}
