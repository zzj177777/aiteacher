"""Optional password login for an existing library. Each device has a revocable session."""
import hashlib
import secrets
import sqlite3
import time
import unicodedata
from collections import deque
from datetime import datetime, timezone, timedelta

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field, SecretStr

from . import courses


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS learner_accounts(
        name TEXT PRIMARY KEY, library_id TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, verifier BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS learner_devices(
        token_hash TEXT PRIMARY KEY, library_id TEXT NOT NULL, expires TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS device_library ON learner_devices(library_id);
    """)


class Credentials(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    password: SecretStr = Field(min_length=10,max_length=128)

    def username(self):
        name = unicodedata.normalize('NFKC',self.name).strip().casefold()
        if not 2 <= len(name) <= 40 or not all(c.isalnum() or c in '._-' for c in name):
            raise HTTPException(422,'用户名请用 2 至 40 个字母、汉字、数字或 . _ - 。')
        return name

    def derive(self, salt):
        return hashlib.scrypt(self.password.get_secret_value().encode(),salt=salt,n=2**15,r=8,p=2,
                              maxmem=64*1024*1024,dklen=32)


def device(db, lid, name):
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc)+timedelta(days=30)
    db.execute('DELETE FROM learner_devices WHERE expires<=?',(courses.now(),))
    db.execute('INSERT INTO learner_devices VALUES(?,?,?)',
               (hashlib.sha256(token.encode()).hexdigest(),lid,expires.isoformat()))
    return dict(token=token,library_id=lid,username=name)


def register(app, connect, lock, token_value):
    requests = deque(maxlen=500)
    def throttle(request:Request):
        host = request.client.host if request.client else ''
        current = time.monotonic()
        with lock:
            while requests and requests[0][0] < current - 60:
                requests.popleft()
            if len(requests)>=500 or sum(h==host for _,h in requests)>=15:
                raise HTTPException(429,'尝试过于频繁，请稍后再试。')
            requests.append((current,host))

    @app.post('/api/learning-library/register', dependencies=[Depends(throttle)])
    def signup(body:Credentials,token=Depends(token_value)):
        name = body.username()
        salt = secrets.token_bytes(16)
        with lock,connect() as db:
            lid = courses.library(db,token)
        verifier = body.derive(salt)
        with lock,connect() as db:
            courses.library(db,token)
            try:
                db.execute('INSERT INTO learner_accounts VALUES(?,?,?,?)',(name,lid,salt,verifier))
            except sqlite3.IntegrityError:
                raise HTTPException(409,'该名称或当前学习空间已注册。') from None
            db.execute('UPDATE learning_libraries SET token_hash=? WHERE id=?',(secrets.token_hex(32),lid))
            return device(db,lid,name)

    @app.post('/api/learning-library/login', dependencies=[Depends(throttle)])
    def login(body:Credentials):
        name = body.username()
        with lock,connect() as db:
            row = db.execute('SELECT * FROM learner_accounts WHERE name=?',(name,)).fetchone()
        result = body.derive(row['salt'] if row else bytes(16))
        if not row or not secrets.compare_digest(row['verifier'],result):
            raise HTTPException(401,'用户名或密码不正确。')
        with lock,connect() as db:
            return device(db,row['library_id'],name)

    @app.post('/api/learning-library/logout')
    def logout(token=Depends(token_value)):
        with lock,connect() as db:
            db.execute('DELETE FROM learner_devices WHERE token_hash=?',(hashlib.sha256(token.encode()).hexdigest(),))
        return {'ok':True}
