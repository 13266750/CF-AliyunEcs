# 阿里云 CDT 监控（Cloudflare Workers + Pages）

Worker 负责巡检、日报、定时开关机和 Telegram Webhook。实例、Telegram 和定时任务在管理页面填写，保存在 KV。管理口令 `ADMIN_TOKEN` 仍然是环境变量。

## 你需要准备

1. Cloudflare 账号。建议开通 Workers Paid。免费版 CPU 时间很短，实例一多时巡检可能被中断。
2. Node.js 20 或更新版本。
3. 阿里云 RAM 用户的 AccessKey。至少要能查询、启动、停止、重启 ECS，查询 CDT 流量，以及查询余额和账单。
4. Telegram Bot Token（@BotFather）和你的用户 ID（@userinfobot）。
5. 一段管理口令，8 到 256 位，只能包含字母、数字、下划线和短横线。

## 用 GitHub 仓库部署

仓库地址：<https://github.com/13266750/CF-AliyunEcs>

Cloudflare 会读取仓库里的 `wrangler.toml` 并部署 Worker，定时巡检、定时开关机和每天日报都会注册。

1. 在本机执行 `npx wrangler login`，然后执行 `npx wrangler kv namespace create CONFIG`。
2. 把命令返回的 id 写进 `wrangler.toml` 里 `[[kv_namespaces]]` 的 `id`，替换现在的全 0。变量名保持 `CONFIG`。提交并推送到 `main`。
3. 打开 Cloudflare 控制台，进入 Workers & Pages → Create → Connect to Git，选择 `13266750/CF-AliyunEcs`。生产分支选 `main`。检测到 `wrangler.toml` 后直接部署，不用另填构建命令。
4. 部署完成后，打开这个 Worker 的 Settings → Variables and Secrets，添加加密变量 `ADMIN_TOKEN`。只用字母、数字、下划线和短横线，8 到 256 位。

网站根路径不会打开界面。入口是 `https://aliyun-ecs-monitor.<你的子域>.workers.dev/ADMIN_TOKEN`。进去后填写实例和通知，点保存即可。之后改页面配置不用重新部署；改代码后推送到 `main` 会自动重新部署。

全 0 的 KV id 只能本地调试。不替换就连接到 GitHub，线上部署会失败。

## 在本机用 Wrangler 部署

把 `.dev.vars.example` 复制为 `.dev.vars`，只填 `ADMIN_TOKEN`。KV id 同样先换成上一步创建的命名空间。线上再执行 `npx wrangler secret put ADMIN_TOKEN`。然后：

```powershell
npm install
npx wrangler login
npm run deploy
```

本地调试执行 `npm run dev`，用 `http://127.0.0.1:8787/你的ADMIN_TOKEN` 打开界面。

## 页面上做什么

用带管理口令的地址进入。地域、账单站点、币种、是否暂停、定时动作都是下拉选项，时间用时间选择器。填完点保存，写入 KV，马上生效。

也可以手动巡检、发日报、读取 Chat ID、设置 Telegram Webhook。读取到的会话和管理员可以直接点进表单。

设置 Webhook 之前，先在 Telegram 里给机器人发 `/start`。只发给自己时，Chat ID 就是你的用户 ID。

## 定时任务

线上只登记一条 Cron：`* * * * *`。免费版一个账号最多 5 条，这个 Worker 以前要 4 条，控制台里单独加「每小时通知」会保存失败。重新部署 Worker 后，Cloudflare 用这一条替换掉原来的多条。到点做什么由程序按 UTC 时间决定：

| 时间（UTC） | 作用 |
| --- | --- |
| 每分钟 | 执行页面里到点的定时开关机 |
| 每 5 分钟，含整点 | 流量巡检。低于阈值且已关机就开机，达到阈值且正在运行就关机 |
| 每小时整点 | 把各实例的状态和流量发到 Telegram |
| 每天 01:00 | 北京时间 09:00 日报 |

Pages 没有 Cron。`deploy:pages` 不会自动发通知，必须用 `npm run deploy` 部署 Worker。

没有数据库保存通知冷却。实例如果一直开不起来，成功发出的开机命令可能每 5 分钟再通知一次。关机提醒只在这次巡检真正调用关机时发送。每天的日报仍会带上流量、账单和余额。
