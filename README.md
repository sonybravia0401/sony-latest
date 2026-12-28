# 索尼最新发布 · 手机版（GitHub Pages）

把索尼（中国）服务与支持官网 [service.sony.com.cn](https://service.sony.com.cn/index.html)「最新发布」的全部公告与固件更新汇总成一个手机友好的页面，纯静态托管在 GitHub Pages，网址固定、不过期。

## 在线访问

- 页面地址：`https://sonybravia0401.github.io/sony-latest/`
- 仓库地址：`https://github.com/sonybravia0401/sony-latest`
- 手机浏览器打开后，可在菜单里选「添加到主屏幕」，像 App 一样从桌面打开，支持离线查看上次数据。

## 数据怎么更新

- **自动同步**：仓库里的 GitHub Actions（`.github/workflows/update.yml`）每 2 小时运行一次 `scripts/update.mjs`，抓取官网两个列表接口（公告、固件各最多 2000 条），合并进 `data.json`，并为新增或改动的条目抓取详情正文；有变化时自动提交，GitHub Pages 随即重新发布。
- **手动立即同步**：在 GitHub 仓库的 **Actions** 页面，点「同步索尼官网数据」→ 右侧 **Run workflow**，等 1 分钟左右即可。手机上用浏览器登录 GitHub 也能操作。
- **页面上的一键更新**：点页面右上角「一键更新」，会立即拉取仓库里最新的一份 `data.json`（即最近一次 Actions 同步的结果），新增条目会标「本次新增」。
- **想改同步频率**：编辑 `.github/workflows/update.yml` 里的 `cron` 即可（GitHub 免费仓库的定时任务最短间隔约 5 分钟，实际可能有几分钟延迟）。

## 页面功能

- 按**大品类多选**筛选（电视及影音、家庭音频、个人音频、数码影像、专业影像、手机、其他），小品类仅作说明；可设置默认品类，下次打开自动生效。
- **机型筛选**：Excel 风格面板，支持搜索、多次添加、全选当前结果。
- **近 30 天更新**特别提醒。
- **固件版本速查**：按型号汇总最新固件版本号与更新日期，支持按型号筛选并记住所选型号（方便只盯在售机型）。
- 公告 / 固件切换、年份筛选、搜索、加载更多、离线缓存。

## 目录结构

```
index.html                  页面（单文件，样式与脚本内联）
sw.js                       Service Worker，负责离线缓存
manifest.webmanifest        PWA 清单
icon-192.png / icon-512.png 图标
data.json                   全部数据（页面与脚本共用）
scripts/update.mjs          抓取与合并脚本（仅用 Node 内置模块）
.github/workflows/update.yml 定时同步工作流
last-run.txt                最近一次运行日期（保活用，避免 60 天无提交被停用定时任务）
```

## 本地运行更新脚本

需要 Node.js 18 及以上：

```bash
node scripts/update.mjs
```

## 说明

- 本页为个人整理的非官方页面，内容以索尼官网为准；每条记录都附官网原文链接。
- 仓库需为 **Public**（GitHub Pages 免费版只支持公开仓库）。
- GitHub 在公开仓库连续 60 天没有任何提交时，会自动停用定时工作流；本仓库会在约 25 天无变化时更新 `last-run.txt` 保活，也可以在 Actions 页面手动运行一次来恢复。
