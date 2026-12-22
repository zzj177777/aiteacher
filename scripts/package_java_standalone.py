"""Package the explicit browser build only. Never walk the project or copy a profile."""
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / 'dist' / 'java-coach-standalone'
ZIP = ROOT / 'dist' / 'Java-Coach-Standalone.zip'


def package():
    files = {name: (BUILD / name).read_bytes() for name in ('index.html','manifest.json','worker.js')}
    manifest = json.loads(files['manifest.json'])
    if set(manifest['host_permissions']) != {'https://leetcode.cn/*', 'https://api.deepseek.com/*'}:
        raise ValueError('Check standalone host permissions')
    names = re.findall(r'"\./(assets/index-[\w-]+\.(?:js|css))"',files['index.html'].decode())
    if len(names) != 2:
        raise ValueError('Expected the JS and CSS entry files')
    for name in names:
        files[name] = (BUILD / name).read_bytes()
    forbidden = rb'127\.0\.0\.1|localhost|/api/java-coach|/java-practice|coachKey|sk-[a-zA-Z0-9_-]{16,}|/Users/'
    if any(re.search(forbidden,content) for content in files.values()):
        raise ValueError('Unexpected paired client or private data in standalone build')
    files['使用说明.txt'] = (ROOT / 'docs/JAVA_COACH_STANDALONE.txt').read_bytes()
    licenses = ['react','react-dom','scheduler','lucide-react']
    files['LICENSES.txt'] = '\n\n'.join(
        name+'\n'+(ROOT / 'node_modules' / name / 'LICENSE').read_text(encoding='utf-8')
        for name in licenses).encode()
    with ZipFile(ZIP,'w',ZIP_DEFLATED) as out:
        for name,content in files.items():
            out.writestr(name,content)
    with ZipFile(ZIP) as archive:
        if archive.testzip():
            raise ValueError('Invalid standalone zip file')
    print(ZIP)


if __name__ == '__main__':
    package()
