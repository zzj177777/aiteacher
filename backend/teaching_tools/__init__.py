"""Shared teaching tools. Call select() with explicit permissions for each agent."""
from .registry import Registry, Tool, parameters
from . import actions, visuals, labs

catalog = Registry()
actions.install(catalog)
visuals.install(catalog)
labs.install(catalog)
