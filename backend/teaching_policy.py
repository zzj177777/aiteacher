"""Shared prompt sections are read from source files for every new generation."""
from .prompt_store import text as prompt_text

def lecturer_core():return prompt_text('lecturer_core')
def boundary():return prompt_text('teaching_policy_module_1')
def board_presentation():return prompt_text('teaching_policy_module_2')
