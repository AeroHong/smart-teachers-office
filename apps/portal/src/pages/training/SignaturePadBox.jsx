import { useEffect, useRef, useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Typography from '@mui/material/Typography'

/**
 * 서명 패드 — 손가락·펜으로 그리고 PNG dataURL로 넘긴다. QR 서명 화면(로그인·로그인 없이)이 함께 쓴다.
 * @param onSave (dataUrl) => Promise — 실패하면 throw(패드는 그대로 남는다)
 * @param onCancel 있으면 「취소」 단추
 * @param maxWidth 캔버스 최대 폭(px)
 */
export default function SignaturePadBox({ onSave, onCancel, title = '서명 입력', maxWidth = 600 }) {
  const canvasRef = useRef(null)
  const containerRef = useRef(null)
  const [SignaturePad, setSignaturePad] = useState(null)
  const [padLoading, setPadLoading] = useState(true)
  const [canvasWidth, setCanvasWidth] = useState(0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const update = () => { if (containerRef.current) setCanvasWidth(Math.min(containerRef.current.offsetWidth, maxWidth)) }
    update()
    const ro = new ResizeObserver(update)
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [maxWidth])

  useEffect(() => {
    import('react-signature-canvas')
      .then((m) => { setSignaturePad(() => m.default); setPadLoading(false) })
      .catch(() => setPadLoading(false))
  }, [])

  const canvasHeight = canvasWidth > 0 ? Math.max(130, Math.round(canvasWidth * 0.36)) : 180

  const handleSave = async () => {
    if (!canvasRef.current || canvasRef.current.isEmpty()) { alert('서명을 입력해주세요.'); return }
    setSaving(true)
    try {
      await onSave(canvasRef.current.getTrimmedCanvas().toDataURL('image/png'))
    } catch {
      // 실패 안내는 onSave가 한다 — 패드는 그대로 두어 다시 저장할 수 있게
    } finally {
      setSaving(false)
    }
  }

  return (
    <Box>
      <Typography fontWeight={600} mb={0.5}>{title}</Typography>
      <Typography fontSize="0.84rem" color="text.secondary" mb={2}>아래 영역에 손가락 또는 펜으로 서명하세요.</Typography>
      <Box ref={containerRef} sx={{ width: '100%' }}>
        {padLoading ? (
          <Box display="flex" alignItems="center" gap={1.5} py={4}>
            <CircularProgress size={18} />
            <Typography fontSize="0.88rem" color="text.secondary">서명 패드 로드 중...</Typography>
          </Box>
        ) : SignaturePad && canvasWidth > 0 ? (
          <>
            <Box sx={{
              border: '2px solid #3d5872', borderRadius: 2, mb: 2, width: canvasWidth + 4, maxWidth: '100%',
              boxShadow: '0 2px 16px rgba(61,88,114,0.14)', overflow: 'hidden', touchAction: 'none',
            }}>
              <SignaturePad
                ref={canvasRef}
                canvasProps={{ width: canvasWidth, height: canvasHeight, style: { display: 'block', touchAction: 'none' } }}
                backgroundColor="white" penColor="#1e293b" dotSize={2.5} minWidth={1.5} maxWidth={3.5}
              />
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button variant="contained" onClick={handleSave} disabled={saving} size="large">
                {saving ? <CircularProgress size={22} /> : '서명 저장'}
              </Button>
              <Button variant="outlined" onClick={() => canvasRef.current?.clear()} disabled={saving}>다시 그리기</Button>
              {onCancel && <Button variant="text" color="inherit" onClick={onCancel} disabled={saving}>취소</Button>}
            </Box>
          </>
        ) : (
          <Typography color="error" fontSize="0.88rem">서명 패드를 불러올 수 없습니다. 페이지를 새로고침해 주세요.</Typography>
        )}
      </Box>
    </Box>
  )
}
