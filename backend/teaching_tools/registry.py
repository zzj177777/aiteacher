"""Trusted registrations, per-turn grants, JSON contracts and deterministic suggestions."""
from dataclasses import dataclass
from typing import Callable
from copy import deepcopy
from inspect import isawaitable
from types import MappingProxyType
import math
import re


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict
    handler: Callable
    renderer: str = ''
    service: str = ''
    # (priority, pattern, reason). Lower priority numbers win.
    rules: tuple = ()


class Registry:
    def __init__(self):
        self._tools = {}

    def register(self, tool):
        if not re.fullmatch(r'[\w-]{1,64}',tool.name) or tool.name in self._tools:
            raise ValueError('工具名无效或重复')
        if not callable(tool.handler) or tool.parameters.get('type')!='object':
            raise ValueError('需要执行函数和对象参数定义')
        for _, pattern, _ in tool.rules:
            re.compile(pattern)
        self._tools[tool.name] = tool

    def select(self, names, *, services=None):
        """A model cannot extend the caller's allowlist or supply a service."""
        services = dict(services or {})
        tools = {}
        for name in names:
            tool = self._tools[name]
            if not tool.service or callable(services.get(tool.service)):
                tools[name] = tool
        return Granted(tools, services)

    def visual_names(self):
        return tuple(k for k,v in self._tools.items() if v.renderer)


class Granted:
    def __init__(self, tools, services):
        self.tools = MappingProxyType(tools)
        self._services = services

    def definitions(self):
        return [dict(type='function',function=dict(name=t.name,description=t.description,
                    parameters=deepcopy(t.parameters))) for t in self.tools.values()]

    def suggest(self, *texts):
        rules = sorted((priority,t.name,pattern,why) for t in self.tools.values()
                       for priority,pattern,why in t.rules)
        for text in texts:
            for _,name,pattern,why in rules:
                if text and re.search(pattern,text,re.I):
                    return dict(suggestion=name,reason=why)
        return {}

    def _invoke(self, name, args):
        t = self.tools.get(name) if isinstance(name,str) else None
        if not t:
            raise ValueError('未授权的教学工具')
        schema = t.parameters
        if (not isinstance(args,dict) or set(args)-schema['properties'].keys()
                or not set(schema.get('required',())).issubset(args)):
            raise ValueError('工具参数缺失或包含未知字段')
        # Detailed domain validation belongs to the registered handler.
        for k, value in args.items():
            field = schema['properties'][k]
            kind = field.get('type')
            if (kind=='string' and (not isinstance(value,str) or not value.strip()
                    or len(value)>field.get('maxLength',6000))
                    or kind=='array' and (not isinstance(value,list)
                    or not field.get('minItems',0)<=len(value)<=field.get('maxItems',100))
                    or kind=='integer' and type(value) is not int
                    or kind=='number' and type(value) not in (int,float)
                    or kind=='boolean' and type(value) is not bool
                    or kind=='object' and not isinstance(value,dict)
                    or type(value) is float and not math.isfinite(value)
                    or kind in ('integer','number') and not field.get('minimum',-math.inf)<=value<=field.get('maximum',math.inf)
                    or 'enum' in field and value not in field['enum']):
                raise ValueError('教学工具参数无效')
        return t.handler(dict(args),self._services.get(t.service))

    def run(self, name, args):
        result = self._invoke(name,args)
        if isawaitable(result):
            if hasattr(result,'close'):
                result.close()
            raise TypeError('异步工具请使用 await call()')
        return result

    async def call(self, name, args):
        result = self._invoke(name,args)
        return await result if isawaitable(result) else result


def parameters(properties, required=()):
    return dict(type='object',properties=properties,required=list(required),additionalProperties=False)
