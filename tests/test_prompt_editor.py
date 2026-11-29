"""Source edits, hot model input, optimistic conflicts and recovery, in isolated files."""
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from backend import prompt_store as prompts, teacher_styles, chat_classroom as chat


class PromptEditorTests(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory()
        self.root=Path(self.temporary.name).resolve()
        self.source=self.root/'source';self.mirror=self.root/'mirror'
        for directory in (self.source,self.mirror):shutil.copytree(prompts.BASE,directory)
        self.environment=patch.dict(os.environ,{
            'AITEACHER_PROMPT_SOURCE_DIR':str(self.source),
            'AITEACHER_PROMPT_MIRROR_DIR':str(self.mirror),
            'AITEACHER_PROMPT_HISTORY_DIR':str(self.root/'history')})
        self.environment.start()
        self.addCleanup(self.temporary.cleanup);self.addCleanup(self.environment.stop)

    def test_catalog_and_whitespace_are_preserved(self):
        catalog=prompts.catalog()
        self.assertEqual(len(catalog['prompts']),40)
        for item in catalog['prompts']:
            self.assertEqual(prompts.text(item['id']),(self.source/item['file']).read_text('utf-8'))
        original=prompts.detail('lecturer_core');new='\n  保留原始空白\n\n'
        saved=prompts.save('lecturer_core',new,original['revision'])
        self.assertEqual(prompts.text('lecturer_core'),new)
        self.assertEqual((self.mirror/'lecturer_core.txt').read_text('utf-8'),new)
        self.assertEqual(saved['source_path'],str(self.source/'lecturer_core.txt'))

    def test_saved_prompt_reaches_next_real_agent_input_without_module_reload(self):
        original=prompts.detail('lecturer_core');marker='调试新要求：先用生活例子解释。'
        prompts.save('lecturer_core',original['content']+'\n'+marker,original['revision'])
        result={'tool':'submit_lecturer_result','arguments':{
            'message':'讲解','covered':'概念','next_suggestion':'等待','visuals':[],
            'assessment_request':{'objective':'目标','covered':'概念','prerequisites':'未知','reason':'检验'}}}
        with patch.object(chat,'call_tool',return_value=result) as model:
            chat.specialist(chat.new_state(),'lecturer','学习概念')
        self.assertIn(marker,model.call_args.args[0])

    def test_builtin_style_hot_reload_and_inflight_job_snapshot(self):
        before=teacher_styles.get('framework')
        state=chat.new_state();chat.event(state,'chat_message',{'text':'讲解','recipient':'lecturer'})
        original=prompts.detail('teacher_framework')
        prompts.save('teacher_framework',original['content']+'\n新教学风格',original['revision'])
        after=teacher_styles.get('framework')
        self.assertNotEqual(before['prompt_hash'],after['prompt_hash'])
        self.assertEqual(teacher_styles.turn_definition(state)['prompt'],before['prompt'])
        next_state=chat.new_state();chat.event(next_state,'chat_message',{'text':'再讲解','recipient':'lecturer'})
        self.assertEqual(teacher_styles.turn_definition(next_state)['prompt'],after['prompt'])

    def test_restore_conflict_and_no_change(self):
        original=prompts.detail('lecturer_core')
        self.assertFalse(prompts.save('lecturer_core',original['content'],original['revision'])['changed'])
        saved=prompts.save('lecturer_core',original['content']+'\n新要求',original['revision'])
        with self.assertRaises(prompts.PromptError) as error:
            prompts.save('lecturer_core','其他窗口',original['revision'])
        self.assertEqual(error.exception.status,409)
        restored=prompts.restore('lecturer_core',saved['history'][0]['id'],saved['revision'])
        self.assertEqual(restored['content'],original['content'])
        self.assertEqual(len(restored['history']),2)
        self.assertEqual((self.mirror/'lecturer_core.txt').read_text('utf-8'),original['content'])

    def test_mirror_failure_rolls_back_source_and_does_not_claim_saved(self):
        original=prompts.detail('lecturer_core');write=prompts.atomic_write
        def fail(path,data):
            if path.parent==self.mirror:raise PermissionError('locked')
            return write(path,data)
        with patch.object(prompts,'atomic_write',side_effect=fail):
            with self.assertRaises(prompts.PromptError) as error:
                prompts.save('lecturer_core','新内容',original['revision'])
        self.assertEqual(error.exception.status,500)
        self.assertEqual(prompts.detail('lecturer_core')['content'],original['content'])
        self.assertEqual(prompts.history('lecturer_core'),[])

    def test_invalid_content_and_paths_cannot_write(self):
        original=prompts.detail('lecturer_core')
        for content in ('  ','x\0y','x'*(prompts.MAX_CHARACTERS+1)):
            with self.assertRaises(prompts.PromptError):prompts.save('lecturer_core',content,original['revision'])
        for identifier in ('../tutor.py','missing'):
            with self.assertRaises(prompts.PromptError):prompts.detail(identifier)
        with self.assertRaises(prompts.PromptError):prompts.restore('lecturer_core','../backup',original['revision'])
        self.assertEqual(prompts.text('lecturer_core'),original['content'])


if __name__=='__main__':unittest.main()
