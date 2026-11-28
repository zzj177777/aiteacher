import base64
import io
import json
import os
import re
import unittest
from unittest.mock import patch

from backend import digital_human as dh, speech_pronunciation as pronunciation, speech_providers as sp


class SpeechPronunciationTests(unittest.TestCase):
    def test_reviewed_dictionary_has_one_numbered_syllable_per_character(self):
        entries = pronunciation.MATH_PRONUNCIATIONS + pronunciation.COUNTING_PRONUNCIATIONS
        self.assertEqual(len({word for word, _ in entries}), len(entries))
        for word, pinyin in entries:
            with self.subTest(word=word):
                self.assertTrue(1 < len(word) <= 9)
                self.assertEqual(len(pinyin.split()), len(word))
                self.assertTrue(all(re.fullmatch(r'[a-z]+[1-5]', syllable) for syllable in pinyin.split()))

    def test_math_terms_are_forced_without_single_character_replacements(self):
        text = '重要：这个重特征值的代数重数为二，有二重根。再看行列式和行向量。'
        rules = pronunciation.pronunciation_rules(text)
        self.assertIn('重特征值/(chong2)(te4)(zheng1)(zhi2)', rules)
        self.assertIn('代数重数/(dai4)(shu4)(chong2)(shu4)', rules)
        self.assertIn('二重根/(er4)(chong2)(gen1)', rules)
        self.assertIn('行列式/(hang2)(lie4)(shi4)', rules)
        self.assertTrue(all(len(rule.split('/')[0]) > 1 for rule in rules))
        self.assertEqual(pronunciation.pronunciation_rules('重要的数字，需要重新计算。'), [])

    def test_counting_context_and_ambiguous_noun_phrases(self):
        rule = '数个数/(shu3)(ge4)(shu4)'
        for text in ('数个数。', '我们先数个数。', '请数个数。', '让我们一起数个数。'):
            self.assertIn(rule, pronunciation.pronunciation_rules(text))
        for text in ('有数个数值。', '选出数个数。', '这数个数相等。', '数个数字。',
                     '请数个数，再给出数个数。', '参数数量。', '权重数值。', '执行空间。'):
            with self.subTest(text=text):
                self.assertEqual(pronunciation.pronunciation_rules(text), [])
        self.assertIn('数数/(shu3)(shu4)', pronunciation.pronunciation_rules('我们一起数数。'))

    def test_transport_adds_correct_dictionary_and_keeps_text_and_timing(self):
        text = '我们先数个数，再看重特征值。'
        audio = b'fixture-audio' * 30
        words = [{'word': '重特征值', 'startTime': .2, 'endTime': 1.4}]
        with patch.dict(os.environ, {'DOUBAO_TTS_API_KEY': 'fixture-key'}):
            for voice_id, info in sp.VOICES.items():
                if info['provider'] != 'doubao':
                    continue
                legacy = info.get('model') == 'doubao-seed-tts-2.0'
                for timed in (False, True):
                    items = ([{'code': 0, 'data': base64.b64encode(audio).decode(), 'sentence': {'words': words}},
                              {'code': 20000000}] if legacy else
                             [{'event': 'audio', 'audio': base64.b64encode(audio).decode()},
                              {'event': 'alignment', 'words': words},
                              {'event': 'final', 'is_final': True, 'reason': 'TTS_STREAM_FINAL_REASON_CLOSED'}])
                    response = io.BytesIO(b'\n'.join(json.dumps(item).encode() for item in items))
                    with self.subTest(voice=voice_id, timed=timed), patch.object(sp, 'urlopen', return_value=response) as call:
                        result = sp.doubao_synthesize(text, sp.resolve_voice(voice_id), with_timestamps=timed)
                    body = json.loads(call.call_args.args[0].data)
                    if legacy:
                        self.assertNotIn('pronunciation_dictionary', body)
                        self.assertEqual(body['req_params']['text'], text)
                        rules = json.loads(body['req_params']['additions'])['pronunciation_dict']['tone']
                    else:
                        self.assertEqual(body['text'], text)
                        rules = body['pronunciation_dictionary']['tone']
                    self.assertEqual(rules, pronunciation.pronunciation_rules(text))
                    if timed:
                        self.assertEqual(result, {'audio': audio, 'words': [{'text': '重特征值', 'start': .2, 'end': 1.4}]})
                    else:
                        self.assertEqual(result, audio)

    def test_updated_readings_invalidate_audio_and_timing_caches(self):
        text = '纠音缓存测试：重特征值。'
        with patch.dict(os.environ, {'DOUBAO_TTS_API_KEY': 'fixture-key'}):
            for timed in (False, True):
                synthesize = dh.synthesize_timed if timed else dh.synthesize
                old = {'audio': b'old-audio', 'words': []} if timed else b'old-audio'
                new = {'audio': b'new-audio', 'words': []} if timed else b'new-audio'
                with patch.object(dh, 'doubao_synthesize', side_effect=[old, new]) as call:
                    self.assertEqual(synthesize(text, 'doubao-silang'), old)
                    self.assertEqual(synthesize(text, 'doubao-silang'), old)
                    with patch.object(pronunciation, 'MATH_PRONUNCIATIONS', ()):
                        self.assertEqual(synthesize(text, 'doubao-silang'), new)
                        self.assertEqual(synthesize(text, 'doubao-silang'), new)
                    self.assertEqual(synthesize(text, 'doubao-silang'), old)
                    self.assertEqual(call.call_count, 2)


if __name__ == '__main__':
    unittest.main()
