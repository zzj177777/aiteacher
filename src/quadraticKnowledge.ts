export const quadraticGraphPath = '/knowledge-graph/quadratic-function';

export const quadraticGroups = [
  {id: 'foundation', label: '先修与入门'},
  {id: 'graph', label: '图象与性质'},
  {id: 'method', label: '解析式与方程'},
  {id: 'application', label: '综合应用'},
] as const;

type Group = typeof quadraticGroups[number]['id'];

export type QuadraticPoint = {
  group: Group;
  title: string;
  subtitle: string;
  requires: readonly string[];
  concept: string;
  mistake: string;
  practice: string;
  answer: string;
};

export const quadraticPoints = {
  coordinates: {
    group: 'foundation', title: '坐标与描点', subtitle: '有序数对 · 图象',
    requires: [],
    concept: '选定 $x$，计算 $y$，把 $(x,y)$ 标在坐标系中。同一个函数的图象由所有满足关系的点组成。',
    mistake: '把横坐标与纵坐标互换，或把坐标轴的刻度当成相同的单位长度。',
    practice: '点 $(-2,3)$ 在第几象限？',
    answer: '第二象限。横坐标为负，纵坐标为正。',
  },
  square: {
    group: 'foundation', title: '完全平方与配方', subtitle: '补上平方项',
    requires: [],
    concept: '用 $(x+m)^2=x^2+2mx+m^2$ 把二次项和一次项写成平方。补了常数以后要减回去。',
    mistake: '把 $x^2-6x$ 直接写成 $(x-3)^2$，漏减 $9$。',
    practice: '把 $x^2+4x+1$ 写成平方项加常数。',
    answer: '$(x+2)^2-3$。补上 $4$ 后再减去 $4$。',
  },
  equation: {
    group: 'foundation', title: '一元二次方程', subtitle: '实数根 · 判别式',
    requires: [],
    concept: '对 $ax^2+bx+c=0$（$a≠0$），判别式 $Δ=b^2-4ac$ 的符号决定实数根的个数。',
    mistake: '把 $Δ=0$ 当成两个不相等的实数根。此时两个根相等，只对应一个不同的实数值。',
    practice: '方程 $x^2-4x+4=0$ 有几个不同的实数根？',
    answer: '一个。$Δ=0$，重根为 $x=2$。',
  },
  definition: {
    group: 'foundation', title: '二次函数的定义', subtitle: '一般式 · 最高次数',
    requires: [],
    concept: '二次函数的一般式是 $y=ax^2+bx+c$，其中 $a,b,c$ 为常数，且 $a≠0$。判断前先化简。',
    mistake: '只要原式里写了 $x^2$ 就判为二次函数，忘了检查化简后的二次项是否消失。',
    practice: '$y=(x+1)^2-x^2$ 是二次函数吗？',
    answer: '不是。化简得到 $y=2x+1$，是一次函数。',
  },
  parabola: {
    group: 'graph', title: '基本抛物线', subtitle: '开口 · 宽窄 · 对称',
    requires: ['coordinates', 'definition'],
    concept: '$y=ax^2$ 的顶点是原点，对称轴是 $x=0$。$a>0$ 时开口向上，$a<0$ 时开口向下。在同一坐标尺度下，$|a|$ 越大，开口越窄。',
    mistake: '用 $a$ 的大小直接判断宽窄，忽略比较的是 $|a|$。',
    practice: '$y=-2x^2$ 和 $y=-x^2$ 的开口方向相同吗？哪一条更窄？',
    answer: '都向下。$|-2|>|-1|$，所以 $y=-2x^2$ 更窄。',
  },
  vertex: {
    group: 'graph', title: '顶点式与平移', subtitle: '顶点 · 对称轴',
    requires: ['parabola'],
    concept: '$y=a(x-h)^2+k$ 的顶点是 $(h,k)$，对称轴是 $x=h$。它由 $y=ax^2$ 水平移动 $h$、竖直移动 $k$ 得到，正方向分别为向右和向上。',
    mistake: '直接照抄括号内的符号，把 $(x+3)^2$ 的顶点横坐标读成 $3$。',
    practice: '指出 $y=-2(x+3)^2+1$ 的顶点和对称轴。',
    answer: '顶点 $(-3,1)$，对称轴 $x=-3$。令括号内等于零即可找到横坐标。',
  },
  properties: {
    group: 'graph', title: '增减性与最值', subtitle: '对称轴两侧分别判断',
    requires: ['vertex'],
    concept: '对称轴把图象分成两侧。开口向上时，左侧递减、右侧递增，顶点给出全域最小值。开口向下时，增减方向相反，顶点给出全域最大值。',
    mistake: '只看开口方向就说函数在整个定义域递增，忽略顶点两侧的变化方向不同。',
    practice: '$y=-(x-2)^2+5$ 在哪一侧递增？最大值是多少？',
    answer: '在对称轴左侧随 $x$ 增大而增大。$x=2$ 时取最大值 $5$。',
  },
  convert: {
    group: 'method', title: '一般式转顶点式', subtitle: '提系数 · 配方',
    requires: ['square', 'vertex'],
    concept: '先从二次项和一次项中提出 $a$，再配方。对称轴横坐标为 $h=-b/(2a)$，顶点纵坐标为 $k=f(h)$。',
    mistake: '在括号内补偿常数后，展开时漏乘括号外的系数 $a$。',
    practice: '把 $y=2x^2-8x+3$ 化为顶点式。',
    answer: '$y=2(x-2)^2-5$，所以顶点为 $(2,-5)$。',
  },
  determine: {
    group: 'method', title: '待定系数求解析式', subtitle: '按已知条件选形式',
    requires: ['definition', 'vertex'],
    concept: '已知顶点和另一个点，优先选顶点式。已知横坐标互异的三个点，可代入一般式联立求系数，并检查 $a≠0$。',
    mistake: '只把已知点的横坐标代入，漏掉该点的纵坐标所给出的等式。',
    practice: '抛物线顶点为 $(1,2)$，且经过 $(3,10)$，求解析式。',
    answer: '代入 $10=4a+2$ 得 $a=2$，所以 $y=2(x-1)^2+2$。',
  },
  zeros: {
    group: 'method', title: '零点与横轴交点', subtitle: '看图解方程',
    requires: ['equation', 'parabola'],
    concept: '令 $y=0$ 得 $ax^2+bx+c=0$。方程实根是抛物线与 $x$ 轴交点的横坐标，也可以从图象上估读。',
    mistake: '把交点 $(r,0)$ 写成方程的解。方程的解是数 $x=r$。',
    practice: '$y=x^2-4$ 和 $x$ 轴的交点有哪些？',
    answer: '$(-2,0)$ 与 $(2,0)$，对应方程的两个实根为 $-2$ 和 $2$。',
  },
  vieta: {
    group: 'method', title: '韦达定理', subtitle: '两根之和与两根之积',
    requires: ['zeros'],
    concept: '若 $ax^2+bx+c=0$（$a≠0$）有实数根 $x_1,x_2$（重根按两次计），则 $x_1+x_2=-b/a$，$x_1x_2=c/a$。当抛物线与横轴有两个交点时，它们横坐标的平均值就是对称轴的横坐标。',
    mistake: '把两根之和写成 $b/a$，漏掉负号。还要先确认方程存在实根，再讨论交点或用两根关系求参数。',
    practice: '已知 $y=x^2-5x+6$ 与横轴有两个交点。不逐个求根，写出两个横坐标的和、积，并求对称轴。',
    answer: '两根之和为 $5$，积为 $6$。两个交点关于对称轴对称，所以对称轴是 $x=5/2$。',
  },
  sign: {
    group: 'application', title: '从图象判断正负', subtitle: '零点分区间',
    requires: ['zeros'],
    concept: '图象在 $x$ 轴上方时 $f(x)>0$，下方时 $f(x)<0$。有两个不同零点时，可用零点分区间，结合开口方向判断。',
    mistake: '求 $f(x)>0$ 时把零点也包含进去，忽略严格不等号。',
    practice: '根据 $y=x^2-4$ 的图象，求 $x^2-4>0$ 的解集。',
    answer: '$x<-2$ 或 $x>2$。图象在两个零点外侧位于横轴上方。',
  },
  extrema: {
    group: 'application', title: '限制范围内求最值', subtitle: '顶点与端点',
    requires: ['properties', 'convert'],
    concept: '在闭区间求最值时，比较两个端点的函数值，以及顶点横坐标落在区间内时的顶点函数值。',
    mistake: '只套顶点公式，没检查顶点横坐标是否在允许范围内。',
    practice: '求 $y=(x-3)^2+1$ 在 $0≤x≤2$ 上的最小值。',
    answer: '最小值为 $2$，在 $x=2$ 处取得。顶点横坐标 $3$ 超出区间。',
  },
  model: {
    group: 'application', title: '实际问题建模', subtitle: '列函数 · 检查取值范围',
    requires: ['extrema', 'determine'],
    concept: '确定自变量，列出二次关系，写出实际允许的取值范围，再求最值并解释结果。如果变量只取整数，要检查允许的整数取值。',
    mistake: '得到顶点坐标就作答，漏掉变量的单位、允许范围或整数约束。',
    practice: '矩形周长为 $20$ 米。设一边为 $x$ 米，面积最大是多少？',
    answer: '另一边为 $10-x$，且 $0<x<10$。面积为 $x(10-x)=25-(x-5)^2$，所以最大面积为 $25$ 平方米，两边均为 $5$ 米。',
  },
} as const satisfies Record<string, QuadraticPoint>;

export type QuadraticPointId = keyof typeof quadraticPoints;

export const quadraticPointIds = Object.keys(quadraticPoints) as QuadraticPointId[];
