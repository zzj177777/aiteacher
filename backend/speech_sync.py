"""Validated semantic board/lecture links, then audio-clock driven presentation."""
from .prompt_store import text as prompt_text
import base64
from collections import OrderedDict
import hashlib
import json
import logging
import threading
import time

from fastapi import HTTPException
from pydantic import BaseModel, Field

from . import usage
from .tutor import call_tool

_maps = OrderedDict()
_lock = threading.Lock()


class UnitRange(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(gt=0)


class SyncSpeechRequest(BaseModel):
    voice_id: str | None = Field(default=None, max_length=80)
    synchronized: bool = False
    units: list[UnitRange] | None = Field(default=None, max_length=300)


def checked_units(board, ranges):
    if not ranges: raise HTTPException(422, '缺少需要同步的板书块。')
    encoded = board.encode('utf-16-le')
    result = []; previous = 0
    try:
        for item in ranges:
            start, end = item.start * 2, item.end * 2
            if start < previous or end <= start or end > len(encoded): raise ValueError()
            if encoded[previous:start].decode('utf-16-le').strip(): raise ValueError()
            text = encoded[start:end].decode('utf-16-le')
            if not text.strip(): raise ValueError()
            result.append(text); previous = end
        if encoded[previous:].decode('utf-16-le').strip(): raise ValueError()
    except (ValueError, UnicodeError):
        raise HTTPException(422, '板书块位置与已保存的内容不一致，请刷新后重听。') from None
    return result


def validate_groups(raw, narration, count):
    if not isinstance(raw, list) or not raw: raise ValueError('missing_groups')
    result = []; next_unit = 0; previous = -1
    for index, group in enumerate(raw):
        if not isinstance(group, dict): raise ValueError('invalid_group')
        first, last, quote = group.get('first_unit'), group.get('last_unit'), group.get('start_quote')
        if type(first) is not int or type(last) is not int or first != next_unit or not first <= last < count:
            raise ValueError('invalid_board_range')
        if index == 0:
            if quote != '': raise ValueError('first_quote_must_be_empty')
            position = 0
        else:
            if not isinstance(quote, str) or not quote.strip(): raise ValueError('missing_quote')
            position = narration.find(quote)
            if position <= previous or narration.find(quote, position + 1) != -1: raise ValueError('ambiguous_or_reordered_quote')
        result.append({'first_unit': first, 'last_unit': last, 'start': position})
        next_unit = last + 1; previous = position
    if next_unit != count: raise ValueError('uncovered_board_units')
    for index, group in enumerate(result):
        group['text'] = narration[group['start']:result[index+1]['start'] if index+1 < len(result) else len(narration)]
        if not group['text'].strip(): raise ValueError('empty_speech_segment')
    return result


def align(units, narration):
    if len(units) == 1:
        return validate_groups([{'first_unit': 0, 'last_unit': 0, 'start_quote': ''}], narration, 1)
    fields = {'first_unit': {'type': 'integer', 'minimum': 0}, 'last_unit': {'type': 'integer', 'minimum': 0},
              'start_quote': {'type': 'string'}}
    tool = {'type': 'function', 'function': {'name': 'align_board_speech',
        'description': '把现有讲稿的连续片段关联到按顺序排列的板书块，不改写讲稿。',
        'parameters': {'type': 'object', 'additionalProperties': False, 'properties': {
            'groups': {'type': 'array', 'minItems': 1, 'items': {'type': 'object', 'additionalProperties': False,
                'properties': fields, 'required': list(fields)}}}, 'required': ['groups']}}}
    feedback = None
    for attempt in range(2):
        result = call_tool(
            prompt_text('speech_sync_align_1'),
            {'board_units': [{'index': i, 'text': text} for i, text in enumerate(units)],
             'narration': narration, 'validation_feedback': feedback}, [tool], max_tokens=1600, timeout=18)
        try:
            if result.get('tool') != 'align_board_speech': raise ValueError('wrong_tool')
            return validate_groups(result.get('arguments', {}).get('groups'), narration, len(units))
        except ValueError as exc:
            feedback = str(exc)
    raise ValueError('alignment_validation_failed')


def sync_response(board, narration, ranges, chunk, voice_id, session_id):
    from .digital_human import speech_chunks, synthesize_timed
    units = checked_units(board, ranges)
    key = hashlib.sha256(json.dumps([units, narration], ensure_ascii=False).encode()).hexdigest()
    with _lock:
        cached = _maps.get(key)
        if cached and cached['expires'] > time.monotonic(): _maps.move_to_end(key)
        else: cached = None
    if cached is None:
        try:
            with usage.scope(session_id=session_id, agent='speech_alignment'):
                groups = align(units, narration)
            cached = {'groups': groups, 'aligned': True, 'expires': time.monotonic()+3600}
        except Exception as exc:
            logging.getLogger(__name__).warning('speech_alignment_unavailable type=%s', type(exc).__name__)
            cached = {'groups': [{'text': narration, 'first_unit': None, 'last_unit': None}],
                      'aligned': False, 'expires': time.monotonic()+30}
        with _lock:
            _maps[key] = cached
            while len(_maps) > 128: _maps.popitem(last=False)
    segments = [dict(group, text=part) for group in cached['groups'] for part in speech_chunks(group['text'])]
    if chunk >= len(segments): raise HTTPException(422, '该同步语音分段不存在。')
    segment = segments[chunk]
    packet = synthesize_timed(segment['text'], voice_id)
    words = packet['words']
    return {'audio': base64.b64encode(packet['audio']).decode('ascii'), 'chunks': len(segments),
            'aligned': cached['aligned'], 'precision': 'timestamps' if words else 'segment',
            'cue': {'first_unit': segment['first_unit'], 'last_unit': segment['last_unit'],
                    'start': min((word['start'] for word in words), default=0),
                    'end': max((word['end'] for word in words), default=None)} if cached['aligned'] else None}
