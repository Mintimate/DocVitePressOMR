# 薄荷输入法文档 📝💨

[![薄荷文档首页](./preview/demoIndex.webp)](https://www.mintimate.cc)

---

## 本地开发

使用 Node.js 22、Go 和 Git LFS。克隆仓库后执行以下命令。

```bash
git lfs pull
npm ci
npm run dev
```

只需编辑文档时使用 VitePress 开发服务器。联调助手时运行 `./start-local.sh`，Vite 将同源 `/api/v1` 请求转给本机 9000 端口的 Go 服务。独立的 Agent 默认位于 `http://127.0.0.1:9001`，可在 `.env` 中设置 `AGENT_BASE_URL`。薄荷输入法方案见 [oh-my-rime](https://github.com/Mintimate/oh-my-rime)。

```bash
npm test
node --test .cnb/scripts/*.test.mjs
npm run build
node .cnb/scripts/check-site.mjs
(cd cloud-functions && go test ./...)
```

## 采集和发布

| 操作 | 结果 |
| --- | --- |
| 更新 main | 更新知识库、同步 GitHub、检查文档构建与 Go 服务 |
| 定时采集或在 main 执行「更新 latest 下载资源」 | 创建 `mirror-YYYY-MM-DD` 标签，采集四项上游资源并打包两个在线方案。确认六项附件已上传后更新 latest Release，再保留最近三批采集结果 |
| 推送 `vX.Y.Z-rc.N` | 仅发布 `X.Y.Z-rc.N` 候选镜像 |
| 推送 `vX.Y.Z` | 发布 `X.Y.Z` 镜像并更新 Docker 的 `latest`，线上版本保持不变 |
| 在 [CNB Tag 页](https://cnb.cool/Mintimate/rime/DocVitePressOMR/-/tags) 选择正式版，点击「部署 → production」 | 校验镜像版本、架构和源码提交，锁定摘要后由 iSrvd 更新文档服务 |

下载入口继续使用 `/-/releases/latest/download/<文件名>`。采集使用北京时间，同日再次采集使用 `mirror-YYYY-MM-DD-HHMMSS`。标签需保留流水线生成的注释。历史日期采集标签随新批次逐步轮换，无需重命名。

只有当前采集成为 latest 且六项附件完整后才清理。保留当前批次和最近两批成功采集，旧批次先删除 Release，再按原对象 ID 删除对应 Tag。清理跳过普通版本、RC、手动标签、草稿与预发布。新建采集失败时，已有下载不受影响。

发布转生产前，确保该 Tag 已包含部署配置、正式域名已指向新服务、构建已成功。仅允许仓库管理员或负责人执行生产部署。请保护版本 Tag，避免已有版本被覆盖。

## 在 iSrvd 安装文档站

1. 使用 [deploy/compose.yml](deploy/compose.yml) 创建项目 `oh-my-rime-doc`，服务名为 `docs`。在项目 `.env` 填写首次安装的 `DOC_VERSION`（例如 `1.0.0-rc.2`），也可直接将模板的 image 替换为已核实的 `版本@sha256:摘要`。首次安装前先创建外部网络 `nexus-net`，将网关和 Agent 接入。后续发布只更新 `docs` 的镜像，保留服务器端的配置。
2. 按 [.env.example](.env.example) 配置验证码。镜像默认开启腾讯云验证码，`AGENT_BASE_URL=http://oh-my-rime-agent:9001`。在 `TRUSTED_PROXIES` 中只信任直接代理的地址，网关 IP 变更后同步更新。项目无需挂载数据库、映射宿主机端口或保存上游模型、知识库与执行沙箱密钥。
3. 从网关检查 `http://oh-my-rime-doc:8080/api/v1/health`、中英文页面、在线体验和验证码。切换时让 Caddy 把文档域名转发至 `oh-my-rime-doc:8080`，保留原 Host 和 HTTPS 协议信息。聊天接口 `/api/v1/agent/chat/stream` 使用同源 SSE，避免缓存和响应缓冲。仅代理 Agent 的会话 Cookie，HTTPS 下支持多轮对话。`/mcp` 及其子路径保留下线公告，旧工具接口默认关闭。
4. 生产部署步骤从 `Mintimate/secret/oh-my-rime-doc-isrvd.yml` 读取主控地址 `DOC_ISRVD_URL` 和令牌 `DOC_ISRVD_TOKEN`。密钥仅授权文档仓库、正式 Tag、`tag_deploy.production` 和 `docker.cnb.cool/bring/tools/isrvddeploy:latest`。插件更新后也能读取部署凭据，请核对插件来源。账号只需查版本、列容器和重部署 Compose 的权限。iSrvd 重部署权限仍覆盖其他项目，应保护令牌并在过期前轮换。
5. 部署最后核对 `https://www.mintimate.cc/api/v1/health` 的实际版本。失败时检查容器状态、域名路由和缓存，按需重新部署上一正式 Tag 或在 iSrvd 恢复历史配置。不要启用跟随 `latest` 的自动更新。

## Umami 访客统计

站点通过 `.vitepress/theme/plugins/umami/` 中的 Vue 插件展示 Umami v2 数据：文档顶部展示本页访客数与浏览量，底部展示全站统计，首页同时展示两者。中英文、暗色模式和 VitePress 页面切换均可使用。

配置集中维护在 [CNB 密钥仓库的 oh-my-rime-doc-build.yml](https://cnb.cool/Mintimate/secret/-/blob/main/oh-my-rime-doc-build.yml)，构建流水线通过 `imports` 注入环境变量：

| 变量 | 用途 |
| --- | --- |
| `UMAMI_BASE_URL` | Umami 服务地址，不含末尾 `/script.js` |
| `UMAMI_WEBSITE_ID` | 网站 ID |
| `UMAMI_SHARE_ID` | 已启用的共享链接 ID |
| `UMAMI_STATS_DAYS` | 统计天数，默认 30 |
| `UMAMI_CACHE_TTL_MS` | 浏览器缓存毫秒数，默认 300000 |
| `UMAMI_EXCLUDE_HASH` | 采集时忽略锚点，默认 `true` |

Tag 流水线通过 `.cnb/scripts/prepare-umami-env.mjs` 生成公开的 Umami 配置、验证码开关和 AppID，构建时单独挂载 `.env.production.local`。Git 提交时间单独导出到 `.vitepress/page-times.json`，镜像不携带 `.git` 和运行环境文件。正式构建缺少必要参数会失败。

`.vitepress/config/umami.mjs` 只负责校验和挑选上述字段，具体站点值不写入源码。VitePress 在构建时将这几个公开字段写入 `themeConfig.umami`，其他环境变量不会由这条配置通道传给浏览器。共享 ID 会被浏览器使用，放在密钥仓库中是为了集中管理，不改变其公开分享属性。

本地开发可参考 `.env.example` 创建被 Git 忽略的 `.env.local`。未配置站点时关闭采集和统计；仅缺少共享 ID 时保留采集、隐藏统计。修改环境变量后需要重启开发服务器或重新构建。

插件通过 `/api/share/:shareId` 获取该公开站点的只读分享 token，再读取 `/api/websites/:websiteId/stats`；不需要配置账号密码或登录 token。Umami 服务器必须允许站点跨域 GET 请求及 `x-umami-share-token` 请求头。重新生成共享链接后，需要同步修改 `UMAMI_SHARE_ID` 并重新构建。

插件在浏览器挂载后加载数据，不影响静态构建。同一浏览器内复用请求并缓存 5 分钟，切换页面或回到标签页时检查缓存；它不是实时在线人数。请求失败显示 `—` 并可重试，不会误显示为 0。访客数以 Umami 的区间去重口径为准，全站访客数不能由各页面访客数相加得到。

本页按实际 `pathname` 精确查询，保留 `.html` 和末尾 `/`，避免把子页面误计入当前页。默认通过 `UMAMI_EXCLUDE_HASH=true` 设置采集脚本的 `data-exclude-hash="true"`，新增访问不再按章节锚点拆分。历史带 `#锚点` 的记录仍单独存储，不包含在无锚点路径的本页统计中；全站统计包含它们。

需要在 Markdown 中手动插入时，可使用 `<UmamiStats />`，或使用 `scope="site"` / `scope="page"` 只展示一类统计。页面 frontmatter 设置 `umami: false` 可隐藏该页统计。

验证静态构建：`npm run build`。

## 文档助手验证码

启用腾讯云验证码时，参考 `.env.example` 配置 Go 服务运行环境。流水线将 CNB 中提供的 `CAPTCHA_ENABLED` 和 `CAPTCHA_APP_ID` 写入前端构建配置，两项值应与 Go 运行环境一致。应用密钥及腾讯云 API 密钥仅用于 Go 运行环境。使用 `start-local.sh` 时，验证码配置从 `.env` 或 shell 环境读取。

使用腾讯云国际站的验证码应用时，在 iSrvd 的项目 `.env` 中设置 `CAPTCHA_TENCENT_ENDPOINT=captcha.intl.tencentcloudapi.com`。`CAPTCHA_APP_SECRET_KEY` 来自验证码应用，`CAPTCHA_TENCENT_SECRET_ID` 和 `CAPTCHA_TENCENT_SECRET_KEY` 来自有 `captcha:DescribeCaptchaResult` 权限的国际站账号。中国站使用默认域名 `captcha.tencentcloudapi.com`。修改运行变量后需要重建文档容器。[国际站验票文档](https://www.tencentcloud.com/zh/document/api/1159/50367)

## 特别感谢

感谢 [Vitepress](https://vitepress.dev/) 和 [Vite](https://github.com/vitejs/vite) 提供的强大支持。

## 许可证

[GPL-3.0](LICENSE)

Copyright (c) 2023-present, [Mintimate](https://www.mintimate.cn)
