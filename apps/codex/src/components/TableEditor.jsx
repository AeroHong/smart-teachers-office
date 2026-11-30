import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Dialog from '@mui/material/Dialog'
import FormControlLabel from '@mui/material/FormControlLabel'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import RemoveIcon from '@mui/icons-material/Remove'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { alignRowToNumbers, analyzeTable, autoNumberState, cellLines, insertLine, isSplitCell, removeLine, renumberTable, setLine, tableNumbers } from '@shared/lib/regulationTable'

const LINE_H = 30
const ROW_BORDER = '2px solid #64748b' // 원본 표의 큰 행 경계
const LINE_BORDER = '1px dashed #e2e8f0' // 큰 행 안의 줄 경계
const CELL_BORDER = '1px solid #cbd5e1'

const focusCell = (key) => setTimeout(() => document.querySelector(`[data-cell="${key}"]`)?.focus(), 0)

/** 칸 하나를 통째로 고치는 글 상자(세로로 합친 칸·머리 칸·「칸 그대로」 보기) */
function BlockCell({ value, onChange, bold }) {
  return (
    <InputBase
      multiline fullWidth value={value} onChange={(e) => onChange(e.target.value)}
      sx={{ fontSize: 14, lineHeight: 1.5, fontWeight: bold ? 700 : 400, px: 0.75, py: 0.5, alignItems: 'flex-start', height: '100%', '& textarea': { textAlign: bold ? 'center' : 'left' } }}
    />
  )
}

/**
 * 표 고치기 — 한글 표의 「큰 행 안 줄 맞춤」을 줄 격자로 펼쳐 고친다(학생생활지도 규정 제38조 징계 기준표 등).
 * 칸 합치기(병합) 모양은 그대로 둔다.
 */
export default function TableEditor({ node, open, onClose, onSave }) {
  const [rows, setRawRows] = useState(node.rows)
  const [extra, setExtra] = useState({}) // 행 → 끝에 더 보일 빈 줄 수
  const [view, setView] = useState('lines')
  const [menu, setMenu] = useState(null) // { el, r }
  // 항 번호 자동 — 중간에 항목을 넣거나 빼면 아래 번호를 모두 다시 매긴다(번호가 차례대로인 표면 처음부터 켬)
  const [autoNum, setAutoNumState] = useState(false)
  const auto = useRef({ on: false, start: 1 })
  useEffect(() => {
    if (!open) return
    const st = autoNumberState(node.rows)
    auto.current = { on: st.ok && st.sequential, start: tableNumbers(node.rows)[0] ?? 1 }
    setAutoNumState(auto.current.on)
    setRawRows(node.rows); setExtra({})
  }, [open, node.rows])
  // 줄이 어긋나 있는 동안은 번호를 건드리지 않는다(엉뚱한 줄에 번호가 붙으므로)
  const withNumbers = (next) => (auto.current.on && autoNumberState(next).ok ? renumberTable(next, { start: auto.current.start }) : next)
  const setRows = (fn) => setRawRows((rs) => withNumbers(typeof fn === 'function' ? fn(rs) : fn))
  const setAutoNum = (on) => { auto.current.on = on; setAutoNumState(on); if (on) setRawRows((rs) => withNumbers(rs)) }
  const autoState = useMemo(() => autoNumberState(rows), [rows])

  // 열 종류(표시 칸·번호 칸)는 열 때 한 번 정한다 — 고치는 중에 바뀌면 칸 모양이 흔들린다
  const base = useMemo(() => analyzeTable(node.rows), [node.rows])
  const a = useMemo(() => analyzeTable(rows), [rows])
  const lineView = view === 'lines' && a.lineMode
  const kindOf = (r, k) => (a.pos[r][k].colSpan > 1 ? 'text' : base.colKind[a.pos[r][k].col] || 'text')
  const symbolOf = (r, k) => base.markSymbol[a.pos[r][k].col] || '○'

  // 열 이름(어긋남 안내용) — 머리 행에서 그 열을 덮는 칸 글
  const colName = (col) => {
    for (let r = a.headerRows - 1; r >= 0; r--) {
      const k = a.pos[r]?.findIndex((x) => x.col <= col && col < x.col + x.colSpan)
      if (k >= 0 && rows[r].cells[k].text.trim()) return rows[r].cells[k].text.replace(/\s+/g, '')
    }
    return `${col + 1}열`
  }
  // 열 너비 — 표시·번호 칸은 좁게, 글 칸은 글 길이만큼
  const widths = useMemo(() => {
    const w = Array.from({ length: a.cols }, (_, c) => (base.colKind[c] === 'mark' || base.colKind[c] === 'num' ? 0 : 4))
    rows.forEach((row, r) => row.cells.forEach((cell, k) => {
      const p = a.pos[r][k]
      if (p.colSpan !== 1 || w[p.col] === 0) return
      w[p.col] = Math.max(w[p.col], Math.min(40, Math.max(0, ...cellLines(cell.text).map((l) => l.length))))
    }))
    return w
  }, [rows, a, base])
  const totalText = widths.reduce((s, x) => s + x, 0) || 1

  const setCell = (r, k, text) => setRows((rs) => rs.map((row, i) => (i !== r ? row : { cells: row.cells.map((c, j) => (j === k ? { ...c, text } : c)) })))
  const linesOf = (r) => (a.rowLines[r] || 1) + (extra[r] || 0)
  const splitCells = (r) => rows[r].cells.map((c, k) => k).filter((k) => isSplitCell(rows[r].cells[k].text, kindOf(r, k), linesOf(r)))

  // 행 전체에서 줄 넣기·빼기(번호·내용·표시를 함께 밀고 당긴다)
  const insertRowLine = (r, at) => {
    const ks = splitCells(r)
    setRows((rs) => rs.map((row, i) => (i !== r ? row : { cells: row.cells.map((c, k) => (ks.includes(k) ? { ...c, text: insertLine(c.text, at) } : c)) })))
    if (at >= (a.rowLines[r] || 1)) setExtra((e) => ({ ...e, [r]: (e[r] || 0) + 1 }))
  }
  const removeRowLine = (r, at) => {
    const ks = splitCells(r)
    setRows((rs) => rs.map((row, i) => (i !== r ? row : { cells: row.cells.map((c, k) => (ks.includes(k) ? { ...c, text: removeLine(c.text, at) } : c)) })))
    if (extra[r] && at >= (a.rowLines[r] || 1)) setExtra((e) => ({ ...e, [r]: e[r] - 1 }))
  }
  const addRowAfter = (r) => {
    setRows((rs) => [...rs.slice(0, r + 1), { cells: rs[r].cells.map((c) => ({ text: '', ...(c.colSpan > 1 ? { colSpan: c.colSpan } : {}) })) }, ...rs.slice(r + 1)])
    setExtra({})
  }
  // 번호에 맞추기 — 번호 칸 빈 줄 자리에 내용 칸도 빈 줄(한글에서 두 줄로 넘어간 내용)
  const alignedRow = (r) => alignRowToNumbers(rows[r].cells, rows[r].cells.map((_, k) => kindOf(r, k)))
  const alignRows = (list) => {
    const fixed = new Map(list.map((r) => [r, alignedRow(r)]).filter(([, c]) => c))
    if (!fixed.size) return
    const next = rows.map((row, i) => (fixed.has(i) ? { cells: fixed.get(i) } : row))
    // 줄을 다 맞췄고 번호가 차례대로면 항 번호 자동을 켠다
    const st = autoNumberState(next)
    if (st.ok && st.sequential) auto.current.on = true
    setAutoNumState(auto.current.on)
    setRows(next)
  }
  const removeRow = (r) => { setRows((rs) => rs.filter((_, i) => i !== r)); setExtra({}) }

  // 줄 칸 키보드 — Enter 줄 넣기, 빈 줄 Backspace 줄 빼기, ↑↓ 이동 (이 칸만 밀고 당긴다)
  const onLineKey = (e, r, k, i) => {
    const text = rows[r].cells[k].text
    if (e.key === 'Enter' && auto.current.on) {
      // 자동 번호일 때 Enter는 행 전체에 새 항목 줄(번호·내용·표시를 함께 민다)
      e.preventDefault()
      insertRowLine(r, i + 1)
      focusCell(`${r}-${k}-${i + 1}`)
    } else if (e.key === 'Backspace' && auto.current.on && !e.currentTarget.value && i > 0 && splitCells(r).every((kk) => !(cellLines(rows[r].cells[kk].text)[i] || '').trim() || kindOf(r, kk) === 'num')) {
      // 빈 항목 줄이면 행 전체에서 빼고 번호를 당긴다
      e.preventDefault()
      removeRowLine(r, i)
      focusCell(`${r}-${k}-${i - 1}`)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const at = i + 1
      if (at < cellLines(text).length) setCell(r, k, insertLine(text, at))
      if (at >= linesOf(r)) setExtra((x) => ({ ...x, [r]: (x[r] || 0) + 1 }))
      focusCell(`${r}-${k}-${at}`)
    } else if (e.key === 'Backspace' && !e.currentTarget.value && i > 0) {
      e.preventDefault()
      setCell(r, k, removeLine(text, i))
      focusCell(`${r}-${k}-${i - 1}`)
    } else if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); focusCell(`${r}-${k}-${i - 1}`) }
    else if (e.key === 'ArrowDown' && i < linesOf(r) - 1) { e.preventDefault(); focusCell(`${r}-${k}-${i + 1}`) }
  }

  const headCell = (r, k) => {
    const c = rows[r].cells[k]
    return (
      <Box component="th" key={k} colSpan={c.colSpan || 1} rowSpan={c.rowSpan || 1} sx={{ border: CELL_BORDER, bgcolor: '#e2e8f0', p: 0, verticalAlign: 'middle' }}>
        <BlockCell bold value={c.text} onChange={(v) => setCell(r, k, v)} />
      </Box>
    )
  }

  const mismatchText = (r) => a.mismatch[r]?.map((m) => `${colName(m.col)} ${m.lines}줄`).join(' · ')
  const problemRows = rows.map((_, r) => r).filter((r) => a.mismatch[r])
  const fixableRows = problemRows.filter((r) => alignedRow(r))

  const bodyLines = (r) => {
    const n = linesOf(r)
    const row = rows[r]
    const warn = a.mismatch[r]
    return Array.from({ length: n }, (_, i) => (
      <Box component="tr" key={`${r}-${i}`} sx={{ '&:hover .gut': { visibility: 'visible' }, bgcolor: i % 2 ? '#f8fafc' : 'background.paper' }}>
        <Box component="td" sx={{ borderTop: i === 0 ? ROW_BORDER : LINE_BORDER, borderLeft: CELL_BORDER, px: 0.25, width: 64, whiteSpace: 'nowrap', bgcolor: warn ? '#fff7ed' : '#f1f5f9' }}>
          <Stack direction="row" alignItems="center" spacing={0}>
            <Typography variant="caption" color="text.secondary" sx={{ width: 18, textAlign: 'right' }}>{i + 1}</Typography>
            <Box className="gut" sx={{ visibility: 'hidden', display: 'flex' }}>
              <Tooltip title="이 아래에 줄 넣기(행 전체)"><IconButton size="small" sx={{ p: 0.1 }} onClick={() => insertRowLine(r, i + 1)}><AddIcon sx={{ fontSize: 15 }} /></IconButton></Tooltip>
              <Tooltip title="이 줄 빼기(행 전체)"><IconButton size="small" sx={{ p: 0.1 }} onClick={() => removeRowLine(r, i)}><RemoveIcon sx={{ fontSize: 15 }} /></IconButton></Tooltip>
            </Box>
            {i === 0 && warn && (
              <Tooltip title={`줄 수가 다릅니다 — ${mismatchText(r)}.${alignedRow(r) ? ' 눌러서 번호 칸의 빈 줄에 맞춥니다.' : ' 칸 안에서 Enter·Backspace로 빈 줄을 넣고 빼서 맞추세요.'}`}>
                <IconButton size="small" sx={{ p: 0.1 }} onClick={() => alignRows([r])}><WarningAmberIcon sx={{ fontSize: 16, color: 'warning.main' }} /></IconButton>
              </Tooltip>
            )}
            {i === 0 && <IconButton size="small" sx={{ p: 0.1 }} onClick={(e) => setMenu({ el: e.currentTarget, r })}><MoreVertIcon sx={{ fontSize: 15 }} /></IconButton>}
          </Stack>
        </Box>
        {row.cells.map((c, k) => {
          const kind = kindOf(r, k)
          const top = i === 0 ? ROW_BORDER : LINE_BORDER
          if (!isSplitCell(c.text, kind, n)) {
            if (i > 0) return null
            return (
              <Box component="td" key={k} colSpan={c.colSpan || 1} rowSpan={n} sx={{ borderTop: ROW_BORDER, borderLeft: CELL_BORDER, borderRight: CELL_BORDER, p: 0, verticalAlign: 'middle', bgcolor: 'background.paper' }}>
                <BlockCell bold={kind === 'text' && cellLines(c.text).join('').length <= 8} value={c.text} onChange={(v) => setCell(r, k, v)} />
              </Box>
            )
          }
          const v = cellLines(c.text)[i] ?? ''
          if (kind === 'mark') {
            const sym = symbolOf(r, k)
            return (
              <Box
                component="td" key={k} data-cell={`${r}-${k}-${i}`} tabIndex={0}
                onClick={() => setCell(r, k, setLine(c.text, i, v.trim() ? '' : sym))}
                onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setCell(r, k, setLine(c.text, i, v.trim() ? '' : sym)) } else onLineKey(e, r, k, i) }}
                sx={{ borderTop: top, borderLeft: CELL_BORDER, textAlign: 'center', cursor: 'pointer', height: LINE_H, fontWeight: 700, color: 'primary.main', userSelect: 'none', bgcolor: v.trim() ? '#dbeafe' : undefined, '&:hover': { bgcolor: v.trim() ? '#bfdbfe' : '#eef2ff' }, '&:focus': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}
              >
                {v}
              </Box>
            )
          }
          return (
            <Box component="td" key={k} colSpan={c.colSpan || 1} sx={{ borderTop: top, borderLeft: CELL_BORDER, p: 0, height: LINE_H }}>
              <Box
                component="input" data-cell={`${r}-${k}-${i}`} value={v}
                readOnly={kind === 'num' && autoNum}
                title={kind === 'num' && autoNum ? '항 번호 자동 — 끄면 직접 고칠 수 있습니다' : undefined}
                onChange={(e) => setCell(r, k, setLine(c.text, i, e.target.value))}
                onKeyDown={(e) => onLineKey(e, r, k, i)}
                sx={{ width: '100%', boxSizing: 'border-box', border: 0, outline: 'none', bgcolor: 'transparent', px: 0.75, height: LINE_H, font: 'inherit', fontSize: 14, color: 'text.primary', textAlign: kind === 'num' ? 'center' : 'left', ...(kind === 'num' && autoNum ? { color: 'primary.main', fontWeight: 700 } : {}), '&:focus': { bgcolor: '#fefce8', boxShadow: 'inset 0 0 0 2px #3b82f6' } }}
              />
            </Box>
          )
        })}
      </Box>
    ))
  }

  // 「칸 그대로」 — 칸마다 글 상자(세로 병합이 있는 표도)
  const plainRow = (r) => (
    <Box component="tr" key={r} sx={{ '&:hover .gut': { visibility: 'visible' } }}>
      <Box component="td" sx={{ borderTop: ROW_BORDER, borderLeft: CELL_BORDER, width: 40, bgcolor: '#f1f5f9', textAlign: 'center' }}>
        <IconButton size="small" onClick={(e) => setMenu({ el: e.currentTarget, r })}><MoreVertIcon sx={{ fontSize: 15 }} /></IconButton>
      </Box>
      {rows[r].cells.map((c, k) => (
        <Box component="td" key={k} colSpan={c.colSpan || 1} rowSpan={c.rowSpan || 1} sx={{ borderTop: ROW_BORDER, border: CELL_BORDER, p: 0, verticalAlign: 'top' }}>
          <BlockCell value={c.text} onChange={(v) => setCell(r, k, v)} />
        </Box>
      ))}
    </Box>
  )

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xl" fullWidth PaperProps={{ sx: { height: '92vh' } }}>
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" alignItems="center" spacing={2} useFlexGap flexWrap="wrap">
          <span>표 고치기</span>
          {a.lineMode && (
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)}>
              <ToggleButton value="lines">줄 맞춤</ToggleButton>
              <ToggleButton value="cells">칸 그대로</ToggleButton>
            </ToggleButtonGroup>
          )}
          {lineView && (
            <Tooltip title={autoState.ok ? '중간에 항목을 넣거나 빼면 아래 번호를 모두 다시 매깁니다. 켜져 있으면 Enter가 행 전체에 새 항목 줄을 넣습니다. 이어지는 다음 표 번호도 함께 밉니다.' : autoState.reason || ''}>
              <FormControlLabel
                sx={{ mr: 0 }}
                control={<Checkbox size="small" checked={autoNum && autoState.ok} disabled={!autoState.ok && !autoNum} onChange={(e) => setAutoNum(e.target.checked)} />}
                label={<Typography variant="body2" fontWeight={700}>항 번호 자동</Typography>}
              />
            </Tooltip>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
            {lineView
              ? '한글 표의 큰 행 안 줄을 한 줄씩 펼쳤습니다. Enter 줄 넣기 · 빈 줄에서 Backspace 줄 빼기 · ↑↓ 이동 · 표시 칸은 눌러서 켜고 끕니다. 줄 번호에 마우스를 올리면 행 전체 줄 넣기·빼기.'
              : '칸마다 글 상자로 고칩니다. 칸 합치기(병합) 모양은 원본 그대로입니다.'}
          </Typography>
        </Stack>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        {lineView && !!problemRows.length && (
          <Alert severity="warning" sx={{ m: 1 }} action={fixableRows.length ? <Button color="inherit" size="small" onClick={() => alignRows(fixableRows)}>번호에 맞추기({fixableRows.length})</Button> : null}>
            칸마다 줄 수가 달라 줄이 어긋난 행이 {problemRows.length}개 있습니다(⚠ 표시) — 한글에서 긴 글이 두 줄로 넘어가 빈 줄을 끼워 맞춘 자리입니다.
            「번호에 맞추기」는 번호 칸의 빈 줄 자리에 내용 칸도 빈 줄을 넣어 맞춥니다(내용 글은 그대로). 그 밖에는 어긋난 칸에서 Enter·Backspace로 맞춰 주세요.
          </Alert>
        )}
        <Box sx={{ overflow: 'auto', height: '100%' }}>
          <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed', borderBottom: ROW_BORDER, borderRight: CELL_BORDER }}>
            <colgroup>
              <col style={{ width: lineView ? 76 : 44 }} />
              {widths.map((w, c) => <col key={c} style={{ width: w === 0 ? 64 : `${(w / totalText) * 100}%` }} />)}
            </colgroup>
            <Box component="thead" sx={{ position: 'sticky', top: 0, zIndex: 2 }}>
              {rows.slice(0, a.headerRows).map((row, r) => (
                <tr key={r}>
                  {r === 0 && <Box component="th" rowSpan={a.headerRows} sx={{ border: CELL_BORDER, bgcolor: '#e2e8f0' }} />}
                  {row.cells.map((_, k) => headCell(r, k))}
                </tr>
              ))}
            </Box>
            <tbody>
              {rows.map((_, r) => (r < a.headerRows ? null : <Fragment key={r}>{lineView ? bodyLines(r) : plainRow(r)}</Fragment>))}
            </tbody>
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, pl: 1 }}>행 {rows.length - a.headerRows}개 · 줄 {rows.reduce((s, _, r) => s + (r >= a.headerRows ? linesOf(r) : 0), 0)}개</Typography>
        <Button onClick={onClose}>취소</Button>
        <Button variant="contained" onClick={() => { onSave(rows); onClose() }}>적용</Button>
      </DialogActions>
      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => { addRowAfter(menu.r); setMenu(null) }}>아래에 행 더하기</MenuItem>
        {lineView && <MenuItem onClick={() => { insertRowLine(menu.r, linesOf(menu.r)); setMenu(null) }}>이 행 끝에 줄 더하기</MenuItem>}
        <MenuItem sx={{ color: 'error.main' }} onClick={() => { removeRow(menu.r); setMenu(null) }}>이 행 빼기</MenuItem>
      </Menu>
    </Dialog>
  )
}
