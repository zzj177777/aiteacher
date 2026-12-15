"""Local developer-only prompt editing; never accept an arbitrary filesystem path."""
import ipaddress
import os

from fastapi import APIRouter,Depends,HTTPException,Request
from pydantic import BaseModel,Field
from . import prompt_store

router=APIRouter(prefix='/api/prompt-editor',tags=['prompt-debug'])


def local_editor(request:Request):
    if os.getenv('AITEACHER_DISABLE_ADMIN')=='1':
        raise HTTPException(403,'当前服务未启用管理工具。')
    try:local=ipaddress.ip_address(request.client.host).is_loopback if request.client else False
    except ValueError:local=False
    if not local or request.url.hostname not in ('127.0.0.1','localhost','::1'):
        raise HTTPException(403,'提示词调试仅允许本机访问。')
    origin=request.headers.get('origin')
    if origin and origin!=str(request.base_url).rstrip('/'):
        raise HTTPException(403,'不接受其他网站提交的提示词修改。')
    if request.method not in ('GET','HEAD') and request.headers.get('x-prompt-editor')!='1':
        raise HTTPException(403,'请通过本机提示词调试页面保存。')


class EditPrompt(BaseModel):
    model_config={'extra':'forbid'}
    content:str=Field(min_length=1,max_length=prompt_store.MAX_CHARACTERS)
    expected_revision:str=Field(pattern='^[0-9a-f]{64}$')
    note:str=Field(default='',max_length=160)


class RestorePrompt(BaseModel):
    model_config={'extra':'forbid'}
    history_id:str=Field(pattern='^[0-9a-f]{32}$')
    expected_revision:str=Field(pattern='^[0-9a-f]{64}$')


def invoke(function,*args):
    try:return function(*args)
    except prompt_store.PromptError as error:raise HTTPException(error.status,str(error)) from None
    except OSError:raise HTTPException(500,'无法访问提示词文件，请检查目录与写入权限。') from None


@router.get('',dependencies=[Depends(local_editor)])
def catalog():return invoke(prompt_store.catalog)


@router.get('/{identifier}',dependencies=[Depends(local_editor)])
def detail(identifier:str):return invoke(prompt_store.detail,identifier)


@router.put('/{identifier}',dependencies=[Depends(local_editor)])
def save(identifier:str,body:EditPrompt):return invoke(prompt_store.save,identifier,body.content,body.expected_revision,body.note)


@router.post('/{identifier}/restore',dependencies=[Depends(local_editor)])
def restore(identifier:str,body:RestorePrompt):return invoke(prompt_store.restore,identifier,body.history_id,body.expected_revision)
