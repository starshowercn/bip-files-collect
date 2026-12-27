# 裸机部署方案（Windows / Linux / macOS）

> 适用对象：在一台**未安装任何运行环境的干净机器**上，从操作系统自带工具开始，完整部署「用友 BIP 系统初始化资料收集平台」。
>
> 适用版本：本文档对应当前代码（`bip-files-server 1.0.0` / `bip-files-web 1.0.0`，含文件审核员与审核状态功能）。
>
> 与现有脚本的关系：`deploy/setup-server.mjs` + `deploy/deploy.mjs` 是**已封装好的 Ubuntu 远程一键部署**（SSH 到 192.168.3.166，见 [`DEPLOY.md`](DEPLOY.md)）；本文档是**不依赖 SSH、不依赖现成环境、跨操作系统**的手工裸机部署方案，也可作为该脚本每一步的原理说明。

---

## 0. 方案速览

### 0.1 部署架构

```
浏览器 ──http(s)──> [可选反向代理 nginx / IIS ARR / Caddy:80]
                          │  proxy_pass / (client_max_body_size 100m)
                          ▼
                    Express (Node.js, 默认 8080)
                    ├── 静态托管 web/dist/index.html + assets
                    ├── /api/*  业务接口
                    └── storageService → <DATA_DIR>/blobs|tmp|trash
                          │  mysql2
                          ▼
                    MySQL 8.4 (127.0.0.1:3306, bip_files, utf8mb4)
```

前端所有请求使用**相对路径 `/api`**，因此换 IP、换域名、换端口都无需改前端代码；`express.static(WEB_DIST)` 与 `app.get('*')` 兜底保证 SPA 路由与页面同域。

### 0.2 两种运行模式（二选一）

| 模式 | 说明 | 适用 |
|---|---|---|
| **A. 单进程直出（推荐先验证）** | `HOST=0.0.0.0`、`PORT=80`（或 8080），Express 同时提供页面与 API | 内网小规模、快速验收、Windows/macOS 开发机 |
| **B. 反向代理（生产推荐，与现网一致）** | `HOST=127.0.0.1`、`PORT=8080`，nginx/IIS 监听 80 反代 | 正式上线、需要 HTTPS、需要上传体积限制与访问日志 |

> Linux/macOS 监听 1024 以下端口需管理员权限（或 `CAP_NET_BIND_SERVICE`），因此模式 A 在类 Unix 上更省事的做法是 `PORT=8080` 直接访问，或采用模式 B。

### 0.3 七步流程

| # | 步骤 | 关键命令 / 产物 | 验收点 |
|---|---|---|---|
| 1 | 准备裸机与网络 | 端口、防火墙、目录 | 端口未被占用 |
| 2 | 安装 Node.js 与 MySQL 8.4 | `node -v` / `mysql --version` | Node ≥22，MySQL 8.4.x |
| 3 | 建库与账号 | `CREATE DATABASE ... utf8mb4` | `mysql -u bipfiles -p -h 127.0.0.1 bip_files -e "SELECT 1"` |
| 4 | 放置代码与 `.env` | `server/.env`（权限 600） | 配置齐全、`ADMIN_SECRET` 非空 |
| 5 | 依赖 / 建表 / 种子 / 前端构建 | `npm install --omit=dev`、`npm run init-db`、`npm run seed`、`npm run build` | 表齐全、`web/dist/index.html` 存在 |
| 6 | 启动并配置为开机自启 | systemd / launchd / NSSM | 重启后自动运行 |
| 7 | 验收、备份、加固 | 冒烟清单 | 见第 8、11 节 |

### 0.4 一键脚本（`deploy/bare-metal-setup.mjs`）

上面七步已整理成**一份跨三平台的 Node 脚本**，脚本自动识别 `win32` / `linux`（apt 或 dnf 系）/ `darwin`，按平台调用对应安装与服务命令；各步骤幂等，已完成的自动 `SKIP`，不覆盖 `server/data`、不重置已有 `ADMIN_SECRET`、不清理任何档案数据。

```bash
# 唯一前置：机器已装 Node.js 22 LTS（脚本自身用 Node 运行）
cd <APP_DIR>
node deploy/bare-metal-setup.mjs --dry-run     # 先预览将要执行的命令（零改动）
node deploy/bare-metal-setup.mjs               # 正式一键部署
```

常用参数：

| 参数 | 默认 | 说明 |
|---|---|---|
| `--app-dir=<path>` | 脚本上级目录（项目根） | 代码放置位置 |
| `--port=<n>` / `--host=<addr>` | `8080` / `0.0.0.0` | `--port=80` 需管理员/root；反代模式用 `--host=127.0.0.1` |
| `--db-user` / `--db-name` | `bipfiles` / `bip_files` | 只允许字母数字下划线 |
| `--db-password` / `--admin-password` / `--reviewer-password` | 随机生成 | 不提供则随机生成、写入 `.env` 并**只在控制台打印一次** |
| `--db-root-password=<pwd>` | 空 | Windows 的 MySQL root 通常需要；Linux/macOS 多为 auth_socket/空口令 |
| `--skip-service` | 关闭 | 不配置开机自启，只后台启动一次 |
| `--dry-run` / `--help` | 关闭 | 预览命令 / 查看完整帮助 |

脚本内部的平台映射（与本文第 2、6 节完全一致）：

| 平台 | 安装 MySQL | 启动数据库 | 开机自启 |
|---|---|---|---|
| Windows | `winget install -e --id Oracle.MySQL --silent ...` | `Get-Service -Name 'MySQL*' \| Start-Service` | NSSM（未安装时自动降级为后台进程并提示） |
| Linux apt 系 | `apt-get install -y mysql-server` | `systemctl enable --now mysql` | systemd unit `/etc/systemd/system/bip-files.service` |
| Linux dnf 系 | `dnf install -y mysql-server`（失败回退 `@mysql:8.4` / `mysql-community-server`） | `systemctl enable --now mysqld` | 同上 |
| macOS | `brew install mysql@8.4` | `brew services start mysql@8.4` | launchd `~/Library/LaunchAgents/cn.bip.files.plist` |

脚本收尾会自动检查 `GET /api/health`、页面入口（含权属声明元数据）与字典接口；随机口令与访问地址打印在最后，**请立即保存**。若 MySQL 发行版不是 8.4 LTS，脚本会告警但继续（项目在 8.4 验证）；若需要严格 8.4 LTS 官方仓库，按第 2 节手工添加仓库后再跑脚本（脚本检测到 8.4 会跳过安装）。

> 脚本只做「本机部署」，不含 nginx/IIS 反代配置（避免改动机器上已有的 Web 服务）；反代仍按 6.5 节配置。脚本也不会运行 `deploy/smoke-test.mjs`（该脚本依赖 SSH 且会写入联调数据），验收用第 7.1 节清单。

---

## 1. 环境与容量要求

### 1.1 硬件与操作系统

| 项 | 最低 | 推荐 | 说明 |
|---|---|---|---|
| CPU / 内存 | 2 核 / 4 GB | 4 核 / 8 GB | Node 单进程 + MySQL 同机 |
| 磁盘 | 50 GB 可用 | 按资料量估算 ×2 | 版本链**全量留存**，彻底删除先进 `trash`，需预留增长空间 |
| Windows | Windows 10 1809+ / Windows Server 2019+（x64） | Windows Server 2022 | 需管理员权限装服务 |
| Linux | Ubuntu 22.04+ / Debian 12+ / RHEL 8+ / Rocky·Alma 9+（x86_64、arm64） | Ubuntu LTS | systemd |
| macOS | macOS 13+（Apple Silicon / Intel） | macOS 14+ | Homebrew + launchd |
| 网络 | 固定内网 IP 或可解析主机名 | 固定 IP | 客户端浏览器可达 80/8080 |

### 1.2 软件依赖（无 Docker、无 Redis、无对象存储）

| 组件 | 版本 | 用途 | 备注 |
|---|---|---|---|
| Node.js | **22 LTS（项目验证版本）**；24/26 LTS 需自行回归 | 运行 Express、构建 Vite | 需 ≥22（Vite 7 要求 Node 20.19+/22.12+） |
| npm | 随 Node 附带 | 依赖安装 | — |
| MySQL Server | **8.4 LTS** | 元数据与字典 | 必须 `utf8mb4` / `utf8mb4_unicode_ci`；`caching_sha2_password` 已由 `allowPublicKeyRetrieval: true` 兼容 |
| nginx / IIS ARR / Caddy | 任选其一，仅模式 B 需要 | 反向代理、HTTPS | 现网用 nginx |
| pm2 / NSSM | 任选其一 | 进程守护、开机自启 | Linux 用 pm2 或 systemd；Windows 用 NSSM；macOS 用 launchd |

### 1.3 端口与路径清单

| 端口 | 绑定 | 说明 |
|---|---|---|
| 3306 | 127.0.0.1 / localhost | MySQL，**不要对公网开放** |
| 8080 | 127.0.0.1（模式 B）或 0.0.0.0（模式 A） | Express（`PORT`） |
| 80 / 443 | 0.0.0.0 | 对外访问（反代或直出） |
| 5173 | 127.0.0.1 | 仅本地开发 `vite dev`，生产不需要 |

**统一用 `<APP_DIR>` 指代应用根目录**：Linux/macOS 建议 `/opt/bip-files`，Windows 建议 `C:\bip-files`（**路径不要含中文或空格**）。

```
<APP_DIR>/
├── server/                 后端源码
│   ├── .env                运行时配置（权限 600）
│   ├── src/
│   ├── scripts/
│   └── data/                默认 DATA_DIR
│       ├── blobs/            版本文件（按 fileId/vN 分目录）
│       ├── tmp/              上传临时文件
│       └── trash/           彻底删除后的宽限期文件
├── web/dist/                前端构建产物（WEB_DIST）
├── logs/                    服务日志
└── backup/                 备份（MySQL dump + blobs 归档）
```

---

## 2. 分平台环境安装

### 2.1 Windows 10/11 / Windows Server

以**管理员**打开 PowerShell（Windows Terminal）。

```powershell
# 1) Node.js 22 LTS（winget 的 OpenJS.NodeJS.LTS 指向当前最新 LTS，
#    如需严格锁定 22，先 winget show -e --id OpenJS.NodeJS.LTS --versions 查可用版本再加 --version <版本号>，
#    或直接从 nodejs.org 下载 Node 22 LTS 的 .msi 安装）
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements

# 2) MySQL 8.4 LTS（winget 包当前对应 8.4.x，静默安装）
winget install -e --id Oracle.MySQL --silent --accept-package-agreements --accept-source-agreements

# 3) 验证（winget 安装后需重开终端以刷新 PATH）
node -v
npm -v
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" --version
Get-Service | Where-Object { $_.Name -like 'MySQL*' }
```

要点：
- MySQL Installer 若走图形向导，选择 **Server only / 8.4.x**、设置 root 口令、勾选「Start the MySQL Server at System Startup」，服务名通常为 `MySQL84`。
- 客户端不在 PATH 时，用完整路径 `"C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"`，或把该目录加入系统 `Path`。
- **Windows 无需特权即可监听 80 端口**；若 80 被 IIS/其它站点占用，改用 8080 或模式 B 的 IIS ARR。

防火墙放行（模式 A 用 80 或 8080；模式 B 用 80）：

```powershell
New-NetFirewallRule -DisplayName "BIP Files Web" -Direction Inbound -Protocol TCP -LocalPort 80,8080 -Action Allow
# 等价的老式写法：
# netsh advfirewall firewall add rule name="BIP Files Web" dir=in action=allow protocol=TCP localport=80,8080
```

### 2.2 Linux（Ubuntu / Debian）

```bash
# 1) Node.js 22：Ubuntu 24.04+/26.04 自带版本通常已够；否则用 NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v && npm -v

# 2) MySQL 8.4 LTS：添加 Oracle 官方 APT 仓库（包名随官方更新，
#    以 https://dev.mysql.com/downloads/repo/apt/ 为准）
wget https://dev.mysql.com/get/mysql-apt-config_0.8.40-1_all.deb
sudo dpkg -i mysql-apt-config_0.8.40-1_all.deb   # 交互界面中选 mysql-8.4-lts → Ok
sudo apt-get update
sudo apt-get install -y mysql-server              # 安装过程设置 root 口令
sudo systemctl enable --now mysql
mysql --version
sudo systemctl is-active mysql
```

> RHEL / Rocky / Alma / CentOS Stream：改用 Oracle Yum 仓库 `mysql84-community-release`，`sudo dnf install -y mysql-community-server`，服务名是 `mysqld`（`systemctl enable --now mysqld`）；Node.js 用 `dnf module install nodejs:22` 或 NodeSource RPM 脚本。

```bash
# 3) 可选：nginx（模式 B）
sudo apt-get install -y nginx
sudo systemctl enable --now nginx

# 4) 防火墙
sudo ufw allow 80/tcp        # Ubuntu；RHEL 系：sudo firewall-cmd --add-service=http --permanent && sudo firewall-cmd --reload
```

SELinux（RHEL 系启用时）若反代报 502，需 `sudo setsebool -P httpd_can_network_connect 1` 或放行对应端口类型。

### 2.3 macOS

```bash
# 1) Homebrew（未安装时）
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# 2) Node.js 22 与 MySQL 8.4 LTS
brew install node@22
brew install mysql@8.4

# mysql@8.4 是 keg-only，需显式加入 PATH
echo 'export PATH="$(brew --prefix node@22)/bin:$(brew --prefix mysql@8.4)/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
node -v
$(brew --prefix mysql@8.4)/bin/mysql --version

# 3) 启动数据库并注册为登录时自启（launchd）
brew services start mysql@8.4
brew services list            # mysql@8.4 应为 started

# 4) 全新 Homebrew 安装默认 root 无口令，先加固
$(brew --prefix mysql@8.4)/bin/mysql_secure_installation
```

要点：
- Homebrew 的 `mysql@8.4` 默认**只允许 localhost 连接**、root 初始无口令；加固后按第 3 节建应用账号。
- 若存在 `/etc/my.cnf` 或 `/etc/mysql/my.cnf` 残留，可能干扰 Homebrew 启动，检查 `brew services list` 与错误日志。
- **macOS 监听 80 端口需要 root**（`sudo node src/server.js`），生产建议模式 B（nginx 监听 80 → 127.0.0.1:8080），或直接用 8080。

---

## 3. 数据库初始化（三平台通用）

把下面 SQL 保存为 `init-bip.sql`，用管理员账号连接 MySQL 后执行（`<DB_PASSWORD>` 自行生成强口令，勿使用本文档示例值）：

```sql
CREATE DATABASE IF NOT EXISTS bip_files
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'bipfiles'@'localhost'  IDENTIFIED BY '<DB_PASSWORD>';
CREATE USER IF NOT EXISTS 'bipfiles'@'127.0.0.1' IDENTIFIED BY '<DB_PASSWORD>';
GRANT ALL PRIVILEGES ON bip_files.* TO 'bipfiles'@'localhost';
GRANT ALL PRIVILEGES ON bip_files.* TO 'bipfiles'@'127.0.0.1';
FLUSH PRIVILEGES;
```

调用方式：

```bash
# Linux / macOS
mysql -u root -p < init-bip.sql
# 或交互执行
mysql -u root -p -e "SELECT VERSION();"

# Windows（PowerShell）
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" -u root -p < init-bip.sql
```

验证应用账号可用：

```bash
mysql -u bipfiles -p -h 127.0.0.1 bip_files -e "SELECT VERSION(), @@character_set_database, @@collation_database;"
```

> - 账号**只需本机访问**；勿创建 `'bipfiles'@'%'`。
> - 生产最小权限可细化为 `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES`（`initSchema()` 会建表、加列、加索引），但首次部署建议先用 `ALL PRIVILEGES ON bip_files.*` 跑通再收紧并回归。
> - `utf8mb4_unicode_ci` 是中文文件名、部门名正确排序与同名判定的前提，不要用 `latin1`。
> - MySQL 8 的 `caching_sha2_password` 已由 `server/src/db/index.js` 的 `allowPublicKeyRetrieval: true` 兼容，无需改认证插件。

---

## 4. 代码放置与 `.env` 配置

### 4.1 放置代码

从项目仓库/交付包复制以下目录到 `<APP_DIR>`（**必须保持 `server/` 与 `web/` 的相对关系**，或显式设置 `WEB_DIST` 绝对路径）：

```
<APP_DIR>/server/     ← 后端全部源码（含 src、scripts、package.json）
<APP_DIR>/web/        ← 前端源码（生产只需 web/dist，但建议保留源码便于重新构建）
```

```bash
# Linux / macOS 示例
sudo mkdir -p /opt/bip-files/{logs,backup}
sudo chown -R $USER /opt/bip-files      # 或专门建 bipfiles 系统用户
```

```powershell
# Windows 示例
New-Item -ItemType Directory -Force -Path C:\bip-files\logs, C:\bip-files\backup
```

### 4.2 生成 `.env`

复制 `server/.env.example` 为 `server/.env`，按下列模板填写。**所有键名必须完全一致**（`REVIEWER_PASSWORD` 是审核员口令，不要写错）：

```dotenv
# ── HTTP 服务 ──────────────────────────────
PORT=8080
HOST=127.0.0.1            # 模式 B（反代）；模式 A 直出改 0.0.0.0，PORT 可设 80

# ── MySQL ──────────────────────────────────
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=bipfiles
DB_PASSWORD=<DB_PASSWORD>
DB_NAME=bip_files

# ── 目录（留空则用默认 server/data 与 ../web/dist）──
DATA_DIR=/opt/bip-files/server/data
WEB_DIST=/opt/bip-files/web/dist
# Windows 示例（路径中的反斜杠建议写为正斜杠或加引号）：
# DATA_DIR=C:/bip-files/server/data
# WEB_DIST=C:/bip-files/web/dist

# ── 上传限制 ──────────────────────────────
MAX_FILE_SIZE=52428800    # 50MB；反代侧 client_max_body_size 需 ≥ 此值
BLOCKED_EXTENSIONS=.exe,.bat,.cmd,.sh,.dll,.msi,.scr,.com,.pif,.js,.jar
DEFAULT_USER=anonymous    # 仅脚本场景；HTTP 一律要求 X-User-Name

# ── 角色口令与令牌 ─────────────────────────
ADMIN_PASSWORD=<管理员口令>
REVIEWER_PASSWORD=<审核员口令>
ADMIN_TOKEN_TTL_HOURS=8
ADMIN_SECRET=<32 字节以上随机十六进制串>
```

生成 `ADMIN_SECRET`：

```bash
# Linux / macOS
openssl rand -hex 32
```

```powershell
# Windows
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

配置要点：

| 键 | 必填 | 说明 |
|---|---|---|
| `PORT` / `HOST` | 是 | 反代模式固定 `8080` / `127.0.0.1`；直出模式 `80` / `0.0.0.0` |
| `DB_*` | 是 | 与第 3 节一致 |
| `DATA_DIR` / `WEB_DIST` | 建议显式 | 避免服务化后工作目录不同导致路径漂移；`DATA_DIR` 下自动创建 `blobs/tmp/trash` |
| `ADMIN_PASSWORD` / `REVIEWER_PASSWORD` | 建议 | 留空则对应登录入口关闭，管理员自动具备审核权限 |
| `ADMIN_SECRET` | **必须** | 令牌签名密钥；升级时保持不变，轮换会使所有已登录角色重新登录 |
| `SEED_DEMO` | 可选 | `0` = 只初始化字典、不注入演示档案（生产建议 0） |

**文件权限**：

```bash
chmod 600 /opt/bip-files/server/.env      # Linux / macOS
```

```powershell
icacls C:\bip-files\server\.env /inheritance:r /grant:r "$($env:USERNAME):(F)"   # Windows
```

---

## 5. 依赖安装、建表、种子与前端构建

以下命令在 `<APP_DIR>` 下执行；Windows 把 `/` 换成 `\` 即可（npm 命令完全一致）。

```bash
# 1) 后端依赖（生产只装 dependencies）
cd <APP_DIR>/server
npm install --omit=dev

# 2) 幂等建表与迁移（也会在服务启动时自动执行）
npm run init-db
# 期望输出：[init-db] 已执行 N 条 DDL，数据库 127.0.0.1:3306/bip_files

# 3) 初始化字典（9 模块 / 7 阶段 / 默认部门），SEED_DEMO=0 时不注入演示档案
npm run seed

# 4) 前端构建
cd <APP_DIR>/web
npm install
npm run build
# 产物 web/dist/index.html + assets/index-*.js|css
```

验证建表：

```bash
mysql -u bipfiles -p -h 127.0.0.1 bip_files -e "SHOW TABLES; SELECT type, COUNT(*) FROM dictionaries GROUP BY type;"
```

应包含 `dictionaries`、`files`、`file_versions`、`purge_logs`、`review_logs` 五张表；字典数量约 9 模块 / 7 阶段 / N 部门。

---

## 6. 启动与开机自启

### 6.1 首次前台验证（三平台通用）

```bash
cd <APP_DIR>/server
node src/server.js
# 期望日志：
# [bip-files] 服务已启动 http://127.0.0.1:8080
# [bip-files] 数据库 127.0.0.1:3306/bip_files
# [bip-files] 文件仓库 <DATA_DIR>/blobs
curl -i http://127.0.0.1:8080/api/health
curl -i http://127.0.0.1:8080/            # 应返回含 copyright/author meta 的 index.html
```

确认后用 `Ctrl+C` 停止，再配置服务化。

### 6.2 Linux：systemd unit（也可用 pm2）

创建 `/etc/systemd/system/bip-files.service`：

```ini
[Unit]
Description=BIP Files Server (Express)
After=network-online.target mysql.service
Wants=network-online.target mysql.service

[Service]
Type=simple
User=bipfiles
Group=bipfiles
WorkingDirectory=/opt/bip-files/server
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
StandardOutput=append:/opt/bip-files/logs/out.log
StandardError=append:/opt/bip-files/logs/err.log
# 端口 <1024 且不用反代时才需要：
# AmbientCapabilities=CAP_NET_BIND_SERVICE
# 安全加固（可选）：
# NoNewPrivileges=true
# PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd -r -s /usr/sbin/nologin bipfiles 2>/dev/null || true
sudo chown -R bipfiles:bipfiles /opt/bip-files
sudo systemctl daemon-reload
sudo systemctl enable --now bip-files
sudo systemctl status bip-files
journalctl -u bip-files -f
```

> RHEL 系把 `After/Wants` 中的 `mysql.service` 改成 `mysqld.service`；`ExecStart` 用 `which node` 的实际路径。
> 若沿用现网 pm2 方式：`npm i -g pm2 && pm2 start src/server.js --name bip-files --time && pm2 save && pm2 startup`（按提示执行生成的命令）。

### 6.3 macOS：launchd plist

创建 `~/Library/LaunchAgents/cn.bip.files.plist`（**必须写绝对路径**，launchd 不展开 `~` 或 `$(brew --prefix)`）：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>cn.bip.files</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>/opt/bip-files/server/src/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>/opt/bip-files/server</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/opt/bip-files/logs/out.log</string>
  <key>StandardErrorPath</key><string>/opt/bip-files/logs/err.log</string>
</dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/cn.bip.files.plist
launchctl list | grep cn.bip.files
tail -f /opt/bip-files/logs/out.log
# 停止 / 卸载：launchctl unload ~/Library/LaunchAgents/cn.bip.files.plist
```

> Intel Mac 的 Homebrew 前缀是 `/usr/local`，把 `/opt/homebrew/bin/node` 换成实际 `which node` 结果。
> 数据库由 `brew services start mysql@8.4` 注册为 launchd 服务，会随登录自启；若要求「开机未登录也运行」，需改用 `sudo brew services`（不推荐）或 Linux/Windows 服务器。

### 6.4 Windows：NSSM 服务（推荐）

以**管理员**打开 PowerShell/CMD，解压 [NSSM](https://nssm.cc/download) 到 `C:\Tools\nssm\win64`：

```cmd
C:\Tools\nssm\win64\nssm.exe install bip-files "C:\Program Files\nodejs\node.exe" "C:\bip-files\server\src\server.js"
C:\Tools\nssm\win64\nssm.exe set bip-files AppDirectory C:\bip-files\server
C:\Tools\nssm\win64\nssm.exe set bip-files DisplayName "BIP Files Server"
C:\Tools\nssm\win64\nssm.exe set bip-files AppStdout C:\bip-files\logs\out.log
C:\Tools\nssm\win64\nssm.exe set bip-files AppStderr C:\bip-files\logs\err.log
C:\Tools\nssm\win64\nssm.exe set bip-files AppRotateFiles 1
C:\Tools\nssm\win64\nssm.exe set bip-files Start SERVICE_AUTO_START
C:\Tools\nssm\win64\nssm.exe start bip-files
sc query bip-files
```

要点：默认以 `Local System` 运行，需保证该账户对 `C:\bip-files`、`DATA_DIR` 有读写权限；`AppRotateFiles 1` 防止日志无限增长。备选方案：

- **任务计划程序**：触发器「计算机启动时」，操作 `node.exe` 参数 `C:\bip-files\server\src\server.js`，起始目录 `C:\bip-files\server`，勾选「不管用户是否登录都要运行」。
- **pm2**：`npm i -g pm2 pm2-windows-startup` → `pm2-startup install` → `pm2 start src/server.js --name bip-files` → `pm2 save`（Windows 上稳定性不如 NSSM）。

### 6.5 可选：反向代理配置（模式 B）

**nginx**（与现网一致，`/etc/nginx/sites-available/bip-files`，`sites-enabled/default` 需移除）：

```nginx
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 100m;          # 必须 ≥ MAX_FILE_SIZE
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

**IIS（Windows Server）**：安装 ARR + URL Rewrite，启用 Proxy，新建「入站规则」把 `^api/(.*)` 与页面请求重写到 `http://127.0.0.1:8080/{R:0}`；同时把「请求筛选 → 允许的最大内容长度」设为 ≥ 52428800 字节，否则大文件上传会被 IIS 拦截。

**Caddy（跨平台，自动 HTTPS）**：`Caddyfile` 写 `reverse_proxy 127.0.0.1:8080`，Caddy 自身处理 80/443。

> HTTPS 时前端仍用相对 `/api`，无需改动；只需在反代层终结 TLS，并把 `X-Forwarded-Proto` 传下去。

---

## 7. 验收与冒烟测试

### 7.1 手工验收清单

| # | 检查项 | 命令 / 操作 | 通过标准 |
|---|---|---|---|
| 1 | 数据库连通 | `mysql -u bipfiles -p -h 127.0.0.1 bip_files -e "SHOW TABLES"` | 5 张表 |
| 2 | 健康检查 | `curl http://127.0.0.1:8080/api/health` | `code:0`、`data.status:"UP"` |
| 3 | 页面入口 | 浏览器打开 `http://<IP或域名>/` | 出现「初始化资料台账」 |
| 4 | 权属声明 | 查看页面底部 | `著作权属：Lin XueSong · © 2026 保留所有权利` |
| 5 | 字典 | `curl -H "X-User-Name: tester" http://127.0.0.1:8080/api/meta/dictionaries` | 9 模块 / 7 阶段 / 部门 |
| 6 | 身份必填 | `curl -i http://127.0.0.1:8080/api/files` | `401 USER_REQUIRED` |
| 7 | 上传人 | 首次打开填写姓名 | 右上角显示「上传人：xxx」 |
| 8 | 上传 | 上传含中文名文件、选模块/阶段/部门 | 列表出现、落盘 `<DATA_DIR>/blobs/<fileId>/v1/` |
| 9 | 同名升版 | 同模块+阶段+部门+同名再传 | `currentVersion` 变 2，版本历史可下载 |
| 10 | 下载 | 点「下载」 | 文件名中文正确、内容一致 |
| 11 | 角色权限 | 右上角管理员/审核员登录 | 管理员可见字典维护；审核员可下载线下审核并登记结论；普通人员无这些入口 |
| 12 | 审核状态 | 审核不通过 → 上传新版本 | 新版本自动回到「待审核」，原因与修改要求可在审核记录查看 |
| 13 | 归档/恢复/彻底删除 | 管理员操作 | 归档箱可见、可恢复、彻底删除写入 `purge_logs` 与 `trash` |
| 14 | 自动刷新 | 另一浏览器上传文件 | 10 秒内本页自动刷新并弹出提示 |
| 15 | 重启自愈 | 重启操作系统 | 服务与数据库自动启动，页面可访问 |

### 7.2 自动化冒烟脚本（仅远程 Linux 部署适用）

`deploy/smoke-test.mjs` 覆盖 119 项端到端断言（含审核专项），但它**依赖 SSH 连接去清理测试数据**，因此只在已配置 `deploy/deploy.config.json` 且目标机可 SSH 时使用：

```bash
cd deploy
node smoke-test.mjs
# 期望：=== 结果：119 通过 / 0 失败 ===
```

> 脚本会真实写入联调数据并在 `[11] 清理联调数据` 步骤删除；**不要在有重要台账数据的生产机上随意运行**，或先做完整备份。裸机部署请用 7.1 的手工清单验收。

---

## 8. 备份、恢复、升级与回滚

### 8.1 备份（元数据 + 文件必须成对）

```bash
# Linux / macOS
mysqldump -u root -p --single-transaction --routines bip_files > <APP_DIR>/backup/bip_files_$(date +%F_%H%M).sql
tar czf <APP_DIR>/backup/blobs_$(date +%F_%H%M).tar.gz -C <APP_DIR>/server/data blobs
```

```powershell
# Windows
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqldump.exe" -u root -p --single-transaction bip_files > C:\bip-files\backup\bip_files_$(Get-Date -Format yyyyMMdd_HHmm).sql
Compress-Archive -Path C:\bip-files\server\data\blobs -DestinationPath C:\bip-files\backup\blobs_$(Get-Date -Format yyyyMMdd_HHmm).zip
```

`file_versions.stored_path` 与磁盘文件一一对应，**只备份数据库或只备份 blobs 都无法完整恢复**。建议每日 dump + 每周 blobs 全量，并定期演练恢复。

### 8.2 恢复

1. 停应用服务（systemd / launchctl / `nssm stop`）；
2. `mysql -u root -p bip_files < dump.sql`（库存在时先清空或重建）；
3. 解压 blobs 归档回 `DATA_DIR/blobs`，保持目录层级与属主；
4. 启动服务 → 走 7.1 清单第 2、8、9、10 项。

### 8.3 升级

```bash
# 0) 备份（8.1）
# 1) 停服务
# 2) 覆盖 server/ 源码、web/ 源码（保留 server/.env 与 server/data）
cd <APP_DIR>/server && npm install --omit=dev && npm run init-db && npm run seed
cd <APP_DIR>/web && npm install && npm run build
# 3) 启动服务，按 7.1 复验
```

要点：`initSchema()` 幂等，**不要**手工改表；`ADMIN_SECRET` 保持不变，避免已登录令牌失效；字典与档案数据不会被 `seed` 覆盖（`INSERT IGNORE`，有档案时跳过演示数据）。

### 8.4 回滚

停服务 → 用 8.2 的 dump 与 blobs 恢复 → 换回上一版 `server/` 与 `web/dist/` → 启动。若升级涉及不可逆的表结构变更，回滚前需先确认旧版代码能否读写当前表结构（本项目的迁移均为「加列 / 加表 / 加索引」，旧版可容忍新增列）。

### 8.5 卸载

停服务并移除服务定义（`systemctl disable --now bip-files` / `launchctl unload` / `nssm remove bip-files confirm`）→ 删除 `<APP_DIR>` 前**先备份** → `DROP DATABASE bip_files;` 与 `DROP USER`（按需）。

---

## 9. 故障排查矩阵

| 现象 | 常见原因 | 处理 |
|---|---|---|
| 启动报 `ER_ACCESS_DENIED_ERROR` | `.env` 的 `DB_*` 与建库账号不一致 | 用第 3 节验证账号；注意 `@'localhost'` 与 `@'127.0.0.1'` 是两个账号 |
| 启动报公钥检索相关错误 | MySQL 8 `caching_sha2_password` | 项目已内置 `allowPublicKeyRetrieval: true`；确认使用本仓库 `db/index.js` |
| 页面 502 / 静态资源 404 | 反代端口、`WEB_DIST` 或工作目录不对 | `curl 127.0.0.1:8080/api/health`；`.env` 显式写 `WEB_DIST` 绝对路径 |
| 上传 413 | nginx `client_max_body_size` / IIS 请求筛选小于 50MB | 设为 ≥100m；后端上限由 `MAX_FILE_SIZE` 控制 |
| 中文文件名乱码 | 早期 multer 未按 UTF-8 解析 | 项目已在 `middleware/upload` 中用 `defParamCharset:'utf8'` 处理 |
| 中文姓名 401 | HTTP 头未编码 | 客户端须 `encodeURIComponent(姓名)`，见 `api/client.ts` |
| `status=all` 且无其它条件时 500 | 旧版 `buildWhere` 生成空 WHERE | 已修复；如自改代码请回归 |
| 重启后字典/演示档案异常 | `SEED_DEMO` 未设为 0 | 生产固定 `SEED_DEMO=0`，`seed` 幂等 |
| 归档箱看不到文件 / 误归档 | 归档为软删 | 用「归档箱 → 恢复」，或管理员彻底删除（进 `trash` + `purge_logs`） |
| 管理员/审核员登录入口消失 | 口令留空 | `.env` 的 `ADMIN_PASSWORD` / `REVIEWER_PASSWORD` 非空后重启 |
| 登录后立刻失效 | `ADMIN_SECRET` 被重新生成 | 升级时保留 `.env` 中该值；改口令只会使对应角色令牌失效 |
| 端口被占用 | 80/8080/3306 冲突 | `netstat -ano \| findstr :8080`（Win）/ `ss -ltnp`（Linux/macOS 用 `lsof -i :8080`） |
| macOS 80 端口 `EACCES` | 低端口需 root | 用 8080 或 nginx/Caddy 反代 |
| macOS `mysql: command not found` | `mysql@8.4` keg-only | `export PATH="$(brew --prefix mysql@8.4)/bin:$PATH"` |
| Windows 服务启动即退出 | NSSM 中 node 路径 / 工作目录 / `.env` 权限错 | 看 `logs/err.log` 与事件查看器，核对 `AppDirectory` |
| 数据库有记录但下载 404 | blobs 与数据库不一致（备份只做了一半） | 按 8.2 成对恢复 |
| 审核字段/部门层级缺失 | 老库未迁移 | `npm run init-db`（服务启动也会执行 `initSchema()` 幂等补列/索引） |
| Linux 改 IP 后访问不到 | netplan / 网关 | 见 [`DEPLOY.md`](DEPLOY.md) 第六节；前端无需改 |

---

## 10. 安全加固清单

- [ ] `.env` 权限 600（Linux/macOS）/ 仅管理员与运行账户可读（Windows），**不进版本库**。
- [ ] 更换所有示例口令：MySQL `bipfiles`、`ADMIN_PASSWORD`、`REVIEWER_PASSWORD`；`ADMIN_SECRET` 用随机 32 字节。
- [ ] MySQL 只监听 127.0.0.1，账号限定 `@'localhost'` / `@'127.0.0.1'`；防火墙只放行 80/443（及必要 SSH）。
- [ ] 模式 B 下 Express 只监听 127.0.0.1:8080，不直接暴露。
- [ ] 生产启用 HTTPS（nginx / Caddy / IIS），`X-Forwarded-Proto` 透传。
- [ ] 保留 `BLOCKED_EXTENSIONS` 黑名单与 `MAX_FILE_SIZE` 限制；反代层同步限制体积。
- [ ] 日志落盘并轮转（systemd append / NSSM AppRotateFiles / launchd + newsyslog），定期查看 `purge_logs` 与 `review_logs`。
- [ ] 按第 8 节做定时备份与恢复演练；`trash` 目录设定清理宽限期后再物理删除。
- [ ] 定期更新 Node.js / MySQL 安全补丁，升级前先备份并跑 7.1 验收清单。

---

## 附录 A 三平台差异速查

| 项 | Windows | Linux | macOS |
|---|---|---|---|
| 安装 Node | `winget install OpenJS.NodeJS.LTS`（锁 22 加 `--version`） | NodeSource / 发行版仓库 / `dnf module` | `brew install node@22` |
| 安装 MySQL 8.4 | `winget install Oracle.MySQL` 或 MSI | MySQL APT/YUM 官方仓库，选 `mysql-8.4-lts` | `brew install mysql@8.4`（keg-only） |
| 数据库服务 | Windows 服务 `MySQL84` | `systemctl enable --now mysql`（RHEL 为 `mysqld`） | `brew services start mysql@8.4` |
| 应用开机自启 | **NSSM**（或任务计划程序 / pm2-startup） | **systemd unit**（或 pm2 + `pm2 startup`） | **launchd plist**（`~/Library/LaunchAgents`） |
| 低端口(80) | 无需特权 | 需 root / `CAP_NET_BIND_SERVICE` | 需 root |
| 反向代理 | IIS + ARR / nginx for Windows / Caddy | nginx（现网方案） | nginx / Caddy |
| 防火墙 | `New-NetFirewallRule` | `ufw` / `firewall-cmd` | 系统「防火墙」/ `pf`（一般默认放行） |
| 配置文件权限 | `icacls` | `chmod 600` | `chmod 600` |
| 路径分隔符 | `C:\bip-files`（`.env` 中建议写 `C:/bip-files`） | `/opt/bip-files` | `/opt/bip-files` 或 `~/bip-files` |
| 换行符 | CRLF（源码请保持 UTF-8；`.env` 用 LF 更稳妥） | LF | LF |
| 现成一键脚本 | 不适用 | `deploy/setup-server.mjs` + `deploy/deploy.mjs`（Ubuntu + SSH） | 不适用 |

## 附录 B `.env` 最小可用示例（直出模式 A，Linux）

```dotenv
PORT=8080
HOST=0.0.0.0
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=bipfiles
DB_PASSWORD=change-me-strong
DB_NAME=bip_files
DATA_DIR=/opt/bip-files/server/data
WEB_DIST=/opt/bip-files/web/dist
MAX_FILE_SIZE=52428800
ADMIN_PASSWORD=change-me-admin
REVIEWER_PASSWORD=change-me-reviewer
ADMIN_TOKEN_TTL_HOURS=8
ADMIN_SECRET=<openssl rand -hex 32 的输出>
SEED_DEMO=0
```

## 附录 C 运维命令速查

| 动作 | Linux (systemd) | macOS (launchd) | Windows (NSSM) |
|---|---|---|---|
| 启动 | `sudo systemctl start bip-files` | `launchctl load ~/Library/LaunchAgents/cn.bip.files.plist` | `nssm start bip-files` |
| 停止 | `sudo systemctl stop bip-files` | `launchctl unload ...` | `nssm stop bip-files` |
| 状态 | `systemctl status bip-files` | `launchctl list \| grep cn.bip.files` | `sc query bip-files` |
| 日志 | `journalctl -u bip-files -f` | `tail -f <APP_DIR>/logs/out.log` | `Get-Content ...\logs\err.log -Wait` |
| 幂等建表 | `cd <APP_DIR>/server && npm run init-db` | 同左 | 同左 |
| 健康检查 | `curl 127.0.0.1:8080/api/health` | 同左 | `Invoke-RestMethod http://127.0.0.1:8080/api/health` |

## 附录 D 部署签收表

| 项目 | 填写 |
|---|---|
| 部署日期 / 操作人 | |
| 操作系统及版本 | |
| 主机 IP / 域名 / 访问地址 | |
| Node.js / MySQL 版本 | |
| 运行模式（A 直出 / B 反代） | |
| `DATA_DIR` / `WEB_DIST` 绝对路径 | |
| 备份位置与首次备份时间 | |
| 管理员 / 审核员口令保管人 | |
| 7.1 验收清单结果 | |
| 备注（已知差异/待办） | |
