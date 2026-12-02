"""生成离线单文件与静态预览目录。只依赖 Python 标准库。"""
from pathlib import Path
import shutil
ROOT = Path(__file__).resolve().parents[1]
html = (ROOT / 'index.html').read_text(encoding='utf-8')
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + (ROOT / 'style.css').read_text(encoding='utf-8') + '\n</style>')
js_files = ['renderer.js', 'audio.js', 'discoveries.js', 'script.js']
for name in js_files:
    html = html.replace(f'<script src="{name}" defer></script>', '')
script = '\n;\n'.join((ROOT / name).read_text(encoding='utf-8').replace('</script>', '<\\/script>') for name in js_files)
html = html.replace('</body>', '<script>\n' + script + '\n</script>\n</body>')
standalone = ROOT / 'POP-P3.html'
standalone.write_text(html, encoding='utf-8')
preview = ROOT / 'dist'
preview.mkdir(exist_ok=True)
(preview / 'index.html').write_text(html, encoding='utf-8')
for filename in ['README.md']:
    if (ROOT / filename).exists():
        shutil.copy2(ROOT / filename, preview / filename)
print(f'Created {standalone.name}: {standalone.stat().st_size:,} bytes')
