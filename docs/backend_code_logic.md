# 健身课时管理 - 后端与数据库代码逻辑文档

## 一、技术架构概述

本项目后端采用**微信云开发**（CloudBase），无需自建服务器。后端由三部分构成：

- **云数据库**：3 个集合（`users`、`sessions`、`reminders`），类似 MongoDB 的 JSON 文档数据库
- **云函数**：3 个合并式云函数（`auth`、`session`、`user`），每个通过 `action` 参数分发不同操作
- **API 封装层**：前端 `utils/api.js` 作为薄封装，将页面调用转发为 `wx.cloud.callFunction()`

```
┌────────────────────────────────────────────────────────┐
│  前端页面 (login.js / student.js / trainer.js)          │
│    ↓ 调用 api.verifyPassword() 等函数                   │
├────────────────────────────────────────────────────────┤
│  utils/api.js  封装层                                   │
│    ↓ wx.cloud.callFunction({ name, data })             │
├────────────────────────────────────────────────────────┤
│  微信云开发                                             │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐             │
│  │ auth     │  │ session  │  │ user     │  ← 云函数    │
│  │ 2 action │  │ 6 action │  │ 5 action │             │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘             │
│       └──────────────┼──────────────┘                   │
│                      ↓                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐             │
│  │ users    │  │ sessions │  │reminders │  ← 云数据库   │
│  └──────────┘  └──────────┘  └──────────┘             │
└────────────────────────────────────────────────────────┘
```

**云环境 ID**：`cloud1-0gqg8d35352fc00b`（在 `app.js` 第 8 行配置）

---

## 二、后端文件结构

```
cloudfunctions/
├── auth/
│   ├── index.js          # 认证云函数（验证密码、修改密码）
│   ├── package.json      # 依赖：wx-server-sdk, bcryptjs
│   └── node_modules/     # 安装的依赖包
├── session/
│   ├── index.js          # 会话云函数（创建/列表/撤销/确认/拒绝）
│   ├── package.json      # 依赖：wx-server-sdk
│   └── node_modules/
└── user/
    ├── index.js          # 用户云函数（用户信息/课时/提醒）
    ├── package.json      # 依赖：wx-server-sdk
    └── node_modules/
```

---

## 三、云数据库集合设计

三个集合的权限均设置为**「仅管理端可读写」**，即只有云函数能操作数据库，前端无法直接读写，所有请求必须经过云函数的业务逻辑和权限检查。

### 3.1 `users` 集合

存储教练和学员的账户信息。1 对 1 场景下固定 2 条记录。

| 字段 | 类型 | 说明 |
|------|------|------|
| `_id` | string | 云数据库自动生成的文档 ID |
| `role` | string | `"trainer"` 或 `"student"`，角色标识 |
| `openid` | string \| null | 微信真实 openid。初始为 `null`，首次登录时绑定 |
| `nickName` | string | 昵称（`"教练小王"` / `"学生小李"`） |
| `avatarUrl` | string | 头像 URL |
| `password` | string | bcrypt 哈希后的密码（10 轮 salt） |
| `remaining_hours` | number | 学员剩余课时数（教练的此字段无实际用途） |
| `created_at` | string | 创建时间（ISO 8601） |
| `updated_at` | string | 最后更新时间（ISO 8601） |

**种子数据**（初始状态）：

```json
{ "role": "trainer", "openid": null, "nickName": "教练小王", "password": "<bcrypt_hash_of_123456>", "remaining_hours": 0 }
{ "role": "student", "openid": null, "nickName": "学生小李", "password": "<bcrypt_hash_of_123456>", "remaining_hours": 0 }
```

**openid 绑定机制**：

```
首次登录（openid 为 null）：
  密码验证通过 → 将调用者的真实微信 openid 写入此字段 → 绑定完成

后续登录（openid 已有值）：
  如果调用者 openid === 已绑定 openid → 允许登录
  如果调用者 openid !== 已绑定 openid → 拒绝（"该身份已被其他微信号绑定"）
```

这保证了每个角色只能被一个微信号使用。

### 3.2 `sessions` 集合

存储所有上课记录和添加课时申请。

| 字段 | 类型 | 说明 |
|------|------|------|
| `_id` | string | 云数据库自动生成的文档 ID，同时映射为前端用的 `id` |
| `type` | string | `"class"`（上课）或 `"add_hours"`（添加课时） |
| `hours` | number | 课时数。`class` 固定为 `1`，`add_hours` 为学员输入值 |
| `student_openid` | string | 学员的真实微信 openid |
| `trainer_openid` | string \| null | 教练的真实微信 openid（教练未绑定时为 null） |
| `status` | string | 状态，见状态机 |
| `created_at` | string | 创建时间 |
| `student_confirmed_at` | string | 学员确认时间（创建时即确认） |
| `trainer_confirmed_at` | string \| null | 教练处理时间，待处理时为 `null` |

**状态机**：

```
                  ┌──────────────────┐
                  │  pending_trainer │  ← 初始状态
                  └────────┬─────────┘
                           │
            ┌──────────────┼──────────────┐
            ▼              ▼              ▼
      ┌──────────┐  ┌──────────┐  ┌──────────┐
      │confirmed │  │ rejected │  │cancelled │
      └──────────┘  └──────────┘  └──────────┘
       教练确认       教练拒绝      学员撤销
```

所有状态转换均为单向不可逆。

### 3.3 `reminders` 集合

存储双方互发的提醒消息。**消费型**：读取后立即从数据库中删除。

| 字段 | 类型 | 说明 |
|------|------|------|
| `_id` | string | 自动生成 |
| `from` | string | 发送者 openid |
| `to` | string | 接收者 openid |
| `message` | string | 提醒内容（如 `"学员提醒您确认课程"`） |
| `created_at` | string | 发送时间 |

---

## 四、云函数通用机制

### 4.1 调用者身份识别

每个云函数通过 `wx.cloud.getWXContext().OPENID` 自动获取调用者的真实微信 openid，无需前端传入，无法伪造。这是所有权限检查的基础。

```javascript
var wxContext = cloud.getWXContext()
var callerOpenid = wxContext.OPENID  // 微信平台注入，不可篡改
```

### 4.2 统一返回格式

所有云函数返回统一结构：

```javascript
// 成功
{ success: true, data: { ... } }

// 失败
{ success: false, error: '错误描述文字' }
```

前端封装层 `callCloud()` 对 `success: false` 自动转为 `Promise.reject`，触发页面的 `.catch()` 错误处理。

### 4.3 action 分发模式

每个云函数接收 `event.action` 参数，通过 `if (action === 'xxx')` 分发到不同逻辑分支。这样 3 个云函数覆盖了全部 13 个业务操作：

| 云函数 | action 数量 | 操作列表 |
|--------|-------------|---------|
| `auth` | 2 | verifyPassword, changePassword |
| `session` | 6 | create, requestAddHours, getUserSessions, cancel, confirm, reject |
| `user` | 5 | getUser, saveUser, getRemainingHours, sendReminder, getReminders |

---

## 五、云函数 `auth` — 认证

路径：`cloudfunctions/auth/index.js`
依赖：`wx-server-sdk`、`bcryptjs`

### 5.1 action: verifyPassword（验证密码 / 登录）

**前端调用**：`api.verifyPassword(role, password)`
**接收参数**：`{ action: 'verifyPassword', role: 'student'|'trainer', password: '明文密码' }`

**完整流程**：

```
1. 获取调用者 openid（来自微信上下文，自动注入）

2. 按 role 查询 users 集合
   └→ db.collection('users').where({ role: role }).get()
   └→ 未找到 → 返回 { success: false, error: '用户不存在' }

3. bcrypt 验证密码
   └→ bcrypt.compareSync(password, user.password)
   └→ 不匹配 → 返回 { success: false, error: '密码错误' }

4. 处理 openid 绑定
   ├→ user.openid === null（首次登录）
   │   └→ 将 callerOpenid 写入数据库，完成绑定
   ├→ user.openid === callerOpenid（已绑定，同一微信号）
   │   └→ 通过
   └→ user.openid !== callerOpenid（已绑定给其他人）
       └→ 返回 { success: false, error: '该身份已被其他微信号绑定' }

5. 查询对方角色的 openid
   └→ 如 role 是 trainer，则查 student 的 openid，反之亦然
   └→ 对方未绑定时返回 null

6. 返回成功
   └→ { success: true, data: { openid, role, nickName, remaining_hours, otherOpenid } }
```

**返回数据说明**：

| 字段 | 说明 |
|------|------|
| `openid` | 调用者的真实微信 openid（已绑定） |
| `role` | 角色 |
| `nickName` | 昵称 |
| `remaining_hours` | 剩余课时 |
| `otherOpenid` | 对方的 openid（对方未绑定时为 null） |

`otherOpenid` 会被前端存入 `app.globalData.otherOpenid`，用于后续操作。但即使此值为 null，云函数也能通过数据库查询自动找到对方（见 session 和 user 云函数中的 fallback 逻辑）。

### 5.2 action: changePassword（修改密码）

**前端调用**：`api.changePassword(role, oldPassword, newPassword)`
**接收参数**：`{ action: 'changePassword', role, oldPassword, newPassword }`

**流程**：

```
1. 按 role 查询用户（不是按 openid，因为修改密码在登录页进行，用户可能未登录）

2. bcrypt 验证旧密码
   └→ 不匹配 → { success: false, error: '原密码错误' }

3. 验证新密码长度 >= 6
   └→ 不满足 → { success: false, error: '新密码至少6个字符' }

4. 生成新的 bcrypt 哈希（10 轮 salt）
   └→ bcrypt.hashSync(newPassword, 10)

5. 更新数据库中的 password 字段 + updated_at 时间戳

6. 返回 { success: true }
```

**安全说明**：
- 密码使用 `bcryptjs` 库加密，10 轮 salt，即使数据库泄露也无法直接获取明文
- 修改密码时通过 `role` 定位用户而非 `openid`，因为修改密码功能在登录页面，此时用户可能尚未登录

---

## 六、云函数 `session` — 会话管理

路径：`cloudfunctions/session/index.js`
依赖：`wx-server-sdk`

### 6.1 辅助函数

```javascript
// 根据角色查询用户的 openid
async function getOpenidByRole(db, role)
  → 查 users 集合 where role === role
  → 返回 openid 或 null（未绑定时）

// 验证调用者是否为指定角色
async function verifyCallerRole(db, callerOpenid, expectedRole)
  → 查 users 集合 where openid === callerOpenid
  → 返回 true/false
```

这两个辅助函数是 1 对 1 场景的核心设计：**云函数不依赖前端传入的对方 openid**，而是自己从数据库中按角色查询。这解决了登录顺序问题（如学员先登录时教练 openid 尚未绑定）。

### 6.2 action: create（学员记录上课）

**前端调用**：`api.createSession(studentOpenid, trainerOpenid)`
**接收参数**：`{ action: 'create', trainerOpenid }` （trainerOpenid 被忽略，云函数自己查）

**流程**：

```
1. 从数据库查询教练的 openid
   └→ getOpenidByRole(db, 'trainer')
   └→ 教练未绑定时为 null，仍可创建记录（教练绑定后能按 openid 查到）

2. 检查学员剩余课时
   └→ 查 users 集合 where openid === callerOpenid
   └→ remaining_hours <= 0 → 返回 { success: false, error: '剩余课时为0，无法记录上课' }

3. 创建 session 文档
   └→ {
        type: 'class',
        hours: 1,
        student_openid: callerOpenid,       ← 自动取调用者 openid
        trainer_openid: trainerOpenid,      ← 从数据库查到的教练 openid
        status: 'pending_trainer',
        created_at: now,
        student_confirmed_at: now,
        trainer_confirmed_at: null
      }

4. 返回 { success: true, data: { _id } }
```

### 6.3 action: requestAddHours（学员申请添加课时）

**前端调用**：`api.requestAddHours(studentOpenid, trainerOpenid, hours)`
**接收参数**：`{ action: 'requestAddHours', trainerOpenid, hours }`

**流程**：

```
1. 从数据库查询教练 openid（同 create）

2. 创建 session 文档
   └→ {
        type: 'add_hours',
        hours: event.hours,           ← 学员输入的课时数
        student_openid: callerOpenid,
        trainer_openid: trainerOpenid,
        status: 'pending_trainer',
        ...时间戳
      }

3. 返回 { success: true, data: { _id } }
```

与 create 的区别：`type` 为 `'add_hours'`，`hours` 为学员输入值（不限于 1）。不检查剩余课时（添加课时不需要余额）。

### 6.4 action: getUserSessions（获取会话列表）

**前端调用**：`api.getUserSessions(openid, role)`
**接收参数**：`{ action: 'getUserSessions', role: 'student'|'trainer' }`

**流程**：

```
1. 根据角色决定过滤字段
   ├→ role === 'trainer' → 按 trainer_openid === callerOpenid 过滤
   └→ role === 'student' → 按 student_openid === callerOpenid 过滤

2. 查询数据库
   └→ db.collection('sessions')
        .where({ [field]: callerOpenid })
        .orderBy('created_at', 'desc')   ← 按时间倒序
        .limit(50)                        ← 最多返回 50 条
        .get()

3. 将 _id 映射为 id（兼容前端 WXML 中的 data-id 绑定）
   └→ s.id = s._id

4. 返回 { success: true, data: sessions[] }
```

前端收到后会用 `util.formatTime`、`util.getStatusText`、`util.getTypeText` 格式化每条记录用于显示。

### 6.5 action: cancel（学员撤销）

**前端调用**：`api.cancelSession(sessionId)`
**接收参数**：`{ action: 'cancel', sessionId }`

**流程**：

```
1. 按 sessionId 查询 session 文档
   └→ 不存在 → { success: false, error: '会话不存在' }

2. 权限检查：session.student_openid === callerOpenid
   └→ 不匹配 → { success: false, error: '无权操作' }
   （只有创建这条记录的学员可以撤销）

3. 状态检查：session.status === 'pending_trainer'
   └→ 不是待确认状态 → { success: false, error: '仅待确认状态可撤销' }
   （已确认/已拒绝/已撤销的不能再撤销）

4. 更新状态
   └→ update({ status: 'cancelled' })

5. 返回 { success: true }
```

撤销后记录保留在数据库中，不删除。学员端显示为灰色"已撤销"，教练端不显示此记录（前端过滤逻辑）。

### 6.6 action: confirm（教练确认）

**前端调用**：`api.confirmSession(sessionId)`
**接收参数**：`{ action: 'confirm', sessionId }`

这是最复杂的 action，涉及状态更新和课时变动两个写操作。

**流程**：

```
1. 权限检查：验证调用者是教练
   └→ verifyCallerRole(db, callerOpenid, 'trainer')
   └→ 不是教练 → { success: false, error: '无权操作' }
   （使用角色验证而非 session.trainer_openid 匹配，
     避免 trainer_openid 为 null 时的匹配失败问题）

2. 按 sessionId 查询 session
   └→ 不存在 → { success: false, error: '会话不存在' }

3. 幂等检查
   ├→ status === 'confirmed' → 直接返回 { success: true }（不重复操作）
   └→ status !== 'pending_trainer' → { success: false, error: '当前状态无法确认' }

4. 更新会话状态
   └→ update({ status: 'confirmed', trainer_confirmed_at: now })

5. 调整学员课时（按 type 分支）

   if session.type === 'add_hours':
     ┌─────────────────────────────────────────┐
     │ 添加课时                                 │
     │ remaining_hours += session.hours         │
     │ 使用原子操作 _.inc(session.hours)         │
     └─────────────────────────────────────────┘

   if session.type === 'class':
     ┌─────────────────────────────────────────┐
     │ 上课扣减课时                              │
     │ decrement = min(remaining_hours, hours)  │
     │ remaining_hours -= decrement             │
     │ 使用原子操作 _.inc(-decrement)            │
     │ 不会减到负数                              │
     └─────────────────────────────────────────┘

6. 返回 { success: true }
```

**原子操作 `_.inc()` 说明**：
- `_.inc(n)` 是云数据库的原子递增命令
- 直接在数据库层面执行 `field = field + n`，无需先读后写
- 防止并发操作导致的数据不一致
- 用 `_.inc(-decrement)` 实现扣减

**课时扣减的边界处理**：
- 当 `remaining_hours` 为 0 时，`Math.min(0, session.hours)` = 0，不执行扣减
- 当 `remaining_hours` 小于 `session.hours` 时，只扣到 0（不会负数）
- 前端在记录上课时已经检查了 `remaining_hours > 0`，云函数也做了检查（双重保险）

### 6.7 action: reject（教练拒绝）

**前端调用**：`api.rejectSession(sessionId)`
**接收参数**：`{ action: 'reject', sessionId }`

**流程**：

```
1. 权限检查：验证调用者是教练
   └→ verifyCallerRole(db, callerOpenid, 'trainer')

2. 按 sessionId 查询 session

3. 幂等检查
   └→ status !== 'pending_trainer' → 直接返回 { success: true }

4. 更新状态
   └→ update({ status: 'rejected', trainer_confirmed_at: now })

5. 返回 { success: true }
```

拒绝操作**不影响课时余额**。学员端和教练端都会显示此记录为红色"已拒绝"。

---

## 七、云函数 `user` — 用户管理与提醒

路径：`cloudfunctions/user/index.js`
依赖：`wx-server-sdk`

### 7.1 action: getUser（获取用户信息）

**前端调用**：`api.getUser(openid)`
**接收参数**：`{ action: 'getUser', openid }` （openid 可选，默认取调用者）

**流程**：

```
1. 确定查询目标
   └→ targetOpenid = event.openid || callerOpenid

2. 按 openid 查询 users 集合
   └→ 未找到 → 返回 { success: true, data: null }

3. 安全处理：删除 password 字段，不返回给前端
   └→ delete user.password

4. 映射 _id 为 id

5. 返回 { success: true, data: user }
```

### 7.2 action: saveUser（保存用户资料）

**前端调用**：`api.saveUser(openid, userData)`
**接收参数**：`{ action: 'saveUser', userData: { nickName, avatarUrl } }`

**流程**：

```
1. 按 callerOpenid 查询用户

2. 找到 → 仅更新以下字段：
   ├→ nickName（如果提供）
   ├→ avatarUrl（如果提供）
   └→ updated_at 时间戳

3. 不更新的字段（安全保护）：
   ├→ password    → 只能通过 changePassword 修改
   ├→ remaining_hours → 只能通过 confirmSession 修改
   ├→ role        → 不可更改
   └→ openid      → 不可更改

4. 用户不存在 → 不做任何操作（用户必须通过种子数据预创建）

5. 返回 { success: true }
```

### 7.3 action: getRemainingHours（获取剩余课时）

**前端调用**：`api.getRemainingHours(openid)`
**接收参数**：`{ action: 'getRemainingHours', openid }`

此 action 有智能 fallback 逻辑，处理 `openid` 为空的情况：

**流程**：

```
情况 1：openid 有值
  └→ 按 openid 查 users 集合 → 返回 remaining_hours

情况 2：openid 为空/null（前端 otherOpenid 未知时的 fallback）
  └→ 查调用者自己的角色
     ├→ 调用者是 trainer → 自动查 role='student' 的用户 → 返回学员的 remaining_hours
     └→ 调用者是 student → 返回自己的 remaining_hours

  └→ 都查不到 → 返回 0
```

**为什么需要 fallback**：教练页面需要显示学员的剩余课时。前端传入 `app.globalData.otherOpenid` 作为学员的 openid。但如果学员尚未绑定（otherOpenid 为 null），云函数可以通过角色自动找到学员记录。

### 7.4 action: sendReminder（发送提醒）

**前端调用**：`api.sendReminder(fromOpenid, toOpenid, message)`
**接收参数**：`{ action: 'sendReminder', toOpenid, message }`

**流程**：

```
1. 确定接收者 openid
   ├→ toOpenid 有值 → 使用该值
   └→ toOpenid 为空 → fallback 自动查对方：
       ├→ 查调用者角色
       ├→ 对方角色 = (trainer→student, student→trainer)
       └→ 查对方的 openid

2. 对方 openid 仍然为空（对方未绑定）
   └→ 返回 { success: false, error: '对方尚未绑定，无法发送提醒' }

3. 插入 reminders 集合
   └→ {
        from: callerOpenid,
        to: toOpenid,
        message: event.message,
        created_at: now
      }

4. 返回 { success: true }
```

### 7.5 action: getReminders（获取并消费提醒）

**前端调用**：`api.getReminders(openid)`
**接收参数**：`{ action: 'getReminders' }` （无需传 openid，自动取调用者）

**流程**：

```
1. 查询发给调用者的所有提醒
   └→ db.collection('reminders').where({ to: callerOpenid }).get()

2. 逐条删除已获取的提醒（消费型）
   └→ reminders.map(r → db.collection('reminders').doc(r._id).remove())
   └→ Promise.all(...) 并行删除

3. 返回 { success: true, data: reminders[] }
```

**消费型设计**：提醒只展示一次。前端 `loadData()` 每 3 秒轮询调用此接口，获取到提醒后显示横幅，同时数据库中的提醒记录被删除，下次轮询不会重复获取。

---

## 八、前端 API 封装层 (`utils/api.js`)

`api.js` 是前端页面和云函数之间的桥梁。它不包含任何业务逻辑，仅负责：

1. 将函数调用转换为 `wx.cloud.callFunction()`
2. 解包返回结果，将 `success: false` 转为 Promise 拒绝

### 8.1 核心封装函数

```javascript
function callCloud(name, data) {
  return wx.cloud.callFunction({
    name: name,    // 云函数名（auth / session / user）
    data: data     // 传递给云函数的参数（包含 action）
  }).then(function (res) {
    var result = res.result
    if (result.success === false) {
      return Promise.reject(new Error(result.error || '操作失败'))
    }
    return result
  })
}
```

### 8.2 导出函数与云函数 action 对应关系

| 导出函数 | 云函数 | action | 额外参数 |
|---------|--------|--------|---------|
| `verifyPassword(role, password)` | auth | verifyPassword | role, password |
| `changePassword(role, oldPwd, newPwd)` | auth | changePassword | role, oldPassword, newPassword |
| `getUser(openid)` | user | getUser | openid |
| `saveUser(openid, userData)` | user | saveUser | userData |
| `getRemainingHours(openid)` | user | getRemainingHours | openid |
| `createSession(studentOpenid, trainerOpenid)` | session | create | trainerOpenid |
| `requestAddHours(studentOpenid, trainerOpenid, hours)` | session | requestAddHours | trainerOpenid, hours |
| `getUserSessions(openid, role)` | session | getUserSessions | role |
| `cancelSession(sessionId)` | session | cancel | sessionId |
| `confirmSession(sessionId)` | session | confirm | sessionId |
| `rejectSession(sessionId)` | session | reject | sessionId |
| `sendReminder(fromOpenid, toOpenid, message)` | user | sendReminder | toOpenid, message |
| `getReminders(openid)` | user | getReminders | （无，自动取调用者 openid） |

**说明**：

- 部分函数的参数（如 `studentOpenid`、`fromOpenid`）实际上不传给云函数，因为云函数通过 `wx.cloud.getWXContext().OPENID` 自动获取调用者身份
- `trainerOpenid` 虽然从前端传入，但云函数内部会从数据库查询，不依赖前端传值

---

## 九、应用入口的云开发集成 (`app.js`)

### 9.1 云开发初始化

```javascript
onLaunch: function () {
  wx.cloud.init({
    env: 'cloud1-0gqg8d35352fc00b',  // 云环境 ID
    traceUser: true                    // 记录用户访问
  })
  // ... 恢复本地存储的登录状态
}
```

`wx.cloud.init()` 必须在 `onLaunch` 中调用，在任何云函数调用之前完成初始化。

### 9.2 登录流程

```
app.login(role, verifyResult)

参数：
  role: 'student' | 'trainer'
  verifyResult: auth 云函数 verifyPassword 返回的数据
    { openid, role, nickName, remaining_hours, otherOpenid }

流程：
  1. 构造 userInfo 对象（openid, role, nickName, avatarUrl）
  2. wx.setStorageSync('userInfo', userInfo) → 持久化到本地
  3. globalData.userInfo = userInfo → 写入全局状态
  4. 如果 verifyResult.otherOpenid 有值：
     ├→ wx.setStorageSync('otherOpenid', otherOpenid)
     └→ globalData.otherOpenid = otherOpenid
  5. 调用 api.saveUser() 同步资料到云数据库
```

### 9.3 全局状态

```javascript
globalData: {
  userInfo: null,       // { openid, role, nickName, avatarUrl }
  otherOpenid: null     // 对方的 openid（可能为 null）
}
```

### 9.4 退出登录

```javascript
logout: function () {
  wx.clearStorageSync()              // 清除所有本地存储
  this.globalData.userInfo = null
  this.globalData.otherOpenid = null
}
```

---

## 十、数据流转全景

### 10.1 首次登录绑定

```
用户 A（学员）                     云函数 auth                    云数据库
  │                                  │                            │
  ├─ verifyPassword('student','123456')                           │
  │                                  ├─ getWXContext() → openid_A │
  │                                  ├─ 查 users where role='student'
  │                                  │                  ←─────────┤ { openid: null, password: hash }
  │                                  ├─ bcrypt 验证密码 ✓          │
  │                                  ├─ openid 为 null → 绑定     │
  │                                  ├─ update openid = openid_A ─→│ { openid: 'openid_A' }
  │                                  ├─ 查 trainer 的 openid      │
  │                                  │                  ←─────────┤ { openid: null }（教练未绑定）
  │  ←── { openid_A, otherOpenid: null }                          │
  │                                                               │
  ├─ 存储 globalData.userInfo                                     │
  ├─ otherOpenid = null                                           │
```

### 10.2 学员记录上课 → 教练确认

```
学员端                        云函数 session                  云数据库
  │                              │                            │
  ├─ create ────────────────────→│                            │
  │                              ├─ getOpenidByRole('trainer')│
  │                              │                  ←─────────┤ trainer.openid
  │                              ├─ 检查 remaining_hours > 0  │
  │                              ├─ sessions.add({            │
  │                              │    type: 'class',          │
  │                              │    student_openid: 学员,    │
  │                              │    trainer_openid: 教练,    │
  │                              │    status: 'pending' }) ──→│
  │  ←── { success: true }       │                            │
  │                              │                            │
教练端                            │                            │
  │                              │                            │
  ├─ getUserSessions('trainer') ─→│                            │
  │                              ├─ 查 trainer_openid=教练 ──→│
  │  ←── [{ 待确认记录 }]         │                            │
  │                              │                            │
  ├─ confirm(sessionId) ────────→│                            │
  │                              ├─ verifyCallerRole('trainer')│
  │                              ├─ 查 session ←──────────────┤
  │                              ├─ status → 'confirmed' ────→│
  │                              ├─ 查 student user ←─────────┤
  │                              ├─ _.inc(-1) ────────────────→│ remaining_hours -= 1
  │  ←── { success: true }       │                            │
```

### 10.3 学员申请添加课时 → 教练确认

```
学员端                        云函数 session                  云数据库
  │                              │                            │
  ├─ requestAddHours(10) ───────→│                            │
  │                              ├─ sessions.add({            │
  │                              │    type: 'add_hours',      │
  │                              │    hours: 10,              │
  │                              │    status: 'pending' }) ──→│
  │                              │                            │
教练端                            │                            │
  │                              │                            │
  ├─ confirm(sessionId) ────────→│                            │
  │                              ├─ type === 'add_hours'      │
  │                              ├─ _.inc(10) ────────────────→│ remaining_hours += 10
```

### 10.4 提醒流转

```
发送方                        云函数 user                    云数据库
  │                              │                            │
  ├─ sendReminder(msg) ─────────→│                            │
  │                              ├─ toOpenid 为空?             │
  │                              │  是 → 按角色查对方 openid   │
  │                              ├─ reminders.add({           │
  │                              │    to: 对方openid,         │
  │                              │    message: msg }) ────────→│
  │                              │                            │
接收方（3秒后轮询）               │                            │
  │                              │                            │
  ├─ getReminders() ────────────→│                            │
  │                              ├─ 查 to === callerOpenid ──→│
  │                              │  ←──────────────────────────┤ [{ message }]
  │                              ├─ 逐条 remove() ───────────→│ （删除已读提醒）
  │  ←── [{ message }]           │                            │
  │  显示蓝色横幅                  │                            │
```

---

## 十一、权限与安全设计

### 11.1 数据库层面

三个集合均设为**「仅管理端可读写」**，前端 `wx.cloud.database()` 无法直接操作数据，所有读写必须经过云函数。

### 11.2 云函数层面

| 操作 | 权限检查方式 | 说明 |
|------|-------------|------|
| create / requestAddHours | 无需额外检查 | 调用者 openid 自动作为 student_openid |
| cancel | `session.student_openid === callerOpenid` | 只有创建者可撤销 |
| confirm / reject | `verifyCallerRole(callerOpenid, 'trainer')` | 只有教练可确认/拒绝 |
| changePassword | 按 role 查找，bcrypt 验证旧密码 | 必须知道旧密码 |
| saveUser | 只更新 nickName/avatarUrl | 无法修改 password/remaining_hours/role |
| getUser | 返回时删除 password 字段 | 密码永远不返回前端 |

### 11.3 openid 安全

- `callerOpenid` 由 `wx.cloud.getWXContext().OPENID` 获取，是微信平台注入的，前端无法伪造
- 首次绑定后，其他微信号无法冒充同一角色
- 云函数使用 `callerOpenid` 做权限判断，不信任前端传入的 openid 参数

### 11.4 密码安全

- 密码使用 `bcryptjs` 库加密存储，10 轮 salt
- 数据库中存储的是哈希值（如 `$2a$10$9Vjpe...`），非明文
- 即使数据库泄露，攻击者也无法直接获取密码
- `getUser` 返回数据时显式 `delete user.password`

---

## 十二、容错与边界处理

### 12.1 对方未绑定 openid 的处理

1 对 1 场景中，两人不一定同时注册。各云函数对 `otherOpenid` 为 null 的处理：

| 场景 | 处理方式 |
|------|---------|
| 学员创建 session 但教练未绑定 | session 的 `trainer_openid` 存为 null，教练绑定后可通过角色查询看到 |
| 教练查学员课时但学员未绑定 | `getRemainingHours` fallback 按 role='student' 查找 |
| 发提醒但对方未绑定 | `sendReminder` fallback 按角色查找，仍为 null 则返回错误 |

### 12.2 幂等性保证

| 操作 | 幂等处理 |
|------|---------|
| confirm | 已确认的直接返回 success，不重复扣减课时 |
| reject | 已非 pending 状态的直接返回 success |
| cancel | 已非 pending 状态的返回错误提示 |

### 12.3 课时边界

| 边界情况 | 处理 |
|---------|------|
| 课时为 0 时记录上课 | 前端 + 云函数双重阻止（`remaining_hours <= 0` 检查） |
| 课时不足扣减额时 | `Math.min(remaining_hours, hours)` 只扣到 0，不出现负数 |
| 添加课时数 | 无上限限制，前端 input type="number" 只能输入正整数 |

### 12.4 数据库查询异常

- `doc(sessionId).get()` 在文档不存在时抛异常，用 `try/catch` 捕获并返回 `'会话不存在'`
- `where().get()` 在无匹配时返回空数组，不抛异常，各处通过 `.length === 0` 判断

---

## 十三、部署与运维

### 13.1 云函数部署

在微信开发者工具中，右键对应云函数文件夹 → 「上传并部署：所有文件」。

需要先在本地执行 `npm install` 安装依赖（node_modules 随文件一起上传）。

### 13.2 数据库管理

通过微信开发者工具的「云开发」控制台操作：
- 查看/编辑/删除集合中的文档
- 查看集合权限设置
- 导入/导出数据

### 13.3 云函数日志

在云开发控制台 → 「云函数」→ 点击具体函数 → 「日志」，可查看每次调用的入参、返回值和错误信息。`console.log` / `console.error` 输出也会出现在日志中。

### 13.4 免费配额

微信云开发基础版免费配额：
- 云函数调用：5 万次/月
- 数据库存储：5GB
- 数据库读：5 万次/天
- 数据库写：3 万次/天

对 1 对 1 小程序（即使 3 秒轮询）绑绑有余。
