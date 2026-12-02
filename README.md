# 短剧工场 V0.3.1（Windows 本地安装版）

## Windows 一键安装
从 GitHub Releases 下载 `ShortDramaStudio-Setup-0.3.1-x64.exe`，双击安装即可。安装包内置 Node.js 运行环境，不需要另外安装 Node.js、Git 或执行 PowerShell 命令。

安装完成后，桌面会出现“短剧工场”快捷方式。双击后程序会自动启动本机服务并打开工作台。

## 本地数据位置
- 数据库：当前 Windows 用户 AppData\Roaming\ShortDramaStudio\data\studio.db
- 生成素材：当前 Windows 用户 AppData\Roaming\ShortDramaStudio\generated
- 运行日志：当前 Windows 用户 AppData\Roaming\ShortDramaStudio\logs\studio.log

卸载程序不会主动清理上述用户数据。重新安装同一版本会保留数据库与素材。

## 安全和费用
- 只监听 127.0.0.1，不对局域网或公网开放。
- APP_ENABLE_PAID_GENERATION 固定为 false。
- BYTEPLUS_API_KEY 为空。
- 图片、视频价格配置为空。
- 不会自动购买服务或调用付费生成接口。
- $30 预算锁代码保留；未配置供应商单价时生成接口拒绝请求。

## 兼容性
Windows 10/11 x64。需要网络连接用于首次安装包下载；安装后本地工作台可离线打开。真正的 AI 生成服务需要将来经过用户再次确认并配置 API Key 与供应商价格。

## 卸载与备份
卸载应用不会删除用户数据。需要迁移电脑时，请先退出应用，再备份上述 ShortDramaStudio 文件夹。

## SmartScreen
当前安装包未进行代码签名，Windows 可能显示“未知发布者”或 SmartScreen 警告。这不代表已经签名或经过微软信誉验证；请仅从本项目的 GitHub Releases 下载。
