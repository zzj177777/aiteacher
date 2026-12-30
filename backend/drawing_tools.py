"""Legacy lecturer API. New agents may use backend.teaching_tools directly."""
from .teaching_tools.lesson import (
    TOOLS, engines, schema, validate, guidance, experiment_reference,
    prepare, public_text, matrix_steps,
)
