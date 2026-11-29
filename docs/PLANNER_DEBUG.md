# 教学安排 Agent 请求与回复调试

适用 `mode=chat`，只记录更新后发生的 `arrange_learning` 模型调用。左侧“安排 Agent 调试”默认展开，支持请求/回复切换、复制、选择最近调用、放大与 Esc 关闭。

## 显示内容

- 发送给模型：真实 HTTP JSON body 中的 system 提示词、user 问题及课堂上下文、工具 schema、模型与生成参数。DeepSeek 的 thinking 配置在发送前加入，也会显示。面板把消息中的 JSON 排版便于阅读，完整请求 JSON 可展开或复制。
- 模型原始回复：供应商返回的 JSON（在工具解析和教学结果校验之前记录）；`tool_calls[].function.arguments` 保留原文，方便定位非法 JSON、字段不符和输出截断。它可能只有工具调用，`content=null` 并不表示没有回答。
- 调用时间、job_id、状态与耗时；失败时显示安全的错误码和说明。网络或上游响应 JSON 解析失败时没有可展示的有效回复，不伪造响应、不记录供应商错误页/请求头。

连接密钥、令牌、私有评分标准和内部推理字段会隐藏；因此它是脱敏的实际请求/响应，不能用来查看隐藏推理。安排 Agent 不需要私有 rubric，发送前就从 pending_question 中移除，测评评分流程仍保留所需标准。

## 数据与权限

`backend/model_debug.py` 通过 ContextVar 将一次安排调用关联到会话及回合。`tutor.request_completion` 在发出请求前、收到 JSON 后记录，再由安排调用包装器补充校验状态。

调试数据独立保存在课堂数据库同目录的 `model_debug.sqlite3`；可用 `AITEACHER_MODEL_DEBUG_DB` 覆盖路径。每会话保留按开始时间排序的最近30次调用，过晚返回的旧调用不会成为最新。超长单段文本超过700000字符会明确截断。

鉴权 GET `/api/sessions/{sid}/debug/planner` 使用原会话 Bearer 凭据；未授权、错误会话或旧模式不可读取。调试内容不进入课堂 snapshot、普通记录下载、模型用量账本，也不重新注入下一轮模型上下文。

面板在课堂生成期间独立轮询，所以可先看到请求，再看到回复。调试写入不依赖课堂事务：后续授课失败、整轮回滚或旧任务被替代，已发生的安排调用仍可查询。记录写入异常不会阻断教学，只输出不包含内容的错误编号。调用完成仅代表该安排调用及格式校验完成，不代表后续课堂执行成功。

这是本地开发调试功能，记录包含提示词与学生学习上下文；与 data/ 其他本地数据一起管理。折叠面板只收起展示，不停止记录。历史调用没有请求/回复数据，无法补录。

## 全 Agent 提示词工作台

打开 `/prompt-debug`，课程中心和数字人课堂顶部均有入口。左侧按角色搜索，中间编辑源码，右侧显示实际文件路径、调用位置、文件哈希及保存前备份。支持切换文件保留未保存草稿、原文预览、刷新读取外部代码修改，以及恢复到某次保存之前。

`backend/prompts/catalog.json` 注册 40 个可编辑片段：小课调度、大课规划、范围检查、授课、独立测评的出题/判答、板书编排/补讲/修复/标注、语音板书对齐、通俗讲解、选词答疑、内置教师风格与公共规则，还包括旧版固定课程的提示词。原先 Python 中的固定提示文字已提取到同目录 `.txt`，调用处通过 `prompt_store.text(id)` 每次读取，同一角色仍按原代码顺序组合多个片段和课堂上下文。正文保留原始空白；编辑器不对其中的占位符作模板展开，也不执行 Python 或 HTML。

保存直接修改这些文件，可由 Git 查看差异、提交。后续调用无需重启；已生成内容、缓存白板、在途请求保留原样。聊天任务冻结当次教师风格正文与哈希，新任务才采用风格更新。自定义教师风格仍属于用户数据库记录；这里可修改内置风格、创建自定义风格的包装提示及公共要求，不覆盖已保存的个人风格记录。工具 JSON schema、校验逻辑和调度程序仍由代码控制，不属于自由文本编辑范围。

`backend/prompt_store.py` 负责文件白名单、SHA-256 乐观锁、原子写入与历史记录。保存需携带读取时的 `expected_revision`，外部或其他窗口改过文件时返回 409，页面保留草稿，避免静默覆盖。保存前完整文本备份存于 `data/prompt_history/{id}/`，页面展示最近 30 次，恢复也生成一条备份。文件输入最多 20 万字符，不能为空或包含 NUL；这是编辑器的输入保护，与教学板书字数约束无关。

默认编辑当前项目的 `backend/prompts`。如果开发仓库和运行目录不同，可由本机管理员在运行项目的 `data/prompt_editor.json` 配置：

```json
{
  "source_directory": "D:/vibe coding/aiteacher-github/backend/prompts",
  "mirror_directory": "D:/aiteacher/backend/prompts"
}
```

模型读取开发源码目录；保存同时更新运行目录副本。任一写入失败会尝试回滚并返回错误，若回滚也失败会明确告知并保留备份。配置由本机文件控制，网页不能指定任意路径。环境变量 `AITEACHER_PROMPT_SOURCE_DIR`、`AITEACHER_PROMPT_MIRROR_DIR` 优先覆盖目录；`AITEACHER_PROMPT_HISTORY_DIR` 可覆盖历史路径。目录配置和历史均在 Git 忽略的 `data/`，提示词正文及注册表需要提交。

接口：`GET /api/prompt-editor` 获取注册表；`GET /api/prompt-editor/{id}` 获取正文、版本和历史；`PUT /api/prompt-editor/{id}` 提交 `{content, expected_revision, note?}`；`POST /api/prompt-editor/{id}/restore` 提交 `{history_id, expected_revision}`。仅允许回环客户端与 localhost/127.0.0.1/::1 Host；有 Origin 时必须同源，写操作还要求 `X-Prompt-Editor: 1`。这是本机开发工具，不提供面向远程用户的权限系统。

验证：`python -m unittest discover -s tests -p test_prompt_editor.py` 覆盖源码/镜像更新、下次实际模型输入、教师风格热读取与任务快照、冲突、恢复、写入失败回滚及非法输入。`node tests/prompt_editor_browser.cjs` 自动启动临时源码和数据库的隔离服务，通过真实网页验证保存、实际 Agent 输入、重载、草稿、冲突、恢复、本机限制、安全预览与窄屏，不调用外部模型。

## 验证

- `python -m unittest discover -s tests -q`：真实发送 body 对照、发送中的状态、原始工具 JSON、解析和网络失败、后续失败保留、会话鉴权、脱敏、保留上限。
- `npm run build`：前端类型检查和构建。
- 可选浏览器验证：安装好的 Playwright + Edge 环境下，先运行 `python tests/planner_debug_fixture.py`，再运行 `node tests/planner_debug_browser.cjs`。前者使用8012端口、`.verification/` 独立数据库和本地模拟模型，不能替换为真实课堂服务；不会发出外部模型请求。可用 `PLAYWRIGHT_MODULE_PATH` 指向已有 Playwright 包。测试覆盖实际适配器、请求先显示、失败原文、放大窗口、刷新恢复、切换会话和手机布局。
