# 新故事协作约定

| 任务 | 查阅入口 |
| --- | --- |
| 设计找书、阅读和 Agent 互动 | [从一句话开始](README.md#从一句话开始) |
| 生成离线阅读页、调整章节解析 | [生成说明](README.md#生成离线阅读页)、[打包工具](build.mjs) |
| 修改阅读布局、目录和续读 | [模板](template.html)、[排版](reader.css)、[交互](reader.js) |
| 修改夜车、章节天气或动效开关 | [互动说明](README.md#背景互动)、[车站](station.js)、[山景](scene.js)、[播放与暂停](motion.js) |
| 验证打包、阅读和动效 | [验证说明](README.md#验证)、[打包测试](build.test.mjs)、[阅读测试](verify-reader.cjs)、[车站测试](verify-station.cjs) |
| 判断内容能否公开 | [公开范围](README.md#公开范围) |
| 新增源码或配置 | [.gitignore](.gitignore) 中的公开路径 |

## 提交前

- 在仓库外保存真实作品和运行数据。演示和测试只用为此编写的虚构内容。
- Git 默认忽略新文件。新增公开文件时，按具体路径放行，避免使用 `git add -f`。
- 用 `git status --short --ignored` 查漏，再用 `git diff --cached` 逐项核对暂存内容。已跟踪文件的修改不会被忽略规则拦截。
- 推送前检查所有待推送提交，确认每个版本都能公开。
