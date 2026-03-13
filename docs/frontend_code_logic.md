# 健身课时管理 - 前端代码逻辑文档

## 一、项目概述

本项目是一个微信小程序，用于 **一对一** 健身教练与学员之间的课时管理。核心功能：

- 学员记录上课、申请添加课时，两者均需教练确认后生效
- 教练查看并确认/拒绝学员提交的记录
- 双方可互发提醒通知
- 简单密码认证登录，支持修改密码

当前阶段为**纯前端实现**，所有数据存储在内存中的 `mockDatabase` 对象里，页面刷新或小程序关闭后数据会重置。后端逻辑预留了 Promise 接口，后续替换为真实 HTTP 请求即可。

---

## 二、项目文件结构

```
class_check_project/
├── app.js                        # 应用入口，登录/退出逻辑
├── app.json                      # 应用配置（页面路由、窗口设置）
├── app.wxss                      # 全局样式
├── project.private.config.json   # 微信开发者工具私有配置
├── project.config.json           # 微信开发者工具项目配置
├── sitemap.json                  # 搜索索引配置
├── test.js                       # API 单元测试脚本
├── utils/
│   ├── api.js                    # 模拟后端 API（内存数据库 + 全部业务逻辑）
│   └── util.js                   # 通用工具函数（时间格式化、状态文本）
└── pages/
    ├── login/                    # 登录页
    │   ├── login.js
    │   ├── login.wxml
    │   ├── login.wxss
    │   └── login.json
    ├── student/                  # 学员中心页
    │   ├── student.js
    │   ├── student.wxml
    │   ├── student.wxss
    │   └── student.json
    └── trainer/                  # 教练中心页
        ├── trainer.js
        ├── trainer.wxml
        ├── trainer.wxss
        └── trainer.json
```

---

## 三、应用配置 (`app.json`)

```json
{
  "pages": [
    "pages/login/login",
    "pages/student/student",
    "pages/trainer/trainer"
  ]
}
```

- **3 个页面**：登录页为入口，根据角色跳转到学员页或教练页
- 导航栏标题："健身课时管理"，白色背景 + 黑色文字
- 使用 `glass-easel` 组件框架，`requiredComponents` 懒加载

---

## 四、核心数据模型

### 4.1 用户 (`User`)

| 字段 | 类型 | 说明 |
|------|------|------|
| `openid` | string | 用户唯一标识，当前硬编码为 `'trainer_openid'` / `'student_openid'` |
| `role` | string | `'trainer'` 或 `'student'` |
| `nickName` | string | 昵称 |
| `avatarUrl` | string | 头像 URL |
| `password` | string | 登录密码（明文存储，初始值 `'123456'`） |
| `remaining_hours` | number | 剩余课时数（教练初始 50，学员初始 8） |

### 4.2 会话记录 (`Session`)

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | string | 唯一 ID，格式 `'session_' + timestamp` |
| `type` | string | `'class'`（上课）或 `'add_hours'`（添加课时） |
| `hours` | number | 课时数。上课固定为 `1`，添加课时为学员输入值 |
| `student_openid` | string | 学员 openid |
| `trainer_openid` | string | 教练 openid |
| `created_at` | string | 创建时间（ISO 8601 格式） |
| `student_confirmed_at` | string | 学员确认时间（创建时即确认） |
| `trainer_confirmed_at` | string\|null | 教练确认/拒绝时间，待确认时为 `null` |
| `status` | string | 状态，见下方状态机 |

### 4.3 Session 状态机

```
                  ┌──────────────────┐
                  │  pending_trainer │  ← 初始状态（学员创建后）
                  └────────┬─────────┘
                           │
            ┌──────────────┼──────────────┐
            ▼              ▼              ▼
      ┌──────────┐  ┌──────────┐  ┌──────────┐
      │confirmed │  │ rejected │  │cancelled │
      └──────────┘  └──────────┘  └──────────┘
       教练确认       教练拒绝      学员撤销
```

- `pending_trainer`：学员创建，等待教练处理
- `confirmed`：教练已确认（上课→扣课时，添加课时→加课时）
- `rejected`：教练已拒绝（不影响课时余额）
- `cancelled`：学员自行撤销（仅 `pending_trainer` 状态可撤销）

### 4.4 提醒 (`Reminder`)

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | string | 唯一 ID，格式 `'reminder_' + timestamp` |
| `from` | string | 发送者 openid |
| `to` | string | 接收者 openid |
| `message` | string | 提醒内容 |
| `created_at` | string | 创建时间 |

提醒为**一次性消费**：接收方拉取后立即从数据库中删除。

---

## 五、应用入口 (`app.js`)

### 5.1 生命周期

```
onLaunch
  └─ 从 wx.getStorageSync('userInfo') 恢复登录状态
     └─ 存在 → 写入 globalData.userInfo
     └─ 不存在 → globalData.userInfo 保持 null（由各页面 onLoad 检测后跳转登录页）
```

### 5.2 `login(role)` 方法

登录流程（返回 Promise）：

1. 根据 `role` 生成硬编码 openid（`'trainer_openid'` 或 `'student_openid'`）
2. 构造 `userInfo` 对象，包含 `nickName`、`avatarUrl`、`role`、`openid`
3. 通过 `wx.setStorageSync` 持久化到本地存储
4. 写入 `globalData.userInfo` 全局状态
5. 调用 `api.saveUser()` 同步到模拟数据库

### 5.3 `logout()` 方法

1. `wx.clearStorageSync()` 清除所有本地存储
2. 置 `globalData.userInfo = null`

### 5.4 全局状态

```javascript
globalData: {
  userInfo: null  // 登录后为 { nickName, avatarUrl, role, openid }
}
```

各页面通过 `var app = getApp()` 获取全局应用实例，读取 `app.globalData.userInfo` 判断登录状态和角色信息。

---

## 六、模拟 API 层 (`utils/api.js`)

所有函数返回 `Promise`，方便后续替换为真实 HTTP 请求。

### 6.1 内存数据库结构

```javascript
mockDatabase = {
  users: {           // key: openid, value: User 对象
    'trainer_openid': { ... },
    'student_openid': { ... }
  },
  sessions: [ ... ], // Session 对象数组
  reminders: [ ... ] // Reminder 对象数组
}
```

应用启动时调用 `initDemoData()` 初始化演示数据：2 个用户 + 2 条会话记录。

### 6.2 认证相关

| 函数 | 参数 | 逻辑 |
|------|------|------|
| `verifyPassword(role, password)` | 角色 + 密码 | 根据 role 映射 openid → 查用户 → 比对密码（明文） → 返回用户对象或拒绝 |
| `changePassword(openid, oldPwd, newPwd)` | openid + 旧密码 + 新密码 | 验证旧密码 → 检查新密码 >= 6 字符 → 更新 `user.password` |

### 6.3 用户管理

| 函数 | 逻辑 |
|------|------|
| `getUser(openid)` | 返回用户对象或 null |
| `saveUser(openid, userData)` | 已存在则合并字段（保留 `remaining_hours` 不被覆盖），不存在则新建（初始 `remaining_hours = 0`） |
| `getRemainingHours(openid)` | 返回用户的 `remaining_hours`，不存在返回 0 |

### 6.4 会话管理

| 函数 | 参数 | 逻辑 |
|------|------|------|
| `createSession(studentOpenid, trainerOpenid)` | 双方 openid | 创建 `type='class', hours=1, status='pending_trainer'` 的会话 |
| `requestAddHours(studentOpenid, trainerOpenid, hours)` | 双方 openid + 课时数 | 创建 `type='add_hours', status='pending_trainer'` 的会话 |
| `getUserSessions(openid, role)` | openid + 角色 | 按角色过滤（教练看 `trainer_openid` 匹配的，学员看 `student_openid` 匹配的），按 `created_at` 降序排列 |
| `cancelSession(sessionId)` | 会话 ID | 仅 `pending_trainer` 状态可撤销 → 设为 `cancelled` |
| `confirmSession(sessionId)` | 会话 ID | 幂等处理（已确认的不重复操作）→ 设 `status='confirmed'` → 按 type 分支：`class` 类型扣减 `session.hours` 节课时，`add_hours` 类型增加 `session.hours` 节课时 |
| `rejectSession(sessionId)` | 会话 ID | 仅 `pending_trainer` 状态可拒绝 → 设为 `rejected`，不影响课时余额 |

**`confirmSession` 的课时变动逻辑**：

```
if session.type === 'add_hours':
    student.remaining_hours += session.hours    // 添加课时
else (class):
    if student.remaining_hours > 0:
        student.remaining_hours -= session.hours  // 扣减课时（不会减到负数）
```

### 6.5 提醒系统

| 函数 | 逻辑 |
|------|------|
| `sendReminder(from, to, message)` | 创建提醒对象，存入 `mockDatabase.reminders` |
| `getReminders(openid)` | 过滤出发给该 openid 的提醒 → 从数组中移除（消费型） → 返回结果 |

### 6.6 未使用的函数（保留用于兼容）

| 函数 | 说明 |
|------|------|
| `wxLogin()` | 模拟微信登录获取 code，当前登录流程未使用 |
| `getUserProfile()` | 模拟获取微信用户资料，当前登录流程未使用 |
| `addHours(openid, hours)` | 直接加课时（不经过审批流程），仅 `test.js` 中使用 |

---

## 七、工具函数 (`utils/util.js`)

| 函数 | 输入 | 输出 | 说明 |
|------|------|------|------|
| `formatTime(date)` | Date 对象或 ISO 字符串 | `"YYYY-MM-DD HH:mm"` | 用于记录列表中的时间显示 |
| `formatRelativeTime(dateStr)` | ISO 字符串 | `"刚刚"` / `"X分钟前"` / `"X小时前"` / `"X天前"` | 相对时间，当前未在 UI 中直接显示 |
| `getStatusText(status)` | 状态字符串 | 中文状态文本 | 映射关系见下表 |
| `getTypeText(type, hours)` | 类型 + 课时数 | 中文类型文本 | 映射关系见下表 |

**状态文本映射**：

| status | 显示文本 |
|--------|---------|
| `pending_trainer` | 等待教练确认 |
| `confirmed` | 已确认 |
| `cancelled` | 已撤销 |
| `rejected` | 已拒绝 |

**类型文本映射**：

| type | 显示文本 |
|------|---------|
| `class` | 上课 |
| `add_hours` | 添加X节课时（X 为 `hours` 值） |

---

## 八、登录页 (`pages/login/`)

### 8.1 页面数据

```javascript
data: {
  selectedRole: 'student',      // 当前选中角色
  password: '',                  // 密码输入
  showChangePwd: false,          // 是否显示修改密码表单
  oldPassword: '',               // 修改密码：原密码
  newPassword: '',               // 修改密码：新密码
  confirmPassword: ''            // 修改密码：确认密码
}
```

### 8.2 页面布局

页面垂直居中显示，顶部标题 + 副标题，下方表单。通过 `showChangePwd` 切换两套表单：

```
┌─────────────────────────────┐
│       健身课时管理            │
│    选择身份登录 / 修改密码     │
│                             │
│   ┌────────┬────────┐       │
│   │  学员  │  教练   │       │  ← 角色选择器（两个都有）
│   └────────┴────────┘       │
│                             │
│  【登录表单】或【修改密码表单】  │
│                             │
│      修改密码 / 返回登录       │  ← 底部链接
└─────────────────────────────┘
```

### 8.3 角色选择器

两个 `<view>` 并排排列，默认灰色背景。点击后根据角色切换高亮：

- 学员激活：绿色背景 (`#1aad19`)，class = `role-active-student`
- 教练激活：蓝色背景 (`#576b95`)，class = `role-active-trainer`

登录按钮颜色也跟随角色变化（`btn-student` 绿 / `btn-trainer` 蓝）。

### 8.4 登录流程

```
用户选择角色 → 输入密码 → 点击"登录"
  ↓
doLogin()
  ├─ 密码为空 → toast "请输入密码"，中止
  ├─ showLoading("登录中...")
  ├─ api.verifyPassword(role, password)
  │   ├─ 密码错误 → toast "密码错误"
  │   └─ 密码正确 → app.login(role)
  │       └─ 成功 → redirectByRole(role)
  │           ├─ trainer → wx.reLaunch('/pages/trainer/trainer')
  │           └─ student → wx.reLaunch('/pages/student/student')
  └─ hideLoading
```

`onLoad` 生命周期检查：如果 `app.globalData.userInfo` 已存在（本地存储恢复），直接跳转对应角色页面，跳过登录。

### 8.5 修改密码流程

```
点击"修改密码"链接
  ↓
showChangePwdForm() → 切换到修改密码表单
  ↓
输入原密码、新密码（>=6字符）、确认新密码
  ↓
doChangePwd()
  ├─ 原密码为空 → toast "请输入原密码"
  ├─ 新密码不足6字符 → toast "新密码至少6个字符"
  ├─ 两次密码不一致 → toast "两次密码不一致"
  └─ 验证通过 → api.changePassword(openid, oldPwd, newPwd)
      ├─ 原密码错误 → toast 错误信息
      └─ 成功 → toast "密码修改成功" → 切换回登录表单
```

注意：修改密码时根据 `selectedRole` 映射 openid（`trainer` → `'trainer_openid'`，`student` → `'student_openid'`）。

### 8.6 样式要点

- 整体页面 `min-height: 100vh`，flex 居中布局
- 输入框 `height: 80rpx; line-height: 80rpx`，避免 placeholder 文字溢出
- 按钮去除微信默认边框 (`::after { border: none }`)

---

## 九、学员中心页 (`pages/student/`)

### 9.1 页面数据

```javascript
data: {
  remainingHours: 0,    // 剩余课时
  sessions: [],         // 格式化后的会话记录列表
  showDialog: false,    // 添加课时弹窗是否显示
  inputHours: '',       // 弹窗中输入的课时数
  hasPending: false,    // 是否有待确认记录（控制"提醒教练确认"按钮显示）
  reminderMsg: ''       // 来自教练的提醒消息
}
```

### 9.2 页面布局

```
┌───────────────────────────────────┐
│  [提醒横幅] 教练提醒您续课     x  │  ← 有提醒时显示，点击关闭
├───────────────────────────────────┤
│         剩余课时                  │
│           8 节                   │  ← 课时卡片
├───────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐      │
│  │ 记录上课  │  │ 添加课时 │      │  ← 操作按钮
│  └──────────┘  └──────────┘      │
├───────────────────────────────────┤
│  [提醒教练确认]                   │  ← 有待确认记录时显示
├───────────────────────────────────┤
│  最近课程记录                     │
│  ┌─────────────────────────────┐  │
│  │ [上课]  2026-03-13 14:00    │  │
│  │         等待教练确认   撤销  │  │  ← 待确认：橙色状态 + 撤销链接
│  ├─────────────────────────────┤  │
│  │ [添加10节课时]  03-13 10:00 │  │
│  │         已确认              │  │  ← 已确认：绿色状态
│  ├─────────────────────────────┤  │
│  │ [上课]  2026-03-12 16:00    │  │  ← 已撤销/已拒绝：
│  │         已撤销              │  │     整行半透明 (opacity: 0.5)
│  └─────────────────────────────┘  │
├───────────────────────────────────┤
│          [退出登录]               │
└───────────────────────────────────┘
```

### 9.3 生命周期与自动刷新

```
onLoad
  ├─ 检查登录状态：globalData.userInfo 不存在 → reLaunch 到登录页
  └─ loadData() 首次加载

onShow → startAutoRefresh()   ← 每 3 秒调用 loadData()
onHide → stopAutoRefresh()    ← 页面不可见时停止
onUnload → stopAutoRefresh()  ← 页面销毁时停止
```

自动刷新机制用 `setInterval` 实现，确保在 `startAutoRefresh` 时先 `stopAutoRefresh` 防止重复定时器。

### 9.4 `loadData()` 数据加载

并行请求三个 API：

```
Promise.all([
  api.getRemainingHours(openid),      // 获取剩余课时
  api.getUserSessions(openid, 'student'),  // 获取学员的所有会话
  api.getReminders(openid)            // 获取并消费提醒
])
```

格式化每条 session，添加展示字段：

```javascript
{
  ...原始session字段,
  displayTime: "2026-03-13 14:00",        // util.formatTime
  relativeTime: "2小时前",                 // util.formatRelativeTime
  statusText: "等待教练确认",              // util.getStatusText
  typeText: "上课" 或 "添加10节课时"       // util.getTypeText
}
```

同时计算 `hasPending`：是否存在任何 `status === 'pending_trainer'` 的记录。

提醒处理：如果有新提醒，取最后一条的 `message` 显示在横幅中。

### 9.5 记录上课 (`recordSession`)

```
用户点击"记录上课"
  → wx.showModal 确认弹窗："确定要记录一次上课吗？"
    → 确认 → showLoading → api.createSession(studentOpenid, 'trainer_openid')
      → 成功 → toast "已记录" → loadData() 刷新列表
      → 失败 → toast "记录失败"
    → 取消 → 无操作
```

创建的会话：`type='class', hours=1, status='pending_trainer'`

### 9.6 添加课时 (`showAddHoursDialog` → `confirmAddHours`)

```
用户点击"添加课时"
  → 显示自定义弹窗（dialog-overlay + dialog-content）
  → 用户输入课时数
  → 点击"确认"
    → 验证输入（必须为正整数）
    → wx.showModal 确认弹窗："确定要申请添加X节课时吗？"
      → 确认 → api.requestAddHours(openid, 'trainer_openid', hours)
        → 成功 → 关闭弹窗 → toast "已提交，等待教练确认" → loadData()
        → 失败 → toast "提交失败"
```

创建的会话：`type='add_hours', hours=用户输入值, status='pending_trainer'`

**弹窗事件冒泡处理**：
- 遮罩层 `bindtap="hideDialog"` 点击关闭弹窗
- 内容区 `catchtap="stopPropagation"` 阻止事件冒泡到遮罩层
- `stopPropagation` 是一个空函数，仅用于阻止冒泡
- 输入框设置 `adjust-position="{{false}}"` 防止键盘弹出时推动页面

### 9.7 撤销记录 (`cancelSession`)

```
用户点击待确认记录旁的"撤销"链接
  → wx.showModal："确定要撤销这条记录吗？"
    → 确认 → api.cancelSession(sessionId)
      → 成功 → toast "已撤销" → loadData()
      → 失败 → toast "撤销失败"
```

- 仅 `status === 'pending_trainer'` 的记录显示撤销按钮
- 撤销后记录保留在列表中，状态变为 "已撤销"，整行半透明显示

### 9.8 提醒教练 (`remindTrainer`)

```
当 hasPending === true 时显示"提醒教练确认"按钮
  → 点击 → wx.showModal："确定要提醒教练确认课程吗？"
    → 确认 → api.sendReminder(studentOpenid, 'trainer_openid', '学员提醒您确认课程')
      → toast "已发送提醒"
```

教练端下次 `loadData()` 轮询时会通过 `getReminders()` 收到此提醒。

### 9.9 提醒横幅

- 条件显示：`reminderMsg` 非空时出现
- 蓝色背景，右侧 "x" 关闭按钮
- 点击整个横幅即可关闭（`bindtap="dismissReminder"`）
- 关闭操作：`setData({ reminderMsg: '' })`

### 9.10 退出登录 (`logout`)

```
点击"退出登录"
  → wx.showModal："确定要退出登录吗？"
    → 确认 → stopAutoRefresh() → app.logout() → wx.reLaunch 到登录页
```

### 9.11 记录列表 UI 细节

每条记录 (`session-item`) 的结构：

```
┌────────────────────────────────────────────┐
│ [类型标签]  时间                 状态  [撤销] │
└────────────────────────────────────────────┘
```

- **类型标签**：蓝色底 "上课" (`type-class`) 或 绿色底 "添加X节课时" (`type-add`)
- **时间**：`displayTime` 格式 "YYYY-MM-DD HH:mm"
- **状态文字**：
  - 等待教练确认 → 橙色 (`status-pending`)
  - 已确认 → 绿色 (`status-confirmed`)
  - 已撤销 → 灰色 (`status-cancelled`)
  - 已拒绝 → 红色 (`status-rejected`)
- **撤销链接**：仅 `pending_trainer` 状态显示，灰色下划线文字
- **整行半透明**：`cancelled` 或 `rejected` 状态时添加 `session-dimmed` class（`opacity: 0.5`）

---

## 十、教练中心页 (`pages/trainer/`)

### 10.1 页面数据

```javascript
data: {
  remainingHours: 0,          // 学员的剩余课时（非教练自己的）
  pendingSessions: [],        // 待确认的会话列表
  processedSessions: [],      // 已处理的会话列表（已确认 + 已拒绝）
  reminderMsg: ''             // 来自学员的提醒消息
}
```

### 10.2 页面布局

```
┌───────────────────────────────────┐
│  [提醒横幅] 学员提醒您确认课程  x  │  ← 有提醒时显示
├───────────────────────────────────┤
│        学员剩余课时               │
│           8 节                   │  ← 显示的是学员的课时
├───────────────────────────────────┤
│  ⚠ 学员课时不足10节  提醒学员续课  │  ← 课时 < 10 时显示
├───────────────────────────────────┤
│  待确认课程 (2)                   │
│  ┌─────────────────────────────┐  │
│  │ [上课]  2026-03-13 14:00    │  │  ← 黄色背景 pending-item
│  │                       确认  │  │
│  │                       拒绝  │  │  ← 垂直排列的操作链接
│  ├─────────────────────────────┤  │
│  │ [添加10节课时]  03-13 12:00 │  │
│  │                       确认  │  │
│  │                       拒绝  │  │
│  └─────────────────────────────┘  │
├───────────────────────────────────┤
│  已处理课程                       │
│  ┌─────────────────────────────┐  │
│  │ [上课]  03-12 16:00  已确认  │  │  ← 绿色状态
│  ├─────────────────────────────┤  │
│  │ [上课]  03-11 10:00  已拒绝  │  │  ← 红色状态 + 半透明
│  └─────────────────────────────┘  │
├───────────────────────────────────┤
│          [退出登录]               │
└───────────────────────────────────┘
```

### 10.3 生命周期与自动刷新

与学员页完全一致的模式：`onShow` 启动 3 秒定时器，`onHide`/`onUnload` 停止。

### 10.4 `loadData()` 数据加载

```
Promise.all([
  api.getRemainingHours('student_openid'),     // 注意：硬编码获取学员的课时
  api.getUserSessions(openid, 'trainer'),       // 获取教练相关的所有会话
  api.getReminders(openid)                      // 获取并消费提醒
])
```

会话格式化后分为两组：

```javascript
pendingSessions:   status === 'pending_trainer' 的记录
processedSessions: status === 'confirmed' 或 status === 'rejected' 的记录
```

注意：`cancelled`（学员撤销）的记录不属于任何一组，因此教练端不会看到已撤销的记录。

### 10.5 确认会话 (`confirmSession`)

```
点击待确认记录的"确认"链接
  → wx.showModal："确定要确认这条记录吗？"
    → 确认 → showLoading → api.confirmSession(sessionId)
      → 成功 → toast "已确认" → loadData()
      → 失败 → toast "确认失败"
```

确认后的课时变动（由 `api.confirmSession` 处理）：
- `type === 'class'`：`student.remaining_hours -= session.hours`（扣课时）
- `type === 'add_hours'`：`student.remaining_hours += session.hours`（加课时）

### 10.6 拒绝会话 (`rejectSession`)

```
点击待确认记录的"拒绝"链接
  → wx.showModal："确定要拒绝这条记录吗？"
    → 确认 → api.rejectSession(sessionId)
      → 成功 → toast "已拒绝" → loadData()
      → 失败 → toast "拒绝失败"
```

拒绝不影响任何课时余额。

### 10.7 续课提醒 (`remindStudent`)

```
当学员课时 < 10 时，显示黄色警告横幅
横幅内有"提醒学员续课"链接
  → 点击 → wx.showModal："确定要提醒学员续课吗？"
    → 确认 → api.sendReminder(trainerOpenid, 'student_openid', '教练提醒您续课')
      → toast "已发送提醒"
```

### 10.8 待确认记录 UI 细节

- 整行黄色背景 (`pending-item`: `background: #fffbe6`)
- 操作区垂直排列 (`pending-actions`: `flex-direction: column`)
  - "确认"：绿色下划线文字 (`btn-confirm-sm`)，24rpx
  - "拒绝"：灰色下划线文字 (`btn-reject-sm`)，22rpx
- 通过 `data-id="{{item.id}}"` 传递会话 ID

### 10.9 已处理记录 UI 细节

- 已确认：正常显示，绿色 "已确认" 状态文字
- 已拒绝：整行半透明 (`session-rejected`: `opacity: 0.6`)，红色 "已拒绝" 状态文字

---

## 十一、全局样式 (`app.wxss`) 组件说明

### 11.1 基础组件

| Class | 用途 |
|-------|------|
| `.container` | 页面容器，`padding: 30rpx; min-height: 100vh` |
| `.card` | 白色圆角卡片，带阴影 |
| `.card-title` | 卡片内小标题（灰色 26rpx） |
| `.card-value` | 卡片内大数值（绿色 72rpx 粗体） |

### 11.2 按钮类型

| Class | 样式 | 用途 |
|-------|------|------|
| `.btn-primary` | 绿色实心 | 主操作（记录上课、登录等） |
| `.btn-secondary` | 灰色实心 | 次要操作（添加课时、取消） |
| `.btn-danger` | 白底红色边框 | 危险操作（退出登录） |
| `.btn-confirm` | 绿色实心小号 | 弹窗内确认 |
| `.btn-remind` | 蓝色边框 | 提醒按钮 |

所有按钮通过 `::after { border: none }` 去除微信默认的 1px 边框。

### 11.3 布局组件

| Class | 样式 | 用途 |
|-------|------|------|
| `.action-buttons` | flex + gap | 操作按钮并排 |
| `.session-item` | flex + space-between | 课程记录行 |
| `.section` | margin-bottom | 内容区块 |
| `.section-header` | 30rpx 粗体 | 区块标题 |

### 11.4 状态样式

| Class | 颜色 | 状态 |
|-------|------|------|
| `.status-pending` | 橙色 `#ff9900` | 等待确认 |
| `.status-confirmed` | 绿色 `#1aad19` | 已确认 |

### 11.5 弹窗组件

| Class | 说明 |
|-------|------|
| `.dialog-overlay` | 全屏半透明黑色遮罩，`z-index: 100`，flex 居中 |
| `.dialog-content` | 白色圆角内容框，宽度 `560rpx` |
| `.dialog-input` | 弹窗内输入框 |
| `.dialog-buttons` | 弹窗内按钮组 (flex) |

### 11.6 横幅组件

| Class | 颜色 | 用途 |
|-------|------|------|
| `.warning-banner` | 黄色底 + 金色边框 | 续课提醒（课时不足） |
| `.reminder-banner` | 蓝色底 + 蓝色边框 | 消息提醒（对方发来的提醒） |

---

## 十二、页面间导航关系

```
                    ┌────────────┐
                    │  登录页     │
                    │  login     │
                    └─────┬──────┘
                          │
          ┌───────────────┼───────────────┐
          │ role=student  │               │ role=trainer
          ▼               │               ▼
   ┌──────────────┐       │       ┌──────────────┐
   │  学员中心     │       │       │  教练中心     │
   │  student     │       │       │  trainer     │
   └──────┬───────┘       │       └──────┬───────┘
          │               │              │
          └───────────────┼──────────────┘
                          │ 退出登录
                          ▼
                    ┌────────────┐
                    │  登录页     │
                    └────────────┘
```

所有页面跳转使用 `wx.reLaunch`（关闭所有页面，打开目标页），无返回栈。

---

## 十三、数据流转全景

### 13.1 学员记录上课

```
学员端                        内存数据库                     教练端
  │                              │                           │
  ├─ recordSession()             │                           │
  │   └→ createSession() ───────→│ sessions.push(            │
  │                              │   type: 'class',          │
  │                              │   status: 'pending')      │
  │                              │                           │
  │                              │         ←─── loadData()  ─┤ (每3秒轮询)
  │                              │              显示在待确认列表
  │                              │                           │
  │                              │         ←── confirmSession()
  │                              │  status → 'confirmed'    ─┤
  │                              │  remaining_hours -= 1     │
  │                              │                           │
  ├─ loadData() ────────────────→│                           │
  │   课时减少，记录变为"已确认"    │                           │
```

### 13.2 学员添加课时

```
学员端                        内存数据库                     教练端
  │                              │                           │
  ├─ confirmAddHours()           │                           │
  │   └→ requestAddHours(10) ──→│ sessions.push(            │
  │                              │   type: 'add_hours',      │
  │                              │   hours: 10,              │
  │                              │   status: 'pending')      │
  │                              │                           │
  │                              │         ←── confirmSession()
  │                              │  status → 'confirmed'    ─┤
  │                              │  remaining_hours += 10    │
  │                              │                           │
  ├─ loadData() ────────────────→│                           │
  │   课时增加10，记录变为"已确认"  │                           │
```

### 13.3 撤销与拒绝

```
撤销（学员端）：
  cancelSession(id) → status 从 'pending_trainer' → 'cancelled'
  → 学员列表显示灰色"已撤销"
  → 教练列表不显示此记录

拒绝（教练端）：
  rejectSession(id) → status 从 'pending_trainer' → 'rejected'
  → 教练列表显示红色"已拒绝"（半透明）
  → 学员列表显示红色"已拒绝"（半透明）
  → 不影响课时余额
```

### 13.4 提醒流转

```
发送方                        内存数据库                     接收方
  │                              │                           │
  ├─ sendReminder(msg) ────────→│ reminders.push(msg)       │
  │                              │                           │
  │                              │         ←── getReminders()
  │                              │  返回提醒 + 从数组删除    ─┤
  │                              │              显示蓝色横幅   │
  │                              │                  │        │
  │                              │              点击关闭       │
  │                              │          dismissReminder() │
```

---

## 十四、需要后端实现的部分

当前所有业务逻辑在 `utils/api.js` 中以内存模拟实现，以下是需要真实后端替代的清单：

| 类别 | 具体内容 |
|------|---------|
| **认证** | 微信 `wx.login()` 获取 code → 后端换取 openid（替代硬编码 openid） |
| **密码安全** | 密码存储需 bcrypt 等哈希加密（替代明文存储） |
| **数据持久化** | 所有 `mockDatabase` 操作需替换为数据库读写（MySQL/MongoDB 等） |
| **API 通信** | 所有 `api.*` 函数需替换为 `wx.request` HTTP 调用 |
| **消息推送** | 提醒功能需接入微信订阅消息（替代内存 reminders） |
| **实时同步** | 3 秒轮询需替换为 WebSocket 或服务端推送 |
| **多用户支持** | 去除 1 对 1 硬编码（`'trainer_openid'`、`'student_openid'`），支持动态用户关系 |

---

## 十五、关键设计决策说明

1. **所有操作需确认**：记录上课、添加课时、撤销、确认、拒绝、提醒、退出登录均弹出 `wx.showModal` 确认，防止误操作。

2. **会话统一模型**：上课记录和添加课时共用 `session` 数据结构，通过 `type` 字段区分，简化了数据管理和 UI 展示逻辑。

3. **状态单向流转**：session 状态只能从 `pending_trainer` 变为终态（confirmed/rejected/cancelled），不可逆转，保证数据一致性。

4. **消费型提醒**：提醒拉取后即删除，避免重复提醒，简化了状态管理。

5. **角色隔离**：学员和教练使用完全独立的页面，各自只能看到和操作自己权限范围内的内容。学员看不到拒绝/确认按钮，教练看不到撤销按钮。

6. **`wx.reLaunch` 导航**：所有页面跳转使用 `reLaunch` 而非 `navigateTo`，清空页面栈，防止用户通过返回键回到不应访问的页面。
