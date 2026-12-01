# 短剧工场 V0.2

单人本地开发版，尚未通过运行测试。不要暴露到公网：没有登录、权限控制或生产级限流。

## 本地启动
Node.js 20+。在项目根目录：
1. npm install
2. 将 .env.example 复制为 .env（Prisma CLI 默认读取 .env）。
3. npx prisma generate
4. npm run db:push
5. npm run dev -- --hostname 127.0.0.1
6. 浏览器访问 http://127.0.0.1:3000

无需密钥可创建项目、剧集、人物、场景、规则拆镜和编辑提示词。
图片和视频生成需要服务器端 BYTEPLUS_API_KEY、正确的模型 ID 和地区端点；视频还需要配置正数的 SEEDANCE_ESTIMATED_USD_PER_5S。生成前界面要求确认费用。模型 ID 及参数尚未进行真实 API 联调。不要将密钥提交 GitHub。

任务提交、手动查询及下载到本地磁盘。提交结果不确定时锁定重复生成，须在服务商控制台核对。未完成后台 Worker、自动轮询、对象存储、真实账单、预算硬上限、人物参考图合规传递、GPT 导演、Kling、音频和自动成片合成。不要把本地规则拆镜当作 AI 导演。

npm run typecheck 和 npm run build 用于运行验证。生成素材默认存储目录 public/generated；当前实现面向本地开发，生产部署需另建鉴权素材服务。
