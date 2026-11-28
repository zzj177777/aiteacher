"""Phrase-level Chinese readings for TTS; never rewrite the lesson or subtitles.

Add reviewed (phrase, space-separated numbered pinyin) pairs here. Keep phrases
specific: a global reading for 重 or 数 would corrupt otherwise correct speech.
"""
import hashlib
import json
import re


MATH_PRONUNCIATIONS = (
    ('重特征值', 'chong2 te4 zheng1 zhi2'),
    ('重特征根', 'chong2 te4 zheng1 gen1'),
    ('代数重数', 'dai4 shu4 chong2 shu4'),
    ('几何重数', 'ji3 he2 chong2 shu4'),
    ('二重根', 'er4 chong2 gen1'),
    ('三重根', 'san1 chong2 gen1'),
    ('重根', 'chong2 gen1'),
    ('重数', 'chong2 shu4'),
    ('二重积分', 'er4 chong2 ji1 fen1'),
    ('三重积分', 'san1 chong2 ji1 fen1'),
    ('重积分', 'chong2 ji1 fen1'),
    ('行列式', 'hang2 lie4 shi4'),
    ('行向量', 'hang2 xiang4 liang4'),
    ('行空间', 'hang2 kong1 jian1'),
    ('行阶梯形', 'hang2 jie1 ti1 xing2'),
    ('行最简形', 'hang2 zui4 jian3 xing2'),
    ('数一数', 'shu3 yi1 shu3'),
)

# These short expressions can also occur inside noun phrases, e.g. 有数个数值.
# Only force a counting reading in a clear imperative/counting context. Since
# provider dictionaries apply to every occurrence, omit a conflicting entry if
# even one occurrence in this audio chunk is ambiguous.
COUNTING_PRONUNCIATIONS = (
    ('数个数', 'shu3 ge4 shu4'),
    ('数数', 'shu3 shu4'),
)
_COUNTING_PREFIX = re.compile(r'(?:^|[。！？!?；;，,：:\n]|请|先|再|来|一起|试着|开始|继续|接着|我们|你|大家|帮我)\s*$')
_NOUN_SUFFIX = re.compile(r'[值量字学列据]')
_NON_MATH_PREFIXES = {'重数': '权体载负净毛称比承举', '行空间': '执运进可航飞旅步银'}


def pronunciation_rules(text):
    """Return only applicable provider rules, longest phrases first."""
    entries = []
    for word, pinyin in MATH_PRONUNCIATIONS:
        matches = list(re.finditer(re.escape(word), text))
        blocked = _NON_MATH_PREFIXES.get(word, '')
        if matches and not any(match.start() and text[match.start() - 1] in blocked for match in matches):
            entries.append((word, pinyin))
    for word, pinyin in COUNTING_PRONUNCIATIONS:
        matches = list(re.finditer(re.escape(word), text))
        if matches and all(
            _COUNTING_PREFIX.search(text[:match.start()])
            and not _NOUN_SUFFIX.match(text[match.end():])
            for match in matches
        ):
            entries.append((word, pinyin))
    return [word + '/' + ''.join('(' + syllable + ')' for syllable in pinyin.split())
            for word, pinyin in sorted(entries, key=lambda entry: (-len(entry[0]), entry[0]))]


def pronunciation_cache_key(text):
    """Keep cached audio and word timings tied to the actual reading rules."""
    return hashlib.sha256(json.dumps(pronunciation_rules(text), ensure_ascii=False).encode('utf-8')).hexdigest()
