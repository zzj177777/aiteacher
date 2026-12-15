# AI 私教 · 学习诊断与个性化教学

当前默认入口是今日学习和课程管理。新版说明见 [专项练习、复测与部署](docs/STUDY_GUIDE.md)。大课程先规划有序小节卡片，进入每节后再规划本节教学节点，通过卡片恢复学习；以前独立添加的小课保留为补充记录。大课规划、教学安排、授课、测评角色共用模型适配器，通过结构化任务和反馈配合；不是多个独立部署的服务。

## 当前能力与边界

- 动态学习计划、节点进度、插问、举例、测评、会话恢复与记录下载。
- 教学安排 Agent 可在聊天中查询、创建课程与小课入口，按学习深度规划单节或多节，并调整尚未开始的路线；课程中心提供“让 AI 创建课程”入口。
- 进度主要来自学生确认；讲过、说懂了、模型判对均不等于长期掌握。
- 开放题仍由模型出题和评分。线性代数、二次函数的标准数值题由服务端精确核对。学习档案按学习空间汇总跨课堂证据。
- 数字人课堂提供固定白板、逐笔展开、逐句呈现、独立教学标注 Agent（精确原文锚点、红圈/划线/高亮、可选易错及难点提示）和小节末尾理解检查；每块白板支持“听懂了，继续 / 没懂”，可选词或打字进入补讲支线，再回到原位置。图示、问题和反馈分页切换，完整讲稿在资料弹窗保留，原文字课堂独立。
- 公式由 KaTeX 渲染；JSXGraph、Mermaid、Markmap 提供教学绘图。
- 结构化交接进入下一次模型上下文；模型调用用量与估算费用独立记录。
- 提示词工作台 `/prompt-debug`：按 Agent 编辑真实提示词文件，40 个片段覆盖主线、辅助与旧版角色；保存后后续调用热读取，支持版本冲突检查与保存前备份恢复。
- 单实例部署，支持可选账号和同一服务内跨设备登录。课堂判分和规划支持断点重试。尚无支付或多实例任务队列。

## 开发文档入口

| 文档 | 适用范围 |
| --- | --- |
| [产品待办与候选方案](docs/TEACHING_REVIEW_2026-10-26.md) | 历史教学讨论与需求背景。现行功能请看新版说明 |
| [当前系统与模式](docs/IMPLEMENTATION.md) | 当前架构、真实边界、新旧模式区别 |
| [长期课程管理](docs/COURSE_MANAGEMENT.md) | 课程/小课归档、旧记录导入、恢复鉴权与当前边界 |
| [大课程分层规划](docs/COURSE_CURRICULUM.md) | 大课路线、小节卡片、节内节点、规划任务及版本保护 |
| [学段与学科入口](docs/SCHOOL_CATALOG_UI.md) | 小学语数英，初高中九科；科目自由小课 + 年级学期占位页 |
| [学科自由小课](docs/SCHOOL_FREE_LEARNING.md) | 带入学段科目、聊天定目标、推荐选项、短课规划与历史恢复 |
| [历史小学数学入口](docs/PRIMARY_MATH_ENTRY.md) | 兼容旧书签；当前主入口已改为全学段学科导航 |
| [教材资料库](docs/TEXTBOOK_LIBRARY.md) | 12 册官方书目与本地历史教材 PDF，支持阅读、下载；正文检索与章节目录待接入 |
| [通用 Agent 协议](docs/CHAT_AGENTS_DEVELOPMENT.md) | 默认聊天课堂，主要开发入口 |
| [数字人课堂](docs/DIGITAL_CLASSROOM.md) | 并行页面、角色、逐步板书与理解检查、语音和打断 |
| [信息交接](docs/HANDOFFS.md) | 任务派发、反馈、下一轮消费、隐私与历史兼容 |
| [调用用量与成本](docs/COST_TRACKING.md) | 记录、单价配置、查询与限制 |
| [模型接入](docs/DEEPSEEK.md) | 供应商适配与上下文 |
| [错误诊断](docs/ERROR_DIAGNOSTICS.md) | 失败分类、公式约定 |
| [安排 Agent 调试](docs/PLANNER_DEBUG.md) | 左侧查看实际请求、原始工具回复、调用失败与脱敏 |
| [提示词工作台](docs/PLANNER_DEBUG.md#全-agent-提示词工作台) | 编辑源码提示词、热更新、版本冲突、备份恢复与部署目录 |
| [通俗讲解 Agent](docs/PLAIN_LANGUAGE_AGENT.md) | 原句高亮→箭头→分散短批注，难点说明与独立辅助任务 |
| [教学绘图](docs/DRAWING_TOOLS.md)、[Markmap](docs/MARKMAP.md) | 已接入开源绘图能力 |

REQUIREMENTS、LECTURER_AGENT_DEVELOPMENT、PLANNER_AGENT_DEVELOPMENT、SEGMENTED_TEACHING 描述旧版行列式模式或历史设计，不应直接套用于通用聊天。见各文档开头范围说明。

## 启动

需要 Python 3.10+、Node.js 20.19+ 或 22.11+。

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

脚本安装依赖并构建。打开 http://127.0.0.1:8000 。手动开发：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
# 另开终端
npm run dev
```

复制 .env.example 为 .env 后填写模型接口、密钥、模型；只在服务端读取，改配置后重启。费用单价另行配置，不自动采用供应商公开价格。不要将 .env 提交或放入 VITE_* 变量。

## 试卷分析

从课程中心打开「试卷分析」，选择试卷图片。点击分析后，后端直接把原图发送到 DeepSeek Flash。支持 JPG、PNG、WebP，每张最多 12 MB。按页分析，跨页题应先合成一张图。结果可在浏览器中查看和下载 JSON。学生标记答题情况并点击安排专项诊断后，系统保存选中题目的题干和教学建议，创建专项课堂。

逐题返回题号、印刷题干、选项、图表条件、主考点、辅助知识、关键步骤、解题步骤、参考答案，以及需要核对的缺失信息。信息不足时，答案为空。题目条件完整时，JSON 还包含 teaching_support，提供学习目标与先备知识、讲解顺序与常见误区、随堂提问、变式题方向和测评达标依据。本功能面向印刷题目。

服务端使用 `DEEPSEEK_API_KEY`。若 `AI_API_URL` 指向 `api.deepseek.com`，也可以复用已有的 `AI_API_KEY`。浏览器不会接触密钥。[DeepSeek 图像理解文档](https://api-docs.deepseek.com/zh-cn/guides/vision/)。

## 数据与验证

课堂在 data/classroom.sqlite3，用量在 data/model_usage.sqlite3。浏览器保存匿名恢复凭据；数据库、.env 不提交。旧的模型调用没有用量记录，不能追溯补算。

```powershell
$env:AI_API_KEY=''; $env:AI_API_URL=''; $env:AI_MODEL=''
python -m unittest discover -s tests
node tests/rich_text.cjs
node tests/drawing_expression.cjs
npm run build
```

以上环境变量仅关闭当前测试进程的模型配置，不修改 .env。自动测试验证实现行为，不代表已经证明学生学习效果。旧版功能沿革见 [历史归档](docs/LEGACY_README.md)。

板书生成采用 300 字符软目标、内容校验和最多两次自动修复；无法安全缩短时保留完整长板书，始终失败时使用授课原文。详见 docs/DIGITAL_CLASSROOM.md。


授课风格实验：文字课堂与数字人课堂可切换框架式、引导式、示范式老师，并查看完整策略提示词。切换从下次讲解或新补讲生效，保留课程状态。提示词位于 backend/prompts/teacher_*.txt，注册与版本管理见 backend/teacher_styles.py；这是同一模型的教学配置，不是独立训练的三个模型。

可在“教学风格 → 创建我的老师”中填写名称、教学思路和示例，保存后直接用于授课与补讲。自定义老师保存在本机数据库，当前浏览器保留独立恢复凭据，文字与数字人课堂共用；清除浏览器存储将丢失风格库入口，但已有课堂仍保留教学配置快照。
