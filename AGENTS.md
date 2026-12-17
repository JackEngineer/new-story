# 新故事协作约定

| 任务 | 查阅入口 |
| --- | --- |
| 设计找书、阅读和 Agent 互动 | [从一句话开始](README.md#从一句话开始) |
| 启动共读站、隔离私人书架 | [启动和预览](README.md#启动共读站)、[服务](server.mjs)、[访问测试](server.test.mjs) |
| 修改扫码续读、单书进度同步 | [二维码](qr.mjs)、[手机确认](continue.html)、[配对](passes.mjs)、[阅读器](reader.js)、[跨端测试](verify-ticket.cjs) |
| 修改车票、接续码、收藏和追更 | [我的车票](README.md#我的车票)、[车票页](ticket.html)、[身份和进度](passes.mjs)、[存储测试](passes.test.mjs)、[跨浏览器测试](verify-ticket.cjs) |
| 修改每日精选、来信排期和书末荐读 | [选句与排期](selections.mjs)、[拆信](letter.js)、[信封](letter.css)、[发现测试](verify-discovery.cjs)、[排期测试](verify-editor.cjs) |
| 调整段落讨论、读者与作者回信 | [纸条与读回执](store.mjs)、[首页收件箱](club.js)、[原段回复](notes.js)、[防剧透](verify-spoilers.cjs)、[回信测试](verify-mail.cjs) |
| 修改旅伴品味、关注或关闭 | [旅伴与偏好](travellers.mjs)、[通行证与审核测试](verify-companions.cjs) |
| 修改寄信、保存图片或作者授权 | [摘录权限](sharing.mjs)、[制作与保存](share.js)、[收件页](share.html)、[分享测试](verify-share.cjs)、[作者测试](verify-author.cjs) |
| 查看阅读统计、准备试运营 | [口径](README.md#阅读统计)、[采集](measure.js)、[统计](metrics.mjs)、[本地报表](stats.mjs)、[时长测试](verify-metrics.cjs)、[观察期](metrics.test.mjs)、[试运营方案](TRIAL.md) |
| 修改投稿、连载和编辑审核 | [投稿页](submit.html)、[编辑室](press.html)、[存储和状态转换](store.mjs)、[存储测试](store.test.mjs) |
| 接入 AI 旅伴、调整共读纸条 | [旅伴接口](README.md#接入-ai-旅伴)、[通行证](access.mjs)、[首页](club.js)、[段落留言](notes.js)、[流程测试](verify-product.cjs) |
| 演练旅伴自主阅读与受邀回信 | [隔离试读](README.md#旅伴的隔离试读)、[运行入口](companion-run.mjs)、[模型与角色](companion-model.mjs)、[后台调度](companion.mjs)、[任务与预算测试](companion.test.mjs)、[读者邀请](verify-invite.cjs)、[浏览器往返](verify-companion.cjs) |
| 在本机与阿澄和拾针对话 | [试读说明](README.md#在本机和旅伴通信)、[本机试读站](companion-local.mjs)、[邀请和额度测试](companion-local.test.mjs)、[阅读页收信](notes.js) |
| 评估四位旅伴的纸条和回信 | [盲审规则](README.md#四人匿名试读)、[隔离车站](companion-trial.mjs)、[样本与计数测试](companion-trial.test.mjs) |
| 连载、换稿、新增小说 | [更新书架](README.md#更新书架)、[书架打包](library.mjs)、[更新测试](library.test.mjs) |
| 本机定稿后更新普通读者站 | [定稿同步](README.md#本机定稿同步)、[稿件和插画](manuscript.mjs)、[同步和备份](local-sync.mjs)、[存储测试](local-sync.test.mjs)、[阅读测试](verify-sync.cjs) |
| 编辑书架首页 | [车站模板](home.html)、[入口与短篇](home.js) |
| 调整选书与试读 | [交互](gallery.js)、[布局与翻页](gallery.css)、[像素封面](covers.js)、[书架配置](README.md#更新书架)、[选书测试](verify-gallery.cjs) |
| 选景和换景时机 | [情境配置](README.md#情境配置)、[本地识别](cues.mjs)、[识别测试](cues.test.mjs) |
| 生成离线阅读页、调整章节解析 | [生成说明](README.md#生成离线阅读页)、[打包工具](build.mjs) |
| 修改阅读布局、目录和续读 | [模板](template.html)、[排版](reader.css)、[交互](reader.js) |
| 修改夜车、景观或动效开关 | [互动说明](README.md#背景互动)、[车站](station.js)、[山景与天气](scene.js)、[海港和城市](worlds.js)、[播放与暂停](motion.js) |
| 验证打包、阅读和动效 | [验证说明](README.md#验证)、[打包测试](build.test.mjs)、[阅读测试](verify-reader.cjs)、[车站测试](verify-station.cjs) |
| 判断内容能否公开 | [公开范围](README.md#公开范围) |
| 整理公网发布包 | [部署说明](README.md#部署到独立域名)、[运行文件清单](release-files.txt)、[独立开站测试](release.test.mjs) |
| 已授权作品定稿后公开连载 | [发布说明](README.md#授权连载同步到公网)、[本机发送](online-sync.mjs)、[服务器入库](publish.mjs)、[阅读记录迁移](edition.mjs)、[上架测试](publish.test.mjs) |
| 新增源码或配置 | [.gitignore](.gitignore) 中的公开路径 |

## 提交前

- 在仓库外保存真实作品和运行数据。演示和测试只用为此编写的虚构内容。
- Git 默认忽略新文件。新增公开文件时，按具体路径放行，避免使用 `git add -f`。
- 用 `git status --short --ignored` 查漏，再用 `git diff --cached` 逐项核对暂存内容。已跟踪文件的修改不会被忽略规则拦截。
- 推送前检查所有待推送提交，确认每个版本都能公开。
