"""Take a verified SQLite backup before upgrading a single-instance classroom."""
from datetime import datetime, timezone
from pathlib import Path
import os
import sqlite3

ROOT = Path(__file__).resolve().parents[1]


def backup(source, target):
    if not source.is_file():
        return
    target.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    if target.exists():
        raise FileExistsError(target)
    original = sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True)
    copy = sqlite3.connect(target)
    try:
        original.backup(copy)
        if copy.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
            raise RuntimeError('备份校验失败')
    finally:
        original.close()
        copy.close()
    print('已校验',target)


if __name__=='__main__':
    stamp=datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-%f')
    data=ROOT/'data'
    directory=data/'backups'/stamp
    for variable,name in [('AITEACHER_DB','classroom.sqlite3'),('AITEACHER_USAGE_DB','model_usage.sqlite3'),
                          ('AITEACHER_MODEL_DEBUG_DB','model_debug.sqlite3'),('AITEACHER_PLAIN_LANGUAGE_DB','plain_language.sqlite3')]:
        backup(Path(os.getenv(variable) or data/name),directory/name)
