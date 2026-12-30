"""Reusable, server-graded short questions. No evaluation of user-supplied code."""
from datetime import datetime, timezone
from fractions import Fraction
from random import SystemRandom
from uuid import uuid4

from . import evidence, knowledge_graph, math_engine

rng = SystemRandom()


def exercise(point, n, m, transfer=False):
    """Return question, exact numeric answer, method and dimension. n,m are distinct integers > 1."""
    if transfer:
        challenges = {
            'determinant': (f'一个 {n} 阶方阵中有两行完全相同，它的行列式值是多少？',0,'交换这两行，值既不变又要变号。'),
            'determinantTriangular': (f'某三阶行列式经历一次行交换和若干次倍加后成为上三角形，对角元是 1、{n}、{m}，原值是多少？',-n*m,'先用对角元连乘，再还原一次换行的符号。'),
            'cofactor': (f'三阶行列式第一行是 (0,{n},0)，第二行 (1,0,0)，第三行 (0,0,{m})。沿第一行展开得到多少？',-n*m,'只有第二项非零，其余子式前带负号。'),
            'cramer': (f'满足克拉默法则的方程组中，第一未知量为 −{m}，系数行列式为 {n}，替换第一列后的行列式是多少？',-m*n,'由解的比值公式反求分子。'),
            'matrixShape': (f'A 为 {n} 行 {m} 列，AᵀA 的阶数是多少？',m,'转置后有 m 行，乘积的行列数都等于 A 的列数。'),
            'elimination': (f'用 x+y={m} 消去 {n}x+2y=1 的 x，保持第二式 y 项在左，右端是多少？',1-n*m,'第二式两边同时减去第一式的对应倍数。'),
            'elementaryMatrices': (f'初等矩阵 E 将第一行乘 {m}，E 的逆矩阵左上角是多少？',Fraction(1,m),'逆操作要乘原倍数的倒数。'),
            'inverse': (f'A 的逆矩阵是对角元为 {n}、{m} 的对角矩阵，求 A 的行列式。',Fraction(1,n*m),'互逆矩阵的行列式互为倒数。'),
            'adjugateInverse': (f'若 A 的行列式为 {n}，逆矩阵左上角为 −{m}，伴随矩阵左上角是多少？',-n*m,'伴随矩阵等于行列式乘以逆矩阵。'),
            'span': (f'向量 ({n},1)、(1,{m}) 的线性组合，系数依次为 2、−1，第二分量是多少？',2-m,'每个分量都按相同的系数线性组合。'),
            'independence': (f'一组 {n} 个向量线性无关，把其中一个向量的 {m} 倍添加到末尾，新向量组的秩是多少？',n,'新向量已在原来的张成空间中。'),
            'independenceTest': (f'要使列向量 (1,{n})、({m},x) 线性相关，x 应等于多少？',n*m,'两列成比例时第二分量也满足相同倍数。'),
            'basis': (f'{n+m} 维空间中已有 {n} 个线性无关的向量，补成一组基还需几个？',m,'比较已有向量数与空间维数。'),
            'basisCoordinates': (f'在基 (1,0)、(1,1) 下坐标为 ({n},{m})，原向量第一分量是多少？',n+m,'把坐标看作两基向量的组合系数。'),
            'rank': (f'矩阵有 {n+m} 列，列空间维数为 {m}，零空间维数是多少？',n,'定义域的维数等于秩加零度。'),
            'inner': (f'向量 (1,{n}) 与 (x,{m}) 正交，求 x。',-n*m,'令对应分量乘积之和为零。'),
            'systemModel': (f'增广矩阵有 {n} 行、{m+1} 列，仅有一列常数，未知数有几个？',m,'去掉常数列后每列代表一个未知量。'),
            'systems': (f'总数为 {m+n} 的两类物品，单价分别为 2、1，总价为 {2*n+m}，第一类有几件？',n,'总价减去总数就是第一类物品多出的价钱。'),
            'rankConsistency': (f'方程组有 {n} 个未知数且解唯一，其增广矩阵的秩是多少？',n,'两秩相等且等于未知数个数时解唯一。'),
            'parametric': (f'有 {m} 个自由变量和 {n} 个主元变量的相容方程组一共有几个未知数？',n+m,'每个未知量要么是自由变量，要么是主元变量。'),
            'homogeneous': (f'齐次方程组有 {n+m} 个未知量，基础解系含 {m} 个向量，系数矩阵的秩是多少？',n,'由解空间维数反推秩。'),
            'nonhomogeneous': (f'同一非齐次方程组的两个解首项分别为 {n} 和 {m}。前者减后者给出齐次解，其首项是多少？',n-m,'相减时右端相消。'),
            'systemVerify': (f'代入 (x,y)=({n},{m}) 后，x+y=b 的残差（左减右）为 1，求 b。',n+m-1,'由左侧代入值减去残差反求右端。'),
            'transform': (f'A 与 B 相似，已知 det(A)={n}，求 det(B)。',n,'相似变换前后的两个变换矩阵互逆，行列式抵消。'),
            'eigen': (f'Av={n}v 且 v 非零，矩阵 A+{m}I 对应 v 的特征值是多少？',n+m,'把新矩阵作用在原特征向量上。'),
            'eigenspace': (f'{n+m} 阶矩阵的一个特征子空间维数为 {m}，对应 A−λI 的秩是多少？',n,'该特征子空间就是齐次方程的解空间。'),
            'multiplicity': (f'特征值的代数重数为 {n}，其几何重数最大是多少？',n,'几何重数不超过代数重数。'),
            'diagonal': (f'{n+m} 阶可对角化矩阵只有两个特征值，其中一个特征子空间的维数为 {m}，另一个维数是多少？',n,'可对角化时各特征子空间维数之和等于阶数。'),
            'matrixPower': (f'Av=−{n}v 且 v 非零，A³v 是 v 的几倍？',-n**3,'重复作用三次，负号仍保留。'),
            'form': (f'实对称矩阵的非对角元为 −{n}，对应二元二次型的交叉项系数是多少？',-2*n,'两个对称位置共同贡献交叉项。'),
            'congruence': (f'在二次型 {n}xy 中令 x={m}u，y=2v，求 uv 的系数。',2*n*m,'分别代入两个变量并合并系数。'),
            'gram': (f'用 (0,1) 对 ({n},{m}) 进行正交化，去掉投影后向量长度为多少？',n,'去掉沿纵轴的分量后计算长度。'),
            'spectral': (f'正交对角化后的对角元为 {n} 和 −{m}，原矩阵的行列式是多少？',-n*m,'正交相似保持行列式不变。'),
            'canonical': (f'将 (x−{n}y)²+{m}y² 展开，y² 的系数是多少？',n*n+m,'平方项中的 y² 系数也要计入。'),
            'quadraticForm': (f'正定矩阵 A 的阶数为 {n}，−A 有几个负特征值？',n,'整体乘以负一会改变所有特征值的符号。'),
            'principalMinors': (f'二阶实对称矩阵两行分别为 (1,{n})、({n},k)，若矩阵正定，整数 k 最小是多少？',n*n+1,'二阶顺序主子式须严格大于零。'),
            'coordinates': (f'点 ({n},−{m}) 关于横轴对称，所得点的纵坐标是多少？',m,'关于横轴对称时纵坐标变号。'),
            'square': (f'使 x²−{2*n}x+c 成为完全平方式，c 是多少？',n*n,'把一次项系数的一半平方。'),
            'equation': (f'方程 (x+{n})²={m*m} 的较小根是多少？',-n-m,'开平方得到两种符号，取较小的一支。'),
            'definition': (f'y=(k−{n})x²+x+{m} 恰好为一次函数，k 是多少？',n,'令二次项系数为零。'),
            'parabola': (f'抛物线 y=ax² 过点 (−{n},−{n*n*m})，求 a。',-m,'坐标满足函数式，负横坐标平方为正。'),
            'properties': (f'y=−{m}(x−{n})²+1 取得最大值时 x 是多少？',n,'开口向下，在顶点处取得最大值。'),
            'convert': (f'抛物线 y=x²+{2*n}x+{m} 的对称轴横坐标是多少？',-n,'配方后令括号内为零。'),
            'determine': (f'y=ax²+{n} 过点 (2,{n+4*m})，求 a。',m,'先扣除纵截距，再除以横坐标的平方。'),
            'sign': (f'抛物线开口向上，对称轴 x={n}，一次项系数为正填 1，为负填 −1。',-1,'用对称轴公式结合二次项系数的符号。'),
            'extrema': (f'在 [0,{n}] 上，y=−(x−{n+m})² 的最大值是多少？',-m*m,'顶点在区间右侧，比较离顶点最近的端点。'),
            'model': (f'正方形边长为 {n}，边长增加 {m} 后，面积增加了多少？',(n+m)**2-n*n,'计算新旧面积之差。'),
            'determinantProperties': (f'交换两行，再将新第一行乘 {m}，得到行列式值 {n*m}。原值是多少？', -n, '倒推时先除以行倍数，再变号。'),
            'determinant2x2': (f'向量 ({n},1) 和 (1,{m}) 张成的平行四边形面积是多少？', n*m-1, '面积等于两向量组成的行列式的绝对值。'),
            'vieta': (f'两实根的和是 {n}，积是 −{m}，求两根的平方和。', n*n+2*m, '平方和等于和的平方减去两倍积。'),
            'vertex': (f'抛物线过 ({n},0) 和 ({m},0)，求对称轴的横坐标。', Fraction(n+m,2), '同高两点关于对称轴对称。'),
            'matrix': (f'单价为 {n} 和 1 的商品分别买 {m} 件和 2 件，价格行向量乘数量列向量得多少？',n*m+2,'逐项相乘再相加。'),
            'zeros': (f'抛物线的对称轴为 x={n}，一个零点为 {n+m}，另一个零点是多少？',n-m,'两个零点的平均数是对称轴的横坐标。'),
            'characteristic': (f'二阶矩阵的迹为 {m+n}，已知一个特征值为 {m}，另一个是多少？',n,'特征值按代数重数求和等于迹。'),
        }
        return (*challenges[point], 'transfer')
    entry = {
        'determinant': (f'{n} 阶方阵的行列式展开式中，每个乘积含几个矩阵元素？', n, '每行每列各取一个元素。'),
        'determinant2x2': (f'二阶行列式的两行是 ({n},−1)、({m},2)，求值。', 2*n+m,'主对角线积减副对角线积，注意减负得正。'),
        'determinantProperties': (f'行列式的值为 {n}，将一行的 {m} 倍加到另一行，再交换这两行，结果是多少？',-n,'倍加不改变值，交换两行变号。'),
        'determinantTriangular': (f'行列式的三行是 (1,1,0)、({m},{n+m},0)、(0,1,{m})，用消元法求值。', n*m,'第二行减去第一行的倍数，再消去第三行第二项，主对角线连乘。'),
        'cofactor': (f'二阶行列式的两行是 (1,{n})、({m},2)，求第一行第二列的代数余子式。',-m,'划掉第一行第二列，再乘奇数次幂的负号。'),
        'cramer': (f'用克拉默法则，系数行列式为 {m}，替换第一列后为 {n*m}，求第一个未知量。', n,'替换后的行列式除以原行列式。'),
        'matrixShape': (f'{n} 行 {m} 列矩阵转置后有几行？',m,'转置交换行和列。'),
        'matrix': (f'行向量 ({n},2) 乘列向量 (3,{m})ᵀ 的结果是多少？',3*n+2*m,'对应分量相乘再求和。'),
        'elimination': (f'第一行 (1,2)，第二行 ({n},{m})。用第一行消去第二行首项后，第二项是多少？',m-2*n,'第二行减去首项倍的第一行。'),
        'elementaryMatrices': (f'将单位阵的第一行乘 {n} 得 E。若 A 的左上角为 {m}，EA 的左上角是多少？',n*m,'左乘初等矩阵相当于对 A 做对应行变换。'),
        'inverse': (f'对角矩阵的对角元依次为 {n}、{m}。逆矩阵第一行第一列是多少？',Fraction(1,n),'用行变换将第一行除以首个对角元。'),
        'adjugateInverse': (f'方阵的行列式为 {n}，伴随矩阵左上角为 {m}，逆矩阵左上角是多少？',Fraction(m,n),'伴随矩阵除以行列式。'),
        'span': (f'({n},{m}) 写成标准基的线性组合，第二个基向量的系数是多少？',m,'标准基的系数对应向量各分量。'),
        'independence': (f'在 {n} 维空间中，线性无关的向量最多有几个？',n,'一组基的向量个数等于维数。'),
        'independenceTest': (f'两个列向量 (1,{n}) 和 ({m},{m*n}) 组成的矩阵的秩是多少？',1,'第二列是第一列的倍数，第一列非零。'),
        'basis': (f'一个基含 {n} 个向量，该空间的维数是多少？',n,'维数等于基中向量的个数。'),
        'basisCoordinates': (f'在基 (1,0)、(1,1) 下，向量 ({n},{m}) 的第一个坐标是多少？',n-m,'先由第二分量确定第二个系数，再回代。'),
        'rank': (f'矩阵有 {n+m} 列，零空间维数为 {n}，矩阵的秩是多少？',m,'秩与零空间维数之和等于列数。'),
        'inner': (f'向量 ({n},1) 与 (2,−{m}) 的内积是多少？',2*n-m,'对应分量相乘再相加。'),
        'systemModel': (f'{n} 个方程含 {m} 个未知数，增广矩阵有几列？',m+1,'系数矩阵后面再加一列常数。'),
        'systems': (f'方程组 x+y={n+m}，x−y={n-m}，求 x。',n,'两式相加消去 y。'),
        'rankConsistency': (f'系数矩阵的秩为 {n}，增广矩阵的秩为 {n+1}。方程组有几个解？',0,'两秩不相等时无解。'),
        'parametric': (f'相容方程组有 {n+m} 个未知数，秩为 {n}，自由变量有几个？',m,'未知数个数减去主元个数。'),
        'homogeneous': (f'齐次方程组有 {n+m} 个未知量、{m} 个主元，基础解系有几个向量？',n,'每个自由变量对应一个基础解向量。'),
        'nonhomogeneous': (f'非齐次方程组的一特解首项为 {n}，对应齐次方程组的一解首项为 {m}。两解相加后首项是多少？',n+m,'特解与齐次解相加仍是原方程组的解。'),
        'systemVerify': (f'将 ({n},{m}) 代入 2x+y=1，左边减右边是多少？',2*n+m-1,'代入后逐行检查残差是否为零。'),
        'transform': (f'矩阵 A 的迹为 {n}。矩阵 B 与 A 相似，B 的迹是多少？',n,'相似变换保持迹不变。'),
        'eigen': (f'非零向量 v 满足 Av={n}v，对应的特征值是多少？',n,'特征值是特征向量的伸缩倍数。'),
        'characteristic': (f'特征多项式为 (x−{n})(x+{m})，求负特征值。',-m,'令特征多项式为零，选择负根。'),
        'eigenspace': (f'对于 {n+m} 阶矩阵，A−λI 的秩为 {m}，λ 对应的特征子空间维数是多少？',n,'求 A−λI 的零空间维数。'),
        'multiplicity': (f'特征多项式为 (x−1)^{n}(x+2)^{m}，特征值 1 的代数重数是多少？',n,'看对应因式的幂次。'),
        'diagonal': (f'{n} 阶实矩阵有 {n} 个不同实特征值，可取多少个线性无关的特征向量？',n,'不同特征值的特征向量线性无关。'),
        'matrixPower': (f'非零 v 满足 Av={n}v，A²v 是 v 的几倍？',n*n,'对同一个特征向量连续作用两次。'),
        'form': (f'二次型 x²+{2*n}xy+{m}y² 的对称矩阵中第一行第二列是多少？',n,'交叉项系数平分到两个对称位置。'),
        'congruence': (f'二次型 {n}x² 中令 x={m}u，变换后 u² 的系数是多少？',n*m*m,'系数要乘变量缩放倍数的平方。'),
        'gram': (f'对 (1,0)、({n},{m}) 依次做 Gram–Schmidt 正交化，第二个向量减去投影后、归一化前的第二分量是多少？',m,'去掉沿第一坐标轴的投影。'),
        'spectral': (f'实对称矩阵特征值为 {n}、−{m}，正交对角化后两个对角元之和是多少？',n-m,'对角元就是特征值。'),
        'canonical': (f'配方 x²+{2*n}xy+{m}y² 后，除完全平方外的 y² 系数是多少？',m-n*n,'补上平方项，再减去同一项。'),
        'quadraticForm': (f'正定二次型有 {n} 个变量，对应矩阵有几个正特征值？',n,'实对称正定矩阵的特征值全为正。'),
        'principalMinors': (f'对称矩阵两行分别为 ({n},1)、(1,{m})，求二阶顺序主子式。',n*m-1,'二阶顺序主子式就是整个二阶行列式。'),
        'coordinates': (f'点 ({n},−{m}) 的纵坐标是多少？',-m,'有序数对的第二个分量是纵坐标。'),
        'square': (f'x²+{2*n}x+{m} 配方后完全平方项外的常数是多少？',m-n*n,'补上一次项系数一半的平方，再减去它。'),
        'equation': (f'方程 (x−{n})(x+{m})=0，求正根。',n,'令两个因式分别为零。'),
        'definition': (f'二次函数 y={n}x²−{m}x+1 的二次项系数是多少？',n,'找出乘在平方项前的系数。'),
        'parabola': (f'函数 y=−{n}x² 在 x={m} 处的函数值是多少？',-n*m*m,'先平方，再乘负系数。'),
        'vertex': (f'抛物线 y=(x−{n})²+{m} 的对称轴横坐标是多少？',n,'令括号内为零，得到顶点横坐标。'),
        'properties': (f'在全体实数上，y={n}(x−1)²−{m} 的最小值是多少？',-m,'平方项非负且可以为零。'),
        'convert': (f'将 y=x²−{2*n}x+{m} 化为顶点式，顶点的纵坐标是多少？',m-n*n,'配方后读出平方项外的常数。'),
        'determine': (f'抛物线 y=ax² 经过 ({n},{m*n*n})，求 a。',m,'把已知点的坐标代入解析式。'),
        'zeros': (f'抛物线 y=(x−{n})(x+{m}) 与横轴的交点中，负的横坐标是多少？',-m,'令函数值为零，再选择负根。'),
        'vieta': (f'方程 x²−{n+m}x+{n*m}=0 的两根之积是多少？',n*m,'两根之积等于常数项系数除以二次项系数。'),
        'sign': (f'抛物线开口向下，与纵轴交于 (0,{n})，二次项系数与常数项的乘积为正填 1，为负填 −1。',-1,'开口向下表示二次项系数为负，纵截距为正。'),
        'extrema': (f'在 [{n},{n+m}] 上，y=(x−1)² 的最小值是多少？',(n-1)**2,'区间在对称轴右侧，取左端点。'),
        'model': (f'周长为 {4*n} 的矩形，面积最大时边长是多少？',n,'固定周长时，正方形面积最大。'),
    }[point]
    kind = 'concept' if point in ('definition','determinant','basis','eigen','matrixShape','coordinates') else (
        'rule' if point in ('sign','vieta','determinantProperties','rankConsistency','transform','multiplicity','quadraticForm') else
        'application' if point == 'model' else 'calculation')
    return (*entry, kind)


def ask(state, transfer=False, avoid=()):
    from .chat_classroom import message, current_node
    topic = state['study_target']
    point = topic['point_id']
    seen = {evidence.fingerprint(i['question']) for i in state['evidence']} | set(avoid)
    for _ in range(80):
        n, m = rng.sample(range(2, 51), 2)
        text, value, method, dimension = exercise(point, n, m, transfer)
        if evidence.fingerprint(text) not in seen:
            break
    else:
        raise ValueError('暂时没有新的变式，请换一个知识点。')
    q = dict(id=str(uuid4()), question=text, objective=topic['point_title'], topic=topic,
             node_id=(current_node(state) or {}).get('id'), numeric=True, dimension=dimension, asked_at=datetime.now(timezone.utc).isoformat(),
             rubric={'answer':str(value), 'method':method})
    state['active_agent'] = 'assessment'
    state['pending_question'] = q
    message(state,'assessment', text+'\n\n请独立填写一个整数、有限小数或分数。', status='local',question_id=q['id'])


def grade(state, answer):
    from .chat_classroom import message, current_node
    q = state['pending_question']
    try:
        value = math_engine.number(answer.replace('−','-'))
    except ValueError:
        raise ValueError('本题只核对数值，请输入整数、分数或有限小数。需要帮助可以点「看提示」。') from None
    correct = value == Fraction(q['rubric']['answer'])
    topic = q['topic']
    note = q['rubric']['method']
    reply = ('答对了。' if correct else '本次结果不符。') + note + ' 正确结果为 ' + q['rubric']['answer'] + '。'
    meta = evidence.metadata(state, q['objective'], q['question'], topic=topic,
                             question_id=q['id'], assisted=q.get('assisted',False), asked_at=q.get('asked_at'))
    meta['dimension'] = q['dimension']
    item = dict(id=str(uuid4()),node_id=q['node_id'],question=q['question'],answer=answer,
                verdict='correct' if correct else 'incorrect',source='exact_numeric',
                hint_used=bool(q.get('assisted')),observation='数值核验通过' if correct else '数值不符，尚需确认解题过程。',**meta)
    state['evidence'].append(item)
    state['job'] = None
    state['pending_question'] = None
    if current_node(state):
        current_node(state)['delivered'] = True
    message(state,'assessment',reply,status='local')
    if not correct:
        state['active_agent'] = 'lecturer'
        resource = state.get('study_brief',{}).get('resource')
        resource = resource or knowledge_graph.load(topic['graph_id'])['points'][topic['point_id']]
        message(state,'lecturer','先核对这一步。'+resource['concept']+'\n\n易错点：'+resource['mistake']+
                '\n\n你第一步是怎么做的？可以告诉我思路，或换一道新题检验。',status='local')
    if q.get('exam_retry'):
        if correct:
            from .exam_learning import ask as next_probe
            next_probe(state)
        else:
            ask(state,True)
            state['pending_question']['exam_retry']=True
    return {'graded':True}


def teach(state):
    from .chat_classroom import message, current_node
    topic = state['study_target']
    resource = state.get('study_brief',{}).get('resource')
    extra = {}
    if resource:
        extra['kind']='resource'
        extra['visuals']=resource.get('visuals',[])
    resource = resource or knowledge_graph.load(topic['graph_id'])['points'][topic['point_id']]
    message(state,'lecturer','**'+resource['title']+'**\n\n'+resource['concept']+
            '\n\n**例题**\n\n'+resource['practice']+'\n\n'+resource['answer']+
            '\n\n**易错点**\n\n'+resource['mistake'],status='local',**extra)
    if current_node(state):
        current_node(state)['delivered'] = True


def handle(state, kind, payload):
    from .chat_classroom import message, event
    q = state.get('pending_question')
    if state['completed'] or (state.get('job') or {}).get('status')=='pending':
        raise ValueError('请等待当前任务结束或重新开始。')
    if kind=='chat_message' and q and q.get('numeric'):
        if payload.get('recipient','auto') in ('planner','lecturer'):
            return None
        answer = payload.get('text')
        if not isinstance(answer,str) or not answer.strip() or len(answer)>100:
            raise ValueError('请填写数值答案。')
        message(state,'student',answer.strip())
        return grade(state,answer.strip())
    if kind=='study_hint' and q and q.get('numeric'):
        q['assisted'] = True
        message(state,'lecturer',q['rubric']['method'],status='local')
        return {'assisted':True}
    if q:
        raise ValueError('请先完成当前题目。')
    if kind=='study_probe':
        return event(state,'chat_message',{'recipient':'assessment',
                     'text':'请按本节目标和教学资料出一道新的诊断题。自评仅是线索，先确认薄弱点，不复用原题。'})
    if not state['study_target'].get('point_id'):
        raise ValueError('请先选择对应的图谱节点。')
    state['job'] = None
    if kind=='study_lesson':
        teach(state)
    elif kind in ('study_variant','study_transfer'):
        ask(state,kind=='study_transfer')
    else:
        raise ValueError('不支持此操作。')
    return {'ready':True}
