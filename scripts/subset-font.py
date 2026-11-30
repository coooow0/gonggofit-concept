"""Optional asset maintenance: requires fonttools[woff]. Build uses the saved subset."""
from pathlib import Path
from fontTools import subset

root = Path(__file__).resolve().parent.parent
text = ''.join(path.read_text() for path in (root / 'src').glob('*.js'))
# 화면에 보이는 글자는 src 밖에도 있다(예: 건너뛰기 링크). 새 한글 문구를 넣으면 이 스크립트를 다시 실행한다.
text += (root / 'index.template.html').read_text()
text += ''.join(chr(code) for code in range(32, 127))
options = subset.Options()
options.flavor = 'woff2'
options.hinting = False
font = subset.load_font(str(root / 'assets/PretendardVariable.woff2'), options)
subsetter = subset.Subsetter(options=options)
subsetter.populate(text=text)
subsetter.subset(font)
for record in font['name'].names:
    if record.nameID in (1, 2, 3, 4, 6, 16, 17):
        label = 'Regular' if record.nameID in (2, 17) else 'GonggofitUI' if record.nameID == 6 else 'Gonggofit UI'
        record.string = label.encode(record.getEncoding())
subset.save_font(font, str(root / 'assets/GonggofitUI.woff2'), options)
