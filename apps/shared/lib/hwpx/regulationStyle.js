// Codex-Edu 규정집 한글(hwpx) 서식 — 한글 「스타일」(F6)로 넣어, 한글에서 「항」 스타일 하나만 고쳐도 모든 항이 바뀐다.
// 글꼴은 한글에 기본으로 들어 있는 한컴바탕(본문)·한컴 산뜻돋움(제목·표 머리·조 제목)만 쓴다(2026-11-30 견본 확정).
// 공용 템플릿 header.xml의 글꼴·글자 모양·문단 모양·스타일 목록만 이것으로 바꿔 끼운다 — 다른 앱(검·인정도서, 업무분장)은 그대로.
// 값 단위는 pt(HWPUNIT = pt × 100). 문단 여백은 한글이 저장하는 대로 HwpUnitChar 쪽은 그대로, 옛 단위(default)는 두 배.

const SERIF = 0 // 한컴바탕
const SANS = 1 // 한컴 산뜻돋움
const FONTS = ['한컴바탕', '한컴 산뜻돋움']

const CHARS = [] // [글꼴, pt, { bold, under, strike, color }]
const cp = (font, pt, o = {}) => { CHARS.push([font, pt, o]); return CHARS.length - 1 }
/** 글자 모양 ID */
export const RC = {
  base: cp(SERIF, 10),
  title: cp(SANS, 16, { bold: 1 }),
  hist: cp(SERIF, 9, { color: '#555555' }),
  chapter: cp(SANS, 12, { bold: 1 }),
  section: cp(SANS, 11, { bold: 1 }),
  body: cp(SERIF, 11),
  artTitle: cp(SANS, 11, { bold: 1 }),
  histTail: cp(SERIF, 9, { color: '#555555' }),
  th: cp(SANS, 9.5, { bold: 1 }),
  td: cp(SERIF, 9.5),
  cmp: cp(SERIF, 10),
  ins: cp(SERIF, 10, { bold: 1, under: 1 }),
  del: cp(SERIF, 10, { strike: 1 }),
  under: cp(SERIF, 10, { under: 1 }),
  cmpHead: cp(SANS, 10, { bold: 1 }),
  tdIns: cp(SERIF, 9.5, { bold: 1, under: 1 }),
  tdDel: cp(SERIF, 9.5, { strike: 1 }),
  tdUnder: cp(SERIF, 9.5, { under: 1 }),
}

const PARAS = [] // { align, left, hang(내어쓰기), prev, next, line(%), keep(다음 문단과 함께) }
const pp = (o) => { PARAS.push(o); return PARAS.length - 1 }
/** 문단 모양 ID */
export const RP = {
  base: pp({ align: 'JUSTIFY' }),
  title: pp({ align: 'CENTER', next: 12, keep: 1 }),
  hist: pp({ align: 'CENTER', next: 12 }),
  chapter: pp({ align: 'CENTER', prev: 12, next: 6, keep: 1 }),
  section: pp({ align: 'CENTER', prev: 6, next: 4, keep: 1 }),
  article: pp({ align: 'JUSTIFY', prev: 6 }),
  para: pp({ align: 'JUSTIFY', hang: 13, prev: 2 }),
  item: pp({ align: 'JUSTIFY', left: 11, hang: 15 }),
  sub: pp({ align: 'JUSTIFY', left: 22, hang: 20 }),
  addendum: pp({ align: 'CENTER', prev: 12, next: 4, keep: 1 }),
  th: pp({ align: 'CENTER', line: 130 }),
  td: pp({ align: 'CENTER', line: 130 }),
  tdLeft: pp({ align: 'LEFT', line: 130 }),
  cmp: pp({ align: 'JUSTIFY', line: 130 }),
  cmp1: pp({ align: 'JUSTIFY', line: 130, hang: 12 }),
  cmp2: pp({ align: 'JUSTIFY', line: 130, left: 10, hang: 14 }),
  cmp3: pp({ align: 'JUSTIFY', line: 130, left: 20, hang: 18 }),
  left: pp({ align: 'LEFT' }),
}

// [종류, 이름, 영문 이름, 문단 모양, 글자 모양]
const STYLE_LIST = [
  ['PARA', '바탕글', 'Normal', RP.base, RC.base],
  ['PARA', '규정 제목', 'Reg Title', RP.title, RC.title],
  ['PARA', '연혁', 'Reg History', RP.hist, RC.hist],
  ['PARA', '장', 'Chapter', RP.chapter, RC.chapter],
  ['PARA', '절', 'Section', RP.section, RC.section],
  ['PARA', '조', 'Article', RP.article, RC.body],
  ['PARA', '항', 'Paragraph', RP.para, RC.body],
  ['PARA', '호', 'Item', RP.item, RC.body],
  ['PARA', '목', 'Subitem', RP.sub, RC.body],
  ['PARA', '부칙', 'Addendum', RP.addendum, RC.section],
  ['PARA', '표 머리', 'Table Head', RP.th, RC.th],
  ['PARA', '표 본문', 'Table Body', RP.td, RC.td],
  ['PARA', '신구 본문', 'Compare Body', RP.cmp, RC.cmp],
  ['CHAR', '조 제목', 'Article Title', 0, RC.artTitle],
  ['CHAR', '연혁 꼬리', 'History Tail', 0, RC.histTail],
  ['CHAR', '고친 부분', 'Inserted', 0, RC.ins],
  ['CHAR', '지운 부분', 'Deleted', 0, RC.del],
  ['CHAR', '바뀐 부분', 'Changed', 0, RC.under],
]
/** 스타일 이름 → { id, para, char } */
export const RS = Object.fromEntries(STYLE_LIST.map(([, name, , p, c], id) => [name, { id, para: p, char: c }]))

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user']
const all = (v) => LANGS.map((k) => `${k}="${v}"`).join(' ')
const typeInfo = '<hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/>'

function fontfacesXml() {
  const one = (lang) => `<hh:fontface lang="${lang}" fontCnt="${FONTS.length}">`
    + FONTS.map((f, i) => `<hh:font id="${i}" face="${esc(f)}" type="TTF" isEmbedded="0">${typeInfo}</hh:font>`).join('')
    + '</hh:fontface>'
  return `<hh:fontfaces itemCnt="7">${['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'].map(one).join('')}</hh:fontfaces>`
}

const charPrXml = ([font, pt, o], id) => `<hh:charPr id="${id}" height="${Math.round(pt * 100)}" textColor="${o.color || '#000000'}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">`
  + `<hh:fontRef ${all(font)}/><hh:ratio ${all(100)}/><hh:spacing ${all(0)}/><hh:relSz ${all(100)}/><hh:offset ${all(0)}/>`
  + (o.bold ? '<hh:bold/>' : '')
  + `<hh:underline type="${o.under ? 'BOTTOM' : 'NONE'}" shape="SOLID" color="#000000"/><hh:strikeout shape="${o.strike ? 'SOLID' : 'NONE'}" color="#000000"/>`
  + '<hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/></hh:charPr>'

function marginXml(o, k) {
  const v = (n) => Math.round((n || 0) * 100 * k)
  // 내어쓰기: 첫 줄은 왼쪽 여백에서, 둘째 줄부터 hang만큼 들어간다(한글은 intent 음수로 저장)
  return `<hh:margin><hc:intent value="${-v(o.hang)}" unit="HWPUNIT"/><hc:left value="${v(o.left)}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/>`
    + `<hc:prev value="${v(o.prev)}" unit="HWPUNIT"/><hc:next value="${v(o.next)}" unit="HWPUNIT"/></hh:margin>`
    + `<hh:lineSpacing type="PERCENT" value="${o.line || 160}" unit="HWPUNIT"/>`
}

const paraPrXml = (o, id) => `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="AUTO">`
  + `<hh:align horizontal="${o.align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/>`
  + `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="${o.keep ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/>`
  + `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${marginXml(o, 1)}</hp:case><hp:default>${marginXml(o, 2)}</hp:default></hp:switch>`
  + '<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>'

const stylesXml = () => `<hh:styles itemCnt="${STYLE_LIST.length}">`
  + STYLE_LIST.map(([type, name, eng, p, c], i) => `<hh:style id="${i}" type="${type}" name="${esc(name)}" engName="${esc(eng)}" paraPrIDRef="${p}" charPrIDRef="${c}" nextStyleIDRef="${type === 'CHAR' ? 0 : i}" langID="1042" lockForm="0"/>`).join('')
  + '</hh:styles>'

/** 공용 템플릿 header.xml에서 글꼴·글자 모양·문단 모양·스타일만 규정집 서식으로 바꾼다 */
export function regulationHeaderXml(templateHeader) {
  const swap = (s, re, xml) => {
    if (!re.test(s)) throw new Error(`hwpx 템플릿에 ${re} 가 없습니다`)
    return s.replace(re, () => xml)
  }
  let h = templateHeader
  h = swap(h, /<hh:fontfaces[\s\S]*?<\/hh:fontfaces>/, fontfacesXml())
  h = swap(h, /<hh:charProperties[\s\S]*?<\/hh:charProperties>/, `<hh:charProperties itemCnt="${CHARS.length}">${CHARS.map(charPrXml).join('')}</hh:charProperties>`)
  h = swap(h, /<hh:paraProperties[\s\S]*?<\/hh:paraProperties>/, `<hh:paraProperties itemCnt="${PARAS.length}">${PARAS.map(paraPrXml).join('')}</hh:paraProperties>`)
  h = swap(h, /<hh:styles[\s\S]*?<\/hh:styles>/, stylesXml())
  return h
}

// ── 문단 만들기 ──
export const rrun = (charPr, text) => (text ? `<hp:run charPrIDRef="${charPr}"><hp:t>${esc(text)}</hp:t></hp:run>` : `<hp:run charPrIDRef="${charPr}"/>`)

/**
 * 스타일 문단. runs가 글자면 그 스타일의 글자 모양으로 쓴다.
 * @param {string} style 스타일 이름(RS)
 * @param {string|string[]} runs 글자 또는 rrun 결과들
 * @param {{ para?: number, pageBreak?: boolean }} [o] para: 스타일과 다른 문단 모양(예: 표 안 긴 글은 왼쪽 정렬)
 */
export function rpara(style, runs, { para, pageBreak = false } = {}) {
  const st = RS[style]
  if (!st) throw new Error(`없는 스타일: ${style}`)
  const r = Array.isArray(runs) ? runs.join('') : rrun(st.char, runs)
  return `<hp:p id="0" paraPrIDRef="${para ?? st.para}" styleIDRef="${st.id}" pageBreak="${pageBreak ? 1 : 0}" columnBreak="0" merged="0">${r || rrun(st.char, '')}</hp:p>`
}
