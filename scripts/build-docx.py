#!/usr/bin/env python3
"""2차 보고서 HTML → Word(.docx). pandoc + 직접 정의한 스타일 템플릿.
   python3 scripts/build-docx.py   (npm run report:docx)
Google Drive에 올리면 Google 문서로 변환된다. 서식은 Google 문서 기본값에 가깝게 맞췄다:
A4, 여백 2.54cm, Noto Sans KR 11pt, 줄 간격 1.15, 검정 글자."""
import re, subprocess, tempfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MID = ROOT / 'database-project/02_midterm'
REPORT = MID / 'report'
FONT = 'Noto Sans KR'
MONO = 'Roboto Mono'
MARGIN = 1440                    # 2.54cm (twip)
TEXT_WIDTH = 11906 - 2 * MARGIN  # A4 폭에서 좌우 여백을 뺀 본문 폭
BORDER = '999999'
HEADER_FILL = 'F2F2F2'

def fonts(face: str) -> str:
    return f'<w:rFonts w:ascii="{face}" w:eastAsia="{FONT}" w:hAnsi="{face}" w:cs="{face}"/>'

def pstyle(sid: str, name: str, ppr: str, rpr: str, based: str = 'Normal', extra: str = '') -> str:
    # 스키마 순서: name → basedOn → next → link → uiPriority → qFormat → pPr → rPr
    return (f'<w:style w:type="paragraph" w:customStyle="1" w:styleId="{sid}"><w:name w:val="{name}"/><w:basedOn w:val="{based}"/>{extra}'
            f'<w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>')

def put(styles: str, sid: str, xml: str) -> str:
    pat = re.compile(rf'<w:style [^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', re.S)
    return pat.sub(lambda _: xml, styles, count=1) if pat.search(styles) else styles.replace('</w:styles>', xml + '</w:styles>')

def reference_docx(work: Path) -> Path:
    ref = work / 'ref.docx'
    ref.write_bytes(subprocess.run(['pandoc', '--print-default-data-file', 'reference.docx'], check=True, capture_output=True).stdout)
    src = work / 'ref'
    with zipfile.ZipFile(ref) as z: z.extractall(src)
    s = (src / 'word/styles.xml').read_text('utf8')
    # 기본값: Noto Sans KR 11pt, 줄 간격 1.15, 한국어
    s = re.sub(r'<w:rPrDefault>.*?</w:rPrDefault>', f'<w:rPrDefault><w:rPr>{fonts(FONT)}<w:sz w:val="22"/><w:szCs w:val="22"/>'
               '<w:lang w:val="ko-KR" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>', s, flags=re.S)
    s = re.sub(r'<w:pPrDefault>.*?</w:pPrDefault>', '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>', s, flags=re.S)
    s = re.sub(r'<w:rFonts [^>]*Theme="[^>]*/>', fonts(FONT), s)      # 테마 글꼴 참조 제거
    s = re.sub(r'<w:color w:val="[0-9A-Fa-f]+"\s*/>', '<w:color w:val="000000"/>', s)   # 모든 스타일 글자색 검정
    black = '<w:color w:val="000000"/>'
    body = '<w:spacing w:before="0" w:after="120" w:line="276" w:lineRule="auto"/>'
    s = put(s, 'BodyText', pstyle('BodyText', 'Body Text', body, ''))
    s = put(s, 'FirstParagraph', pstyle('FirstParagraph', 'First Paragraph', body, '', 'BodyText'))
    s = put(s, 'Compact', pstyle('Compact', 'Compact', '<w:spacing w:before="0" w:after="40" w:line="276" w:lineRule="auto"/>', '', 'BodyText'))
    # 제목의 '다음 문단과 함께'는 끈다: Google 문서에서 그림·코드 블록과 묶여 쪽 아래가 크게 비는 문제가 있었다
    heading = lambda lvl, before, after, size: (f'<w:spacing w:before="{before}" w:after="{after}"/><w:outlineLvl w:val="{lvl}"/>',
                                                f'{fonts(FONT)}<w:b/><w:bCs/>{black}<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>')
    for lvl, (before, after, size) in enumerate([(0, 120, 40), (360, 120, 28), (240, 80, 24)]):
        ppr, rpr = heading(lvl, before, after, size)
        s = put(s, f'Heading{lvl + 1}', pstyle(f'Heading{lvl + 1}', f'heading {lvl + 1}', ppr, rpr, extra='<w:next w:val="BodyText"/>'))
    cap = f'<w:sz w:val="18"/><w:szCs w:val="18"/>{black}'
    s = put(s, 'Caption', pstyle('Caption', 'caption', '<w:spacing w:before="60" w:after="200"/>', cap, 'BodyText'))
    s = put(s, 'ImageCaption', pstyle('ImageCaption', 'Image Caption', '<w:spacing w:before="60" w:after="200"/>', cap, 'Caption'))
    s = put(s, 'TableCaption', pstyle('TableCaption', 'Table Caption', '<w:spacing w:before="60" w:after="60"/>', cap, 'Caption'))
    s = put(s, 'Figure', pstyle('Figure', 'Figure', '<w:jc w:val="center"/>', ''))
    s = put(s, 'CaptionedFigure', pstyle('CaptionedFigure', 'Captioned Figure', '<w:spacing w:before="120" w:after="0"/><w:jc w:val="center"/>', '', 'Figure'))
    s = put(s, 'SourceCode', pstyle('SourceCode', 'Source Code',
            '<w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/><w:wordWrap w:val="off"/><w:spacing w:before="0" w:after="120" w:line="240" w:lineRule="auto"/>',
            f'{fonts(MONO)}<w:sz w:val="17"/><w:szCs w:val="17"/>'))
    s = put(s, 'VerbatimChar', f'<w:style w:type="character" w:customStyle="1" w:styleId="VerbatimChar"><w:name w:val="Verbatim Char"/>'
            f'<w:rPr>{fonts(MONO)}<w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>')
    (src / 'word/styles.xml').write_text(s, 'utf8')
    doc = (src / 'word/document.xml').read_text('utf8')
    doc = re.sub(r'<w:pgSz[^>]*/>', '<w:pgSz w:w="11906" w:h="16838"/>', doc)
    doc = re.sub(r'<w:pgMar[^>]*/>', f'<w:pgMar w:top="{MARGIN}" w:right="{MARGIN}" w:bottom="{MARGIN}" w:left="{MARGIN}" w:header="720" w:footer="720" w:gutter="0"/>', doc)
    (src / 'word/document.xml').write_text(doc, 'utf8')
    out = work / 'reference.docx'
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(src.rglob('*')):
            if f.is_file(): z.write(f, f.relative_to(src).as_posix())
    return out

def prepare(html: str) -> str:
    html = re.sub(r'<link rel="stylesheet"[^>]*>|<title>.*?</title>', '', html)       # <title>은 문서 제목으로 중복 출력됨
    html = re.sub(r'<h2><span>([0-9A-Z]+)</span>', r'<h2>\1. ', html)                  # 별첨 절 기호
    html = re.sub(r'<div class="kicker">(.*?)</div>', r'<p>\1</p>', html)
    # 그림 크기: 본문 폭 16cm 기준
    html = html.replace('src="../../docs/erd/midterm-erd-portrait.png"', 'width="70%" src="../../docs/erd/midterm-erd-portrait.png"')
    html = html.replace('class="wide" src="../../docs/erd/midterm-erd.png"', 'width="100%" src="../../docs/erd/midterm-erd.png"')
    html = html.replace('src="../screenshots/02-detail-dongjak-top.png"', 'width="50%" src="../screenshots/02-detail-dongjak-top.png"')
    html = re.sub(r'(<img )(src="\.\./screenshots/[^"]+")', r'\1width="55%" \2', html)  # 별첨의 전체 화면 캡처
    html = html.replace('<section id=', '<div style="page-break-before: always"></div><section id=')
    # pandoc이 코드 블록으로 읽도록 <pre><code>로 바꾼다(아니면 본문 문단이 됨)
    html = re.sub(r'<pre[^>]*>(.*?)</pre>', r'<pre><code>\1</code></pre>', html, flags=re.S)
    return html

def html_table_widths(html: str) -> list[list[tuple[float | None, str]]]:
    """HTML 표마다 머리글 셀의 width:%와 text-align을 읽는다."""
    out = []
    for t in re.findall(r'<table.*?</table>', html, flags=re.S):
        first = re.search(r'<tr>(.*?)</tr>', t, flags=re.S)
        cells = re.findall(r'<t[hd]([^>]*)>', first.group(1)) if first else []
        out.append([(float(m.group(1)) if (m := re.search(r'width:\s*([0-9.]+)%', c)) else None,
                     a.group(1) if (a := re.search(r'text-align:\s*(left|center|right)', c)) else 'left') for c in cells])
    return out

def fix_tables(docx: Path, widths: list[list[float | None]]):
    """Google 문서 변환에서도 유지되도록 표마다 폭·테두리·머리글 음영·글자 크기를 직접 지정한다."""
    with zipfile.ZipFile(docx) as z:
        items = {n: z.read(n) for n in z.namelist()}
    doc = items['word/document.xml'].decode('utf8')
    border = '<w:tblBorders>' + ''.join(f'<w:{e} w:val="single" w:sz="4" w:space="0" w:color="{BORDER}"/>' for e in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) + '</w:tblBorders>'
    tables = iter(widths)
    def one(m: re.Match) -> str:
        t = m.group(0)
        n = len(re.findall(r'<w:gridCol ', t))
        cols_spec = (next(tables, []) + [(None, 'left')] * n)[:n]
        spec = [w for w, _ in cols_spec]
        aligns = [a for _, a in cols_spec]
        known = sum(w for w in spec if w); free = [i for i, w in enumerate(spec) if not w]
        rest = max(0.0, 100 - known) / len(free) if free else 0
        pct = [w if w else rest for w in spec]
        scale = 100 / sum(pct) if sum(pct) else 1
        cols = [round(TEXT_WIDTH * p * scale / 100) for p in pct]
        t = re.sub(r'<w:tblGrid>.*?</w:tblGrid>', '<w:tblGrid>' + ''.join(f'<w:gridCol w:w="{c}"/>' for c in cols) + '</w:tblGrid>', t, flags=re.S)
        def tblpr(p: re.Match) -> str:   # 스키마 순서: tblStyle → tblW → jc → tblBorders → tblLayout → tblCellMar → tblLook
            b = p.group(1)
            style = re.search(r'<w:tblStyle [^>]*/>', b); jc = re.search(r'<w:jc [^>]*/>', b); look = re.search(r'<w:tblLook [^>]*/>', b)
            return ('<w:tblPr>' + (style.group(0) if style else '') + f'<w:tblW w:type="dxa" w:w="{TEXT_WIDTH}"/>' + (jc.group(0) if jc else '')
                    + border + '<w:tblLayout w:type="fixed"/>'
                    + '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>'
                    + (look.group(0) if look else '') + '</w:tblPr>')
        t = re.sub(r'<w:tblPr>(.*?)</w:tblPr>', tblpr, t, count=1, flags=re.S)
        for r in re.findall(r'<w:tr>.*?</w:tr>', t, flags=re.S):
            header = '<w:tblHeader' in r
            k = iter(range(10 ** 6))
            def cell(_):
                i = next(k); w = cols[i] if i < len(cols) else cols[-1]
                return f'<w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>' + (f'<w:shd w:val="clear" w:color="auto" w:fill="{HEADER_FILL}"/>' if header else '') + '</w:tcPr>'
            new = re.sub(r'<w:tcPr ?/>', cell, r)
            new = re.sub(r'<w:r>(?!<w:rPr>)', '<w:r><w:rPr></w:rPr>', new)
            def rpr(mm: re.Match) -> str:   # 런 속성 순서: rStyle → rFonts → b → … → sz → szCs → … → lang
                b = mm.group(1)
                pick = lambda tag: ''.join(re.findall(rf'<w:{tag}\b[^>]*/>', b))
                rest = re.sub(r'<w:(rStyle|rFonts|b|sz|szCs|lang)\b[^>]*/>', '', b)
                return ('<w:rPr>' + pick('rStyle') + pick('rFonts') + ('<w:b/>' if header else pick('b')) + rest
                        + '<w:sz w:val="19"/><w:szCs w:val="19"/>' + pick('lang') + '</w:rPr>')
            new = re.sub(r'<w:rPr>(.*?)</w:rPr>', rpr, new)
            # 셀 문단: 간격을 좁히고 열 정렬을 적용(pPr 순서: pStyle → spacing → jc)
            cells = re.findall(r'<w:tc>.*?</w:tc>', new, flags=re.S)
            for i, c in enumerate(cells):
                jc = {'center': 'center', 'right': 'right'}.get(aligns[i] if i < len(aligns) else 'left', '')
                c2 = c.replace('<w:pStyle w:val="Compact" /></w:pPr>', '<w:pStyle w:val="Compact" /><w:spacing w:before="0" w:after="0" w:line="264" w:lineRule="auto"/>'
                               + (f'<w:jc w:val="{jc}"/>' if jc else '') + '</w:pPr>')
                new = new.replace(c, c2, 1)
            t = t.replace(r, new, 1)
        return t
    doc = re.sub(r'<w:tbl>.*?</w:tbl>', one, doc, flags=re.S)
    # (제목의 '다음 문단과 함께'는 쓰지 않는다. Google 문서에서 큰 블록이 통째로 밀려 쪽 수가 늘었다)
    # 표 바로 뒤 본문이 표 테두리에 붙지 않도록 6pt 간격 문단을 둔다
    doc = doc.replace('</w:tbl>', '</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>')
    items['word/document.xml'] = doc.encode('utf8')
    ct = items['[Content_Types].xml'].decode('utf8')
    for ext, mime in [('png', 'image/png'), ('jpeg', 'image/jpeg'), ('jpg', 'image/jpeg')]:
        if any(n.lower().endswith('.' + ext) for n in items) and f'Extension="{ext}"' not in ct:
            ct = re.sub(r'(<Types[^>]*>)', rf'\1<Default Extension="{ext}" ContentType="{mime}"/>', ct, count=1)
    items['[Content_Types].xml'] = ct.encode('utf8')
    with zipfile.ZipFile(docx, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, data in items.items():
            if not n.endswith('/'): z.writestr(n, data)   # 폴더 항목 제외(클라우드 공동 편집 호환)

def convert(name: str, out: str, ref: Path):
    html = prepare((REPORT / f'{name}.html').read_text('utf8'))
    tmp = REPORT / f'.{name}.docx.html'
    tmp.write_text(html, 'utf8')
    try:
        subprocess.run(['pandoc', str(tmp), '-f', 'html', '-t', 'docx', '--reference-doc', str(ref), '--resource-path', str(REPORT),
                        '-o', str(MID / out)], check=True)
    finally:
        tmp.unlink()
    fix_tables(MID / out, html_table_widths(html))
    print('생성:', MID / out)

if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as d:
        ref = reference_docx(Path(d))
        convert('report', '청약의사결정노트_2차_중간보고서.docx', ref)
        convert('appendix', '청약의사결정노트_2차_중간보고서_별첨.docx', ref)
