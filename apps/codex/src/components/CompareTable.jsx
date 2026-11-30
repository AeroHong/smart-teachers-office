import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'

const markSx = {
  del: { textDecoration: 'line-through', color: '#b91c1c', bgcolor: '#fee2e2' },
  ins: { textDecoration: 'underline', textUnderlineOffset: '3px', color: '#1d4ed8', fontWeight: 700, bgcolor: '#dbeafe' },
}

const Segs = ({ segs }) => segs.map((s, i) => (s.mark ? <Box component="span" key={i} sx={markSx[s.mark]}>{s.t}</Box> : <span key={i}>{s.t}</span>))

/** 표 — 머리 행 + 바뀐 항목 줄(안 바뀐 줄은 (생 략) 한 줄) */
function TableLine({ l }) {
  const { header, lines } = l.table
  const cols = Math.max(1, ...header.map((r) => r.reduce((s, c) => s + (c.colSpan || 1), 0)), ...lines.map((x) => (x.cells || []).reduce((s, c) => s + (c.colSpan || 1), 0)))
  const cell = { border: '1px solid #94a3b8', px: 0.5, py: 0.25, fontSize: 12.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'keep-all', verticalAlign: 'middle' }
  return (
    <Box sx={{ pl: `${Math.min(l.depth, 4) * 1}rem`, my: 0.75, overflowX: 'auto' }}>
      <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          {header.map((r, ri) => (
            <tr key={ri}>{r.map((c, ci) => <Box component="th" key={ci} colSpan={c.colSpan} rowSpan={c.rowSpan} sx={{ ...cell, bgcolor: '#e2e8f0', fontWeight: 700, textAlign: 'center' }}>{c.text}</Box>)}</tr>
          ))}
        </thead>
        <tbody>
          {lines.map((x, i) => (x.omit
            ? <tr key={i}><Box component="td" colSpan={cols} sx={{ ...cell, textAlign: 'center', color: 'text.secondary' }}>(생 략)</Box></tr>
            : (
              <tr key={i}>
                {x.cells.map((c, ci) => (
                  <Box component="td" key={ci} colSpan={c.colSpan || 1} sx={{ ...cell, textAlign: c.segs.map((s) => s.t).join('').length <= 3 ? 'center' : 'left' }}><Segs segs={c.segs} /></Box>
                ))}
              </tr>
            )))}
        </tbody>
      </Box>
    </Box>
  )
}

function Line({ l }) {
  if (l.table) return <TableLine l={l} />
  if (l.omit) return <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ my: 0.5 }}>(생 략)</Typography>
  if (l.note) return <Typography variant="body2" textAlign="center" sx={{ my: 0.5, fontWeight: 700 }}>{`<${l.note}>`}</Typography>
  return (
    <Typography variant="body2" sx={{ pl: `${Math.min(l.depth, 4) * 1}rem`, whiteSpace: 'pre-wrap', my: 0.4, lineHeight: 1.7, wordBreak: 'keep-all' }}>
      {l.segs.map((s, i) => (s.mark ? <Box component="span" key={i} sx={markSx[s.mark]}>{s.t}</Box> : <span key={i}>{s.t}</span>))}
    </Typography>
  )
}

/** 신구대조표 — 현행 | 개정안. rows는 regulationDiff.comparisonRows 결과 */
export default function CompareTable({ rows, leftLabel = '현    행', rightLabel = '개  정  안' }) {
  if (!rows.length) return <Typography color="text.secondary">바뀐 곳이 없습니다.</Typography>
  return (
    <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
      <Table size="small" sx={{ tableLayout: 'fixed', minWidth: 640, '& td, & th': { borderRight: '1px solid', borderColor: 'divider', verticalAlign: 'top' } }}>
        <TableHead>
          <TableRow sx={{ bgcolor: 'action.hover' }}>
            <TableCell align="center" sx={{ fontWeight: 800, width: '50%' }}>{leftLabel}</TableCell>
            <TableCell align="center" sx={{ fontWeight: 800, width: '50%' }}>{rightLabel}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.old.map((l, i) => <Line key={i} l={l} />)}</TableCell>
              <TableCell>{r.new.map((l, i) => <Line key={i} l={l} />)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  )
}
