# 新故事协作约定

| 任务 | 查阅入口 |
| --- | --- |
| 设计找书、阅读和 Agent 互动 | [从一句话开始](README.md#从一句话开始) |
| 启动共读站、隔离私人书架 | [启动和预览](README.md#启动共读站)、[服务](server.mjs)、[访问测试](server.test.mjs) |
| 修改车票、接续码、收藏和追更 | [我的车票](README.md#我的车票)、[车票页](ticket.html)、[身份和进度](passes.mjs)、[存储测试](passes.test.mjs)、[跨浏览器测试](verify-ticket.cjs) |
| 调整故事来信和拆信动效 | [选句和揭晓](letter.js)、[信封](letter.css)、[流程测试](verify-ticket.cjs) |
| 修改投稿、连载和编辑审核 | [投稿页](submit.html)、[编辑室](press.html)、[存储和状态转换](store.mjs)、[存储测试](store.test.mjs) |
| 接入 AI 旅伴、调整共读纸条 | [旅伴接口](README.md#接入-ai-旅伴)、[通行证](access.mjs)、[首页](club.js)、[段落留言](notes.js)、[流程测试](verify-product.cjs) |
| 连载、换稿、新增小说 | [更新书架](README.md#更新书架)、[书架打包](library.mjs)、[更新测试](library.test.mjs) |
| 编辑书架首页 | [车站模板](home.html)、[入口与短篇](home.js) |
| 调整选书与试读 | [交互](gallery.js)、[布局与翻页](gallery.css)、[像素封面](covers.js)、[书架配置](README.md#更新书架)、[选书测试](verify-gallery.cjs) |
| 选景和换景时机 | [情境配置](README.md#情境配置)、[本地识别](cues.mjs)、[识别测试](cues.test.mjs) |
| 生成离线阅读页、调整章节解析 | [生成说明](README.md#生成离线阅读页)、[打包工具](build.mjs) |
| 修改阅读布局、目录和续读 | [模板](template.html)、[排版](reader.css)、[交互](reader.js) |
| 修改夜车、景观或动效开关 | [互动说明](README.md#背景互动)、[车站](station.js)、[山景与天气](scene.js)、[海港和城市](worlds.js)、[播放与暂停](motion.js) |
| 验证打包、阅读和动效 | [验证说明](README.md#验证)、[打包测试](build.test.mjs)、[阅读测试](verify-reader.cjs)、[车站测试](verify-station.cjs) |
| 判断内容能否公开 | [公开范围](README.md#公开范围) |
| 新增源码或配置 | [.gitignore](.gitignore) 中的公开路径 |

## 提交前

- 在仓库外保存真实作品和运行数据。演示和测试只用为此编写的虚构内容。
- Git 默认忽略新文件。新增公开文件时，按具体路径放行，避免使用 `git add -f`。
- 用 `git status --short --ignored` 查漏，再用 `git diff --cached` 逐项核对暂存内容。已跟踪文件的修改不会被忽略规则拦截。
- 推送前检查所有待推送提交，确认每个版本都能公开。
