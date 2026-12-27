# 部署说明与 IP 修改入口

## 一、当前部署

| 项 | 值 |
|---|---|
| 服务器 | `192.168.3.166`（Ubuntu 26.04 LTS） |
| 访问入口 | **http://192.168.3.166/** （nginx 80 → Express 8080） |
| 应用目录 | `/opt/bip-files`（`server/`、`web/dist/`） |
| 数据目录 | `/opt/bip-files/server/data/blobs`（版本文件）、`.../data/tmp`（上传临时） |
| 数据库 | MySQL 8.4，`bip_files` 库，账号 `bipfiles`，仅本机访问 |
| 进程 | pm2 应用名 `bip-files`，开机自启已保存 |
| 配置 | `/opt/bip-files/server/.env`（权限 600） |
| 身份 | 上传人必填（浏览器本地保存）；管理员/审核员口令由部署者在本机指定的管理员/审核员口令 |

## 二、★ 服务器 IP 后期变化时的修改入口

**唯一需要改的地方：`deploy/deploy.config.json` 的 `host` 字段。**

```json
{
  "host": "192.168.3.166",     ← 改成新 IP，其余按需调整
  "port": 22,
  "user": "root",
  "password": "...",
  "remoteDir": "/opt/bip-files",
  "serverPort": 8080,
  "webPort": 80,
  "seedDemoFiles": false,  ← 是否注入演示档案；清空台账后保持 false
  "adminPassword": "...",    ← 管理员登录口令，改这里
  "reviewerPassword": "...", ← 文件审核员登录口令，改这里
  "db": { ... }
}
```

改完后从本地执行：

```bash
cd deploy
node setup-server.mjs   # 新机器首次部署：安装 Node/MySQL/nginx/pm2、建库账号、配置反代
node deploy.mjs         # 上传代码、安装依赖、建表、种子数据、启动服务、冒烟验证
```

**前端无需任何改动**：所有请求使用相对路径 `/api`，nginx 与 Express 同域反代；服务器上 `nginx` 的 `server_name _` 也不绑定 IP。因此换 IP 后访问 `http://<新IP>/` 即可。

若只是 nginx 对外端口变化，改 `webPort`；后端端口变化改 `serverPort`（nginx 配置与 `.env` 中的 `PORT` 会由脚本同步重写）。数据库连接信息改 `db` 段，会同步写入服务器 `.env`。

## 二之二、★ 管理员 / 审核员口令修改入口

唯一需要改的地方：本机 `deploy/deploy.config.json` 的 `adminPassword`（管理员）与 `reviewerPassword`（文件审核员），或同名环境变量，改完执行 `node deploy/deploy.mjs`（会重写服务器 `.env` 的 `ADMIN_PASSWORD` / `REVIEWER_PASSWORD` 并重启服务）。

- 口令一律由部署者在本机指定，仓库与文档均不保存明文；见下方「部署时指定口令」。
- 两个登录入口在页面右上角（「管理员登录」/「审核员登录」），输入口令后服务端签发与**当前上传人姓名绑定**、且带角色与角色口令指纹的令牌，默认有效期 8 小时（`ADMIN_TOKEN_TTL_HOURS`）。管理员登录后自动具备审核权限；审核员仅可下载线下审核、登记审核结论与查看审核记录。
- `ADMIN_SECRET`（令牌签名密钥）由部署脚本首次生成随机值并保存在 `.env`，后续部署保持不变，避免已登录令牌因重新部署而失效；如需强制所有管理员重新登录，删除 `.env` 中该行再部署即可生成新密钥。
- 修改某一角色口令只会使**该角色**已签发令牌立即失效（payload 内含角色口令指纹），需重新登录；另一角色不受影响。
- 普通人员无需口令，但**必须先填写上传人**：姓名保存在浏览器 `localStorage`，所有请求通过 `X-User-Name` 传递，服务端缺失即返回 `401 USER_REQUIRED`。

## 二之三、部署时指定口令（首次部署必读）

仓库内只提供不含口令的 `deploy/deploy.config.example.json`，真实口令由部署者在本机指定，绝不写入版本库：



`deploy/ssh.mjs` 的 `loadConfig()` 按「环境变量 → deploy.config.local.json → deploy.config.json → example 模板」合并；未指定 SSH 口令时直接给出明确报错，不会静默使用默认口令。

## 三、常用运维命令（SSH 登录后）

```bash
pm2 status                         # 服务状态
pm2 logs bip-files --lines 100     # 查看日志
pm2 restart bip-files              # 重启
systemctl status mysql nginx       # 依赖服务
cd /opt/bip-files/server
npm run init-db                    # 幂等建表
npm run seed                       # 幂等种子（已有档案则跳过演示文件）
```

## 四、配置分层

| 层 | 文件 | 内容 |
|---|---|---|
| 部署编排（本地） | `deploy/deploy.config.json` | 目标 IP/SSH 账号/端口/数据库账号 |
| 运行时（服务器） | `server/.env` | `PORT` `DB_*` `DATA_DIR` `WEB_DIST` `MAX_FILE_SIZE` `BLOCKED_EXTENSIONS` `ADMIN_PASSWORD` `REVIEWER_PASSWORD` `ADMIN_SECRET` `ADMIN_TOKEN_TTL_HOURS` |
| 本地开发 | `server/.env`（由 `.env.example` 复制） | 同上，指向本地 MySQL |
| 前端开发代理 | `web/vite.config.ts` | `/api` → `http://127.0.0.1:8080` |

`.env` 可覆盖的配置项：端口、监听地址、MySQL 连接、数据目录、前端产物目录、上传大小上限（默认 50MB）、扩展名黑名单、管理员/审核员口令、签名密钥与令牌有效期。缺省上传人 `DEFAULT_USER` 仅用于脚本等非 HTTP 场景，HTTP 接口一律要求显式填写姓名。

## 五、备份要点

- 元数据：`mysqldump -u root bip_files > bip_files_$(date +%F).sql`
- 文件：`tar czf blobs_$(date +%F).tar.gz -C /opt/bip-files/server/data blobs`
- 两者需同时备份，`file_versions.stored_path` 与磁盘文件一一对应。

## 六、网卡与静态 IP（修改入口）

服务器 Ubuntu 26.04 使用 `systemd-networkd`（netplan 生成器），网络配置的**唯一真相源**是 `/etc/netplan/00-installer-config.yaml`：

| 网卡 | 地址 | 说明 |
|---|---|---|
| `ens33` | `192.168.3.166/24`（DHCP 租约） | 原网卡，承担默认路由 `192.168.3.254` 与 DNS |
| `ens160` | `192.168.11.80/24`（静态） | 2026-12-26 新增网卡，`dhcp4/dhcp6: false`、`optional: true`，**不设网关**，避免产生双默认路由 |

配置片段：

```yaml
    ens160:
      dhcp4: false
      dhcp6: false
      addresses:
        - 192.168.11.80/24
      optional: true
```

**后期改 IP 的步骤**（只改这一处，前端零改动：页面用相对 `/api`，nginx 监听全部地址，`server_name _`）：

```bash
cp -a /etc/netplan/00-installer-config.yaml /etc/netplan/00-installer-config.yaml.bak-$(date +%F)
vi /etc/netplan/00-installer-config.yaml          # 改 addresses
/usr/sbin/netplan get all                         # 校验 YAML
/usr/sbin/netplan generate                        # 生成 /run/systemd/network/10-netplan-ens160.network
networkctl reload && networkctl reconfigure ens160 # 只重配该网卡，不动 ens33
ip -br addr; ip route                             # 验证
```

注意：`netplan generate` 后必须 `networkctl reload`，否则 networkd 仍沿用旧的 `.network` 文件；不要执行 `netplan apply`，它会重配全部网卡、可能打断当前 SSH 所用链路。开机时 `/usr/lib/systemd/system-generators/netplan` 会自动重新生成配置，因此重启后静态地址依旧生效。原始配置备份：`/etc/netplan/00-installer-config.yaml.bak-20261226_025531`、`/opt/bip-files/backup/network/`。

若以后要把应用入口整体切到新 IP，改 `deploy/deploy.config.json` 的 `host` 后重跑 `node deploy/deploy.mjs` 即可。

## 七、审核功能上线验证（2026-12-26）

- 部署前备份：`/opt/bip-files/backup/20261226_041514/`（MySQL 全库 dump + blobs 归档）。
- 部署后 `node deploy/smoke-test.mjs` 端到端联调 **119 通过 / 0 失败**，其中审核专项 27 项：审核员登录与权限边界、令牌姓名/角色绑定、下载线下审核、三态结论、不通过原因与修改要求必填、归档档案不可审核、审核留痕、按状态筛选、管理员自动具备审核权限、追加版本自动重置、审核状态统计与 revision 指纹联动。
- 联调数据全部清理；生产库 0 档案 / 0 版本 / 0 审核留痕，字典 45 项（9 模块 / 7 阶段 / 29 部门，含二级部门）保持用户已配置内容不变。
- 幂等迁移：`files` 审核字段与 `review_logs` 表由 `npm run init-db`（服务启动时也会执行）自动补齐，存量档案默认「待审核」，无需手工改库。
