// utils/api.js - 云函数 API 封装层

// 调用云函数的通用方法
function callCloud(name, data) {
  return wx.cloud.callFunction({
    name: name,
    data: data
  }).then(function (res) {
    var result = res.result
    if (result.success === false) {
      return Promise.reject(new Error(result.error || '操作失败'))
    }
    return result
  })
}

// ---------- 认证 ----------

function verifyPassword(role, password) {
  return callCloud('auth', {
    action: 'verifyPassword',
    role: role,
    password: password
  }).then(function (result) {
    return result.data
  })
}

function changePassword(role, oldPassword, newPassword) {
  return callCloud('auth', {
    action: 'changePassword',
    role: role,
    oldPassword: oldPassword,
    newPassword: newPassword
  }).then(function () {
    return undefined
  })
}

// ---------- 用户管理 ----------

function getUser(openid) {
  return callCloud('user', {
    action: 'getUser',
    openid: openid
  }).then(function (result) {
    return result.data
  })
}

function saveUser(openid, userData) {
  return callCloud('user', {
    action: 'saveUser',
    userData: userData
  }).then(function () {
    return undefined
  })
}

function getRemainingHours(openid) {
  return callCloud('user', {
    action: 'getRemainingHours',
    openid: openid
  }).then(function (result) {
    return result.data
  })
}

// ---------- 会话管理 ----------

function createSession(studentOpenid, trainerOpenid) {
  return callCloud('session', {
    action: 'create',
    trainerOpenid: trainerOpenid
  }).then(function (result) {
    return result.data
  })
}

function requestAddHours(studentOpenid, trainerOpenid, hours) {
  return callCloud('session', {
    action: 'requestAddHours',
    trainerOpenid: trainerOpenid,
    hours: hours
  }).then(function (result) {
    return result.data
  })
}

function getUserSessions(openid, role) {
  return callCloud('session', {
    action: 'getUserSessions',
    role: role
  }).then(function (result) {
    return result.data
  })
}

function cancelSession(sessionId) {
  return callCloud('session', {
    action: 'cancel',
    sessionId: sessionId
  }).then(function () {
    return undefined
  })
}

function confirmSession(sessionId) {
  return callCloud('session', {
    action: 'confirm',
    sessionId: sessionId
  }).then(function () {
    return undefined
  })
}

function rejectSession(sessionId) {
  return callCloud('session', {
    action: 'reject',
    sessionId: sessionId
  }).then(function () {
    return undefined
  })
}

// ---------- 提醒 ----------

function sendReminder(fromOpenid, toOpenid, message) {
  return callCloud('user', {
    action: 'sendReminder',
    toOpenid: toOpenid,
    message: message
  }).then(function () {
    return undefined
  })
}

function getReminders(openid) {
  return callCloud('user', {
    action: 'getReminders'
  }).then(function (result) {
    return result.data
  })
}

module.exports = {
  verifyPassword: verifyPassword,
  changePassword: changePassword,
  getUser: getUser,
  saveUser: saveUser,
  getUserSessions: getUserSessions,
  createSession: createSession,
  requestAddHours: requestAddHours,
  cancelSession: cancelSession,
  confirmSession: confirmSession,
  rejectSession: rejectSession,
  getRemainingHours: getRemainingHours,
  sendReminder: sendReminder,
  getReminders: getReminders
}
