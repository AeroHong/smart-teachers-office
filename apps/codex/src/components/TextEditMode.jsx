import { useEffect, useMemo, useRef, useState } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { alignNodes, nodesToText, textToNodes } from '@shared/lib/regulationMerge'
import { applyTableEdit } from '@shared/lib/regulationTable'
import TableEditor from './TableEditor'

/**
 * 「글로 고치기」 — 규정 전체를 한 장짜리 글로 고친다(칸 하나하나 대신).
 * 한 줄이 조·항·호 하나다. 칸을 벗어나면(또는 「반영」) 글을 다시 읽어 지금 조문과 짝짓는다 — 고정 id·참조·연혁은 그대로.
 * @param {{ nodes, readOnly, textOf: (node) => string, onApply: (nodes) => void }} p
 */
export default function TextEditMode({ nodes, readOnly, textOf, onApply, onNotice }) {
  const made = useMemo(() => nodesToText(nodes, { textOf }), [nodes, textOf])
  const [text, setText] = useState(made.text)
  const [note, setNote] = useState(null)
  const [tableAt, setTableAt] = useState(-1) // 고치는 [표 n]의 n-1
  const base = useRef(made)
  // 밖에서 조문이 바뀌면(번호 다시 매기기·파일 올리기·다른 사람 저장) 고치던 게 없을 때만 새로 그린다
  useEffect(() => {
    if (text === base.current.text) setText(made.text)
    base.current = made
  }, [made]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = text !== base.current.text
  const apply = () => {
    if (!dirty) return
    const { nodes: parsed, warnings } = textToNodes(text, base.current.tables)
    const { nodes: next } = alignNodes(nodes, parsed, { textOf })
    setNote(warnings.length ? warnings.slice(0, 3).join(' · ') : null)
    base.current = { ...base.current, text }
    onApply(next)
  }

  return (
    <Stack spacing={1}>
      <Typography variant="caption" color="text.secondary">
        한 줄이 조·항·호 하나입니다 — 「제5조(제목) 본문」 「① 항」 「1. 호」 「가. 목」처럼 번호로 시작하면 그 단계가 됩니다.
        앞 공백(들여쓰기)은 보기용이라 없어도 됩니다. 「제5조 삭제」라고 쓰면 번호를 두고 삭제합니다.
        <b> [표 n]</b> 줄은 표 자리입니다(줄을 지우면 표가 빠지고, 표 안 글은 「칸으로 고치기」에서). 칸을 벗어나면 반영되고, 「저장」을 눌러야 서버에 남습니다.
      </Typography>
      {note && <Alert severity="warning" onClose={() => setNote(null)}>번호 확인: {note}</Alert>}
      <Box
        component="textarea"
        value={text}
        readOnly={readOnly}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        sx={{
          width: '100%', minHeight: '68vh', resize: 'vertical', p: 1.5, boxSizing: 'border-box',
          fontFamily: 'inherit', fontSize: 15, lineHeight: 1.75, whiteSpace: 'pre-wrap', tabSize: 2,
          border: '1px solid', borderColor: dirty ? 'warning.main' : 'divider', borderRadius: 1, outline: 'none',
          bgcolor: readOnly ? 'action.hover' : 'background.paper', color: 'text.primary',
          '&:focus': { borderColor: 'primary.main' },
        }}
      />
      {!readOnly && !!made.tables.length && (
        <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" alignItems="center">
          <Typography variant="caption" color="text.secondary">표 고치기:</Typography>
          {made.tables.map((t, i) => (
            <Chip
              key={t.id} size="small" variant="outlined" clickable
              label={`[표 ${i + 1}] ${(t.rows?.[0]?.cells || []).map((c) => c.text.replace(/\s+/g, '')).join('·').slice(0, 24)}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { apply(); setTableAt(i) }}
            />
          ))}
        </Stack>
      )}
      {tableAt >= 0 && made.tables[tableAt] && (
        <TableEditor
          node={made.tables[tableAt]} open onClose={() => setTableAt(-1)}
          onSave={(rows) => {
            const r = applyTableEdit(nodes, made.tables[tableAt].id, rows)
            onApply(r.nodes)
            if (r.shifted) onNotice?.(`이어지는 다음 표 ${r.shifted}개의 항 번호도 ${r.delta > 0 ? '+' : ''}${r.delta}씩 함께 고쳤습니다.`)
          }}
        />
      )}
      {!readOnly && (
        <Stack direction="row" spacing={1}>
          <Button size="small" variant="outlined" disabled={!dirty} onClick={apply}>반영</Button>
          <Button size="small" disabled={!dirty} onMouseDown={(e) => e.preventDefault()} onClick={() => setText(base.current.text)}>고친 글 되돌리기</Button>
        </Stack>
      )}
    </Stack>
  )
}
