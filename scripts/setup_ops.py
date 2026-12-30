"""Create a local console credential once. Never print its contents."""
import os
from pathlib import Path
import secrets

if __name__ == '__main__':
    path=Path(__file__).resolve().parents[1]/'data'/'ops-access.txt'
    path.parent.mkdir(exist_ok=True)
    try:
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    except FileExistsError:
        print('已存在，保留原密钥。')
    else:
        with os.fdopen(fd,'w') as output:
            output.write(secrets.token_urlsafe(36)+'\n')
    print(path)
