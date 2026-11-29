/**
 * 한글(hwpx) 읽기 — 규정집 가져오기(ImportPage)와 개정안 「고친 한글 파일 올리기」(AmendmentEditor)가 같이 쓴다.
 * 파일은 브라우저에서만 읽는다(서버로 올리지 않음).
 */
import JSZip from 'jszip'
import { extractHwpxBlocks, parseRegulation, parseRegulationBook, titleSimilarity } from '@shared/lib/regulationParse'
import { normalizeParsed } from '@shared/lib/regulationMerge'

/** hwpx → 본문 section XML 목록(차례대로) */
export async function readHwpxSections(file) {
  let zip
  try { zip = await JSZip.loadAsync(file) } catch { throw new Error('한글(hwpx) 파일이 아닙니다. 한글에서 "다른 이름으로 저장 → hwpx"로 저장해 주세요(hwp는 읽지 못합니다).') }
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
  if (!names.length) throw new Error('hwpx 안에 본문(section)이 없습니다.')
  return Promise.all(names.map((n) => zip.file(n).async('string')))
}

/** 규정집 가져오기용 — 규정별로 나눈 결과 */
export async function readBook(file) {
  return parseRegulationBook(await readHwpxSections(file))
}

/**
 * 개정안용 — 파일 안 규정 후보 [{ title, nodes, warnings, score }], 이 규정과 닮은 순.
 * 규정 하나만 든 파일(개정안을 내려받아 고친 것)이면 파일 전체를 그 규정으로 읽는다(앞머리는 alignUpload가 정리).
 * 규정집 전체 파일이면 규정마다 나눠 고르게 한다.
 */
export async function readRegulationCandidates(file, regTitle) {
  const xmls = await readHwpxSections(file)
  const book = parseRegulationBook(xmls)
  if (book.regulations.length > 1) {
    return book.regulations
      .map((r) => ({ title: r.title, nodes: normalizeParsed(r.nodes), warnings: r.warnings, score: titleSimilarity(r.title, regTitle) }))
      .sort((a, b) => b.score - a.score)
  }
  const { nodes, warnings } = parseRegulation(xmls.flatMap(extractHwpxBlocks))
  return [{ title: book.regulations[0]?.title || regTitle, nodes: normalizeParsed(nodes), warnings, score: 1 }]
}
