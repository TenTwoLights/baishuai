# 短剧工场 V0.3（本地安全测试版）

## 本轮安全策略
- 仅允许通过 localhost / 127.0.0.1 访问 API；dev 和 start 命令绑定 127.0.0.1。
- API 校验 Host、Origin、Fetch Metadata 和 JSON Content-Type，降低跨站请求风险。
- 付费生成总开关默认关闭：APP_ENABLE_PAID_GENERATION=false。
- 服务端固定 $30（3000 美分）总预算上限，使用数据库原子预留，避免并发请求绕过预算。
- 图片和视频任务均先预留预算；不确定任务不会自动重试或自动释放预算。
- 单次仅允许一个图片/视频生成任务占用生成槽位。
- 1080P 视频生成价格必须从 BytePlus 控制台准确填写；缺少价格或 API Key 时，服务端拒绝生成。
- 未经用户后续明确批准，不得打开付费生成开关，不得发起真实生成请求。

## 本地 Windows 启动
需要 Node.js 20+。

1. 克隆仓库并切换到 ai-drama-platform-mvp 分支。
2. 在项目根目录复制 .env.example 为 .env。
3. 保持 APP_ENABLE_PAID_GENERATION=false，不要填写 API Key。
4. PowerShell 执行：
   - npm install
   - npx prisma generate
   - npm run db:push
   - npm run dev
5. 浏览器访问 http://127.0.0.1:3000。

首次更新 V0.3 数据库时，npx prisma db push 会新增预算账户和任务计费字段。请先备份已有 prisma/dev.db。

## 费用控制说明
硬预算上限是应用层按量价估算的 $30。必须使用服务商控制台实际单价填写：
- SEEDREAM_ESTIMATED_USD_PER_IMAGE
- SEEDANCE_ESTIMATED_USD_PER_5S_1080P

估算会向上取整到美分。预留预算与估算结算共同占用 $30。应用预算锁不是 BytePlus 实时账单或信用卡消费上限；供应商可能存在规格差异、音频计费、税费、价格更新或账单延迟。首次开启付费前必须核对价格，并在 BytePlus 控制台设置可用的账户/消费限额。

## 付费生成
APP_ENABLE_PAID_GENERATION=false 必须保持不变，除非用户之后再次明确批准。设置为 true 仍需 API Key 和准确单价。代码本轮没有调用任何真实图片/视频生成 API，也没有购买服务。

## 任务核对
状态为 uncertain 或 failed 且有预算预留时：
- 仅当服务商控制台确认没有产生费用/任务时，选择释放预留。
- 确认已计费且任务结束时，选择按预估金额结算。
- 不确定时保持预留，不要重试。

## 已知限制
当前仍是本地单用户开发版，无正式登录系统；不要部署公网。素材保存到本机 public/generated。没有自动后台 Worker、自动轮询、真实账单同步、对象存储、GPT 导演、人物一致性自动引用、配音、剪辑或成片导出。
