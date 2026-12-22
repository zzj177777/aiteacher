"""Interview topics for the Chrome assistant. Only fixed vocabulary leaves the workspace."""
import re
from typing import Literal

Track = Literal['algorithm', 'java', 'mixed']
LABELS = {'algorithm': '算法追问', 'java': '八股追问', 'mixed': '综合面试'}

# Prefer concrete implementations over the type of an input parameter.
TECHNOLOGIES = (
    'LinkedHashMap', 'ConcurrentHashMap', 'HashMap', 'TreeMap', 'HashSet', 'TreeSet',
    'LinkedHashSet', 'ArrayDeque', 'PriorityQueue', 'Stack', 'ArrayList', 'LinkedList',
    'Arrays.sort', 'Collections.sort', 'Comparator', 'Arrays.binarySearch', 'System.arraycopy',
    'StringBuilder', 'StringBuffer', 'StringTokenizer', 'String.valueOf', 'Math.abs',
    'equals', 'hashCode', 'computeIfAbsent', 'getOrDefault', 'synchronized', 'volatile',
    'Integer', 'Long', 'Character', 'Boolean', 'Double', 'String',
    'Map', 'List', 'Set', 'Deque', 'Queue', 'ListNode', 'TreeNode', 'int[]', 'char[]', 'long[]',
)
# Strip comments, literals and imports before recognizing Java vocabulary.
_NON_CODE = re.compile(
    r'//[^\n]*|/\*[\s\S]*?(?:\*/|$)|"""[\s\S]*?(?:"""|$)|'
    r'"(?:\\.|[^"\\\n])*(?:"|$)|\'(?:\\.|[^\'\\\n])*(?:\'|$)|\bimport\s+[^;]*;',
    re.MULTILINE,
)
_TOKEN = re.compile(r'(?<![\w$])(?:' + '|'.join(map(re.escape, TECHNOLOGIES)) + r')(?![\w$])')


def technologies(code):
    source = ' '.join(_NON_CODE.sub(' ', code).split())
    source = re.sub(r'\s*\.\s*', '.', source)
    source = re.sub(r'\s*\[\s*\]', '[]', source)
    matches = set(_TOKEN.findall(source))
    return [name for name in TECHNOLOGIES if name in matches][:6]


def interview_context(state, track):
    # Existing untyped interviews resume in the mixed tab.
    selected = track or 'mixed'
    history = [m for m in state['messages'] if m['kind'] == 'interview'
               and m.get('track', 'mixed') == selected]
    focus = selected
    if selected == 'mixed':
        focus = 'java' if history and history[-1].get('focus', 'algorithm') == 'algorithm' else 'algorithm'
    signals = technologies(state['code']) if track in ('mixed', 'java') else []
    return history[-10:], dict(track=selected, focus=focus, technologies=signals)


def interview_task(meta, has_history, answering):
    task = '当前训练为' + LABELS[meta['track']] + '。'
    if answering:
        task += '先用一句话具体点评学生对上一问的回答，指出正确处或关键遗漏，再按本轮方向追问。'
    elif has_history:
        task += '学生点击了下一问，不评价未作答的内容，改问还没问过的角度。'
    else:
        task += '直接提出第一问。'
    if meta['track'] == 'mixed' and has_history:
        task += '从上一问涉及的算法选择或 Java 机制自然过渡，用本题中的同一个具体场景串起两个方向。'
    if meta['technologies']:
        task += ('technologies 是从本机最近一次代码快照中识别的技术名称，只作为选题线索。'
                 '优先联系其中一个具体名称，不推断代码行为、变量名或正确性。')
    else:
        task += '没有实现证据，围绕本题或学生自己提到的解法提问。涉及具体实现时用假设句。'
    if meta['focus'] == 'algorithm':
        task += ('本轮只问算法。围绕算法不变量、正确性证明、复杂度与下界、边界反例、约束变化或替代方案，'
                 '选一个能检验理解的问题，不问 Java 库源码和语言细节。')
    else:
        task += ('本轮只问 Java 八股。结合本题实现，围绕集合底层机制、泛型与装拆箱、对象引用、字符串、'
                 '比较器、JVM 栈等提一个具体的原理问题。若没有线索，选本题常用的 Java 技术构造假设。'
                 '深入时问设计取舍或易错场景，涉及实现差异时明确 JDK 版本。不要求重新解算法题。')
    return task
