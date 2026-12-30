"""Each beat owns the board state that should appear when playback actually starts."""
LESSON = [
    ("观察二次型", [
        (r"f(x_1,x_2)=x_1^2+\color{#7251d7}{4x_1x_2}+3x_2^2", "先看这个二次型。我们的目标是把它写成矩阵形式，再判断它是否正定。"),
        (r"f(x)=x^{\mathsf T}Ax,\quad x=\begin{pmatrix}x_1\\x_2\end{pmatrix}", "把两个变量竖着排成列向量。我们要找一个对称矩阵 A，左边乘行向量，右边乘列向量，乘完刚好还原原式。"),
        (r"A=\begin{pmatrix}1&\color{#7251d7}{b}\\\color{#7251d7}{b}&3\end{pmatrix}", "两个平方项的系数一和三，放在主对角线上。对称的两个空位先都写成 b。"),
    ]),
    ("拆开交叉项", [
        (r"Ax=\begin{pmatrix}x_1+b x_2\\b x_1+3x_2\end{pmatrix}", "先算矩阵乘列向量。第一行给出第一项，第二行给出第二项。"),
        (r"x^{\mathsf T}Ax=x_1^2+\color{#7251d7}{b x_1x_2+b x_2x_1}+3x_2^2", "再从左边乘行向量。注意紫色的两项，变量顺序虽然不同，乘积却是一样的。"),
        (r"2b=4\quad\Rightarrow\quad b=2", "两个 b 相加才是原来的四。所以对称位置上各填二，这就是交叉项系数取半的原因。"),
        (r"A=\begin{pmatrix}1&2\\2&3\end{pmatrix}", "得到这个对称矩阵。现在把两个二都加起来，就能还原原来的交叉项系数。"),
    ]),
    ("判断正定性", [
        (r"A\succ0\quad\Longleftrightarrow\quad D_1>0,\ D_2>0", "二阶实对称矩阵正定，等价于左上角的两个顺序主子式都严格大于零。"),
        (r"D_1=1>0", "一阶只看左上角的数，一大于零，第一个条件满足。"),
        (r"D_2=\begin{vmatrix}1&2\\2&3\end{vmatrix}=1\times3-2\times2=-1", "二阶看整个行列式。主对角线乘积三，减去副对角线乘积四，得到负一。第二个条件没有满足，所以这个二次型不正定。"),
        (r"f(2,-1)=4-8+3=-1<0", "再用一个反例验证。代入二和负一，函数值是负一。只要找到这样一个非零向量，就能推翻正定。"),
    ]),
    ("独立试一题", [
        (r"g=x_1^2+\color{#7251d7}{6x_1x_2}+12x_2^2","换一道题。现在交叉项系数是六，第二个平方项系数变成十二。"),
        (r"B=\begin{pmatrix}1&\color{#7251d7}{?}\\\color{#7251d7}{?}&12\end{pmatrix}", "对称矩阵的两个问号各填多少？直接说出你的答案，或者打字告诉我。"),
    ]),
    ("核对与总结", [
        (r"B=\begin{pmatrix}1&3\\3&12\end{pmatrix}", "两个位置的数加起来是六，所以每个位置填三。"),
        (r"D_1=1,\qquad D_2=12-9=3>0", "这次一阶和二阶顺序主子式都是正数，所以新题的二次型正定。"),
        (r"\text{平方项直接填}\ \longrightarrow\ \text{交叉项取半}\ \longrightarrow\ \text{检查顺序主子式}", "记住这三步。平方项直接填，交叉项取半，再检查所有顺序主子式。今天就讲到这里。"),
    ]),
]
BEATS = [dict(section=i, title=title, formula=f, speech=s, wait=i==3 and j==len(rows)-1)
         for i,(title,rows) in enumerate(LESSON) for j,(f,s) in enumerate(rows)]
