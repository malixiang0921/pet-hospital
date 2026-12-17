# 安宠动物医院 · 宠物就诊预约挂号系统

Node.js + Express 全栈项目，前端原生 HTML/CSS/JS（无构建步骤），数据落地 JSON 文件（无需安装数据库）。

核心流程：**手机号免验证码登录 → 宠物档案（品种 / 年龄 / 性别选填）→ 科室 → 医生 → 时间 → 选档案或现场建档 → 提交预约**。

## 快速开始

```bash
git clone https://github.com/malixiang0921/pet-hospital.git
cd pet-hospital
npm install
npm start          # http://localhost:3000
```

输入任意合法手机号（如 `13800001111`）即可登录，首次登录自动建号，姓名选填。
改端口：`PORT=8080 npm start`；清空数据：删除 `data/db.json` 后重启。

## 一、手机号登录（免验证码）

- 只填 11 位手机号就能登录；首次登录自动创建账号，姓名选填（老账号未填姓名时也可补填一次）。
- 服务端签发 **HMAC-SHA256 签名 token**（`base64url(payload).signature`，payload 含 `uid / phone / exp`，有效期 7 天），有效期不依赖服务端会话表，重启不掉线。
- 前端把 token 存进 `localStorage`，所有请求带 `Authorization: Bearer <token>`，刷新页面自动恢复登录。
- token 缺失 / 被篡改 / 过期，接口统一返回 **401**；前端拦截 401 → 清除本地登录态 → 弹出登录框（当前页面不跳走，登录成功后原地继续）。
- 数据按账号隔离：宠物档案、预约、取消预约只能操作自己的数据；访问他人资源返回 **403**，资源不存在返回 **404**。

| 场景 | 状态码 |
| --- | --- |
| 未带 token / 签名错误 / 已过期 | 401 |
| 修改、删除他人宠物档案；用他人宠物预约；取消他人预约 | 403 |
| 资源 id 不存在 | 404 |

## 二、宠物档案

| 字段 | 规则 |
| --- | --- |
| 昵称 | 必填，≤ 12 字 |
| 类型 | 必填，犬 / 猫 / 兔 / 仓鼠 / 鸟 / 爬宠 / 其他 |
| 品种 | 必填，如「英短蓝白」，≤ 20 字 |
| 年龄 | 必填，按「岁 + 个月」填写，存为「2 岁 3 个月」这样的文本；不满 1 岁只填月，显示「5 个月」 |
| 性别 | **选填**，公 / 母；留空存为「未知」 |
| 体重 | 选填，0 ~ 120 kg |
| 绝育 | 选填，是 / 否；不填存「未知」 |
| 备注 | 选填，≤ 100 字 |

- 档案号全局递增：`PET0001`、`PET0002`…（删除不回收序号）。
- 支持新增、编辑、删除。删除档案后，其历史预约单仍然保留（靠快照展示），只是解除关联。

## 三、预约与快照

预约分 5 步：选择科室 → 选择医生 → 选择就诊时间 → **选择宠物档案（可直接点选已有档案，或点「新建宠物档案」现场填写，保存后自动选中）** → 症状描述（选填）。

- 号源：每位医生每个时段 3 个号，实时显示「余 N 号 / 已约满」；成功后生成 `GH+日期+3位序号` 取号单。
- 服务端校验：日期格式与不得早于今天、科室医生时段合法、号源未满、同宠同时段不可重复预约、宠物必须属于当前账号（否则 403）。
- **宠物信息快照**：下单瞬间把 `petNo / 昵称 / 类型 / 品种 / 年龄 / 性别` 写进预约单的 `petSnapshot`，之后修改或删除档案都不影响历史预约单的显示。

## 目录结构

```text
pet-hospital/
├── server.js              # 鉴权（token/401/403）、档案、预约、号源校验（导出 app）
├── api/index.js           # Vercel Serverless 入口（复用 server.js 导出的 app）
├── vercel.json            # Vercel 构建与路由配置
├── db.js                  # 数据层：本地 JSON 文件 / 云 KV 双模式 + 档案号自增
├── package.json
├── data/db.json           # 运行时自动生成
└── public/
    ├── index.html         # 登录页（手机号 + 姓名选填）
    ├── app.html           # 主页面：档案 / 预约 / 我的预约 + 登录弹窗
    ├── css/style.css      # 暖色调样式，含移动端适配与爪印底纹
    └── js/
        ├── login.js       # 登录、token 落 localStorage
        └── app.js         # 401 拦截、档案 CRUD、预约链路、快照展示
```

## 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | 否 | `{phone, name?}` → `{token, user, isNew}` |
| GET | `/api/auth/me` | Bearer | 当前用户 |
| GET | `/api/pets` | Bearer | 我的档案列表 |
| POST | `/api/pets` | Bearer | 新建档案，返回含 `petNo` |
| PUT | `/api/pets/:id` | Bearer | 编辑（他人档案 403） |
| DELETE | `/api/pets/:id` | Bearer | 删除（他人档案 403） |
| GET | `/api/departments?date=YYYY-MM-DD` | 否 | 科室、医生、时段余号 |
| GET | `/api/appointments` | Bearer | 我的预约（含快照） |
| POST | `/api/appointments` | Bearer | 提交预约（他人宠物 403） |
| PATCH | `/api/appointments/:id/cancel` | Bearer | 取消（他人预约 403） |

统一响应：`{ success: true, data }` / `{ success: false, message, status }`。

## 部署说明

- 这是 **Node.js 服务端项目**，GitHub Pages 只能托管静态文件，跑不了 `server.js`，不要用 Pages 部署。
- **Vercel**：已内置 `api/index.js`（把 Express 交给 Node 运行时）+ `vercel.json`（全部路径转发给函数），导入本仓库即可直接部署，无需改构建命令。
  - Vercel 文件系统只读，数据层自动降级：本地写 `data/db.json`，云端写 `/tmp`（实例级、冷启动会重置）。
  - 需要真持久化时，接一个 Upstash Redis（Vercel Marketplace 里的 Free 档即可），配置 `KV_REST_API_URL` / `KV_REST_API_TOKEN` 两个环境变量，`db.js` 会自动改为 KV 模式，代码不用改。
- **Render**：仓库已带 `render.yaml` 与 `Dockerfile`，选 **New → Blueprint** 指向本仓库即可，`AUTH_SECRET` 自动生成随机值；Railway / Fly.io / 自有服务器（`pm2 start server.js` + Nginx 反代）同理，保证 `PORT` 被正确读取即可。

## 上线前建议

1. `AUTH_SECRET` 用环境变量注入强随机串（默认值仅供本地开发）。
2. 换 MySQL / PostgreSQL，`petSeq` 改成数据库自增；号源占位用唯一索引或事务，避免高并发超卖。
3. 全站 HTTPS，token 存 localStorage 时注意 XSS 防护（或改 httpOnly Cookie + CSRF token）。
4. 真实场景补充：短信验证码可选二次校验、支付挂号费、就诊提醒、医生排班后台、病历处方。
