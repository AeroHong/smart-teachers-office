import { useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import {
  STAFF_TYPE_GROUPS, STAFF_TYPE_STYLE, STAFF_TYPE_UNSET_STYLE,
  countByStaffTypeGroup, filterByStaffTypeGroups,
} from '@shared/lib/staffType'

/**
 * 구분별 한꺼번에 추가 — 교사·강사·교직원·미설정을 여러 개 골라 그 구성원을 명단에 넣는다.
 * 이미 명단에 있는 사람(uid 기준)은 빼고 넣는다.
 *
 * @param {Array}    allUsers 학교 구성원 전체 (loadMembers 결과)
 * @param {Array}    members  지금 명단
 * @param {Function} onAdd    (toAdd: 구성원[], label: string) => void
 */
export default function StaffTypeBulkAdd({ allUsers, members, onAdd }) {
  const [groups, setGroups] = useState([])

  const counts = countByStaffTypeGroup(allUsers)
  const addedUids = new Set(members.map(m => m.uid).filter(Boolean))
  const toAdd = filterByStaffTypeGroups(allUsers, groups).filter(u => !addedUids.has(u.uid))
  const allSelected = groups.length === STAFF_TYPE_GROUPS.length

  const handleAdd = () => {
    if (!toAdd.length) return
    onAdd(
      toAdd.map(u => ({ uid: u.uid, name: u.name, email: u.email, staffType: u.staffType || '' })),
      allSelected ? '전체 구성원' : groups.join('·'),
    )
    setGroups([])
  }

  return (
    <Box sx={{ mb: 2.5 }}>
      <Typography fontSize="0.8rem" color="text.secondary" mb={0.75}>
        구분별로 한꺼번에 추가 (여러 개 선택 가능)
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <ToggleButtonGroup
          value={groups}
          onChange={(_, val) => setGroups(STAFF_TYPE_GROUPS.filter(g => val.includes(g)))}
          size="small"
        >
          {STAFF_TYPE_GROUPS.map(g => {
            const style = STAFF_TYPE_STYLE[g] || STAFF_TYPE_UNSET_STYLE
            return (
              <ToggleButton
                key={g} value={g} disabled={counts[g] === 0}
                sx={{
                  px: 1.5,
                  '&.Mui-selected, &.Mui-selected:hover': {
                    bgcolor: style.bg, color: style.color, fontWeight: 700,
                  },
                }}
              >
                {g} ({counts[g]})
              </ToggleButton>
            )
          })}
        </ToggleButtonGroup>
        <Button
          size="small"
          onClick={() => setGroups(allSelected ? [] : [...STAFF_TYPE_GROUPS])}
          disabled={allUsers.length === 0}
        >
          {allSelected ? '선택 해제' : '모두 선택'}
        </Button>
        <Button variant="outlined" size="small" onClick={handleAdd} disabled={toAdd.length === 0}>
          {groups.length === 0 ? '구분을 고르세요' : `선택한 구분 ${toAdd.length}명 추가`}
        </Button>
      </Box>
    </Box>
  )
}
