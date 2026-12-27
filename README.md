# Fuwari for Bianco

## 基于 [🍥Fuwari](https://github.com/saicaca/fuwari) 魔改开发的自用博客。

## 选择主题

在 [src/config.ts](./src/config.ts) 的 `siteConfig` 里设置主题，保存后重新构建即可切换。文章内容和明暗模式设置会保留。

| 配置 | 效果 |
| --- | --- |
| `theme: "letter"` | 猫窝来信，使用方格纸、信封页头和邮戳卡片 |
| `theme: "classic"` | 原版背景图和毛玻璃卡片，沿用原有的 `banner` 和 `themeColor` 设置 |
| `letterIntro: true` | 每个标签页首次直接访问首页时播放开信动画。点击画面可跳过，点击页头的信封可重播 |
| `letterIntro: false` | 关闭自动播放，保留信封插画和手动重播 |

开信动画只在来信主题下启用。系统选择减少动态效果时，信封保持静止。信封使用 `profileConfig.avatar`，页头使用 `siteConfig.subtitle`、`profileConfig.bio` 和 `profileConfig.links`。

<details><summary>原版主题预览</summary>

![原版主题](./home.png)

</details>

## ✨ 功能特性

- [x] 基于 Astro 和 Tailwind CSS 开发
- [x] 流畅的动画和页面过渡
- [x] 亮色 / 暗色模式
- [x] 自定义主题色和横幅图片
- [x] 响应式设计
- [x] 评论
- [x] 搜索
- [x] 文内目录

## 👀 要求

- Node.js ^20.3.0 或 >= 22（Astro 5 的要求，不支持 21.x）
- pnpm >= 9


## 🚀 使用方法

### Bianco Editor 本地写作

安装依赖后在仓库根目录运行以下命令，就能用浏览器管理文章。

```sh
pnpm install
pnpm editor
```

编辑器默认打开 `http://127.0.0.1:4322/`，端口冲突时以终端输出为准。按 Ctrl+C 退出。**编辑会自动写入本地 Markdown，Git 提交和推送需另行确认。** 初次进入「设置」配置 Picsur，未配置时图片保存在本地。

在「相册」浏览文章配图、检查外链或补齐备份。直接编辑 Markdown 后也可以运行 `pnpm images:archive`，将生成的索引和图片随文章提交。部署后，已归档的外链图片加载失败或超时会自动切换到站内副本。

详见 [本地编辑器使用指南](./editor/README.md)。

### 手动创建文章

1. Fork 此仓库
2. 进行本地开发，Clone 新的仓库，执行 `pnpm install` 以安装依赖  
   - 若未安装 [pnpm](https://pnpm.io)，执行 `npm install -g pnpm`
3. 通过配置文件 `src/config.ts` 自定义博客
4. 执行 `pnpm new-post <filename>` 创建新文章，并在 `src/content/posts/` 目录中编辑
5. 参考[官方指南](https://docs.astro.build/zh-cn/guides/deploy/)将博客部署至 Vercel, Netlify, GitHub Pages 等；部署前需编辑 `astro.config.mjs` 中的站点设置。

## ⚙️ 文章 Frontmatter

```yaml
---
title: 文章标题
published: 2024-01-01
description: 文章描述
image: ./cover.jpg
tags: [标签1, 标签2]
category: 分类
draft: false
lang: jp      # 仅当文章语言与 `config.ts` 中的网站语言不同时需要设置
---

# 文章内容

这里是文章正文...
```

## 默认封面

未设置 `image` 时，只有首页和分页列表会使用[本地插图](./public/illustrations/)，文章页直接显示正文。编辑器和 `pnpm new-post` 创建文章时会随机选一幅，将编号写入 `autoCover`，例如 `autoCover: 7` 对应 `07.webp`。设置 `image` 后优先显示指定封面，清空后首页恢复原插图。

构建时从本地插图、文章图片和已归档的外链原图生成 WebP 缩略图，输出到 `dist/thumbnails/`。猫窝来信主题的邮票提供 208 和 352 像素两档宽度，较小的图保留原生清晰度。浏览器根据屏幕选择合适的尺寸。还没归档的外链、动画和 SVG 沿用原图。

手写 Markdown 时也可以指定 1 至 25 的整数编号。两个字段都留空时，站点按文章文件路径稳定选图，不会在构建时改写源文件。手动移动这类文章前可先填写 `autoCover` 固定编号。

## 搜索摘要与分享卡片

运行 `pnpm build` 时，每篇公开文章都会在 `dist/share/` 生成一张 1200 × 630 的 PNG，自动用于 Open Graph 和 Twitter 分享。搜索摘要优先使用 `description`，留空时从正文提取。

卡片使用文章标题、分类、第一个标签和发布日期。右侧邮票只使用手动设置的 `image`。没有封面或读取失败时，统一使用[猫咪信封插画](./src/utils/share/mail.svg.txt)。远程封面需使用 HTTPS，并在 [src/config.ts](./src/config.ts) 的 `siteConfig.seo.shareImageHosts` 中列出图片域名。

如需单独调整邮票里的构图，可以在文章头部添加 `shareCrop: { zoom: 1.55, y: 0.85 }`。`zoom` 为放大倍数（1 到 3），`y` 控制放大后取景的位置（0 靠上，0.5 居中，1 靠下）。这不会改变首页或正文封面。

## 🧞 指令

下列指令均需要在项目根目录执行：

| Command                           | Action                            |
|:----------------------------------|:----------------------------------|
| `pnpm install`                    | 安装依赖                              |
| `pnpm dev`                        | 在 `localhost:4321` 启动本地开发服务器      |
| `pnpm build`                      | 构建网站至 `./dist/`                   |
| `pnpm preview`                    | 本地预览已构建的网站                        |
| `pnpm new-post <filename>`        | 创建新文章                             |
| `pnpm astro ...`                  | 执行 `astro add`, `astro check` 等指令 |
| `pnpm astro --help`               | 显示 Astro CLI 帮助                   |
## 📄 许可证

[MIT License](LICENSE)

## 🙏 致谢

感谢所有为这个项目做出贡献的开发者们！尤其感谢[上游仓库](https://github.com/saicaca/fuwari)
