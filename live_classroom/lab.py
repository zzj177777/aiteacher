"""Compatibility imports for old lesson readers."""
from backend.teaching_tools.labs import CalculationMismatch, extract
from backend.teaching_tools import catalog


def bind_lab(candidate, board):
    grant=catalog.select(['bind_lab'],services={'board':lambda: board})
    return grant.run('bind_lab',dict(kind=candidate.kind,values=candidate.values))
