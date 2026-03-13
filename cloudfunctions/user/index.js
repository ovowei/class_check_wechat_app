var cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async function (event, context) {
  var db = cloud.database()
  var wxContext = cloud.getWXContext()
  var callerOpenid = wxContext.OPENID
  var action = event.action

  // ---- getUser ----
  if (action === 'getUser') {
    var targetOpenid = event.openid || callerOpenid
    var res = await db.collection('users')
      .where({ openid: targetOpenid })
      .get()
    if (res.data.length === 0) {
      return { success: true, data: null }
    }
    var user = res.data[0]
    delete user.password
    user.id = user._id
    return { success: true, data: user }
  }

  // ---- saveUser ----
  if (action === 'saveUser') {
    var userData = event.userData
    var res = await db.collection('users')
      .where({ openid: callerOpenid })
      .get()
    if (res.data.length > 0) {
      var updateData = { updated_at: new Date().toISOString() }
      if (userData.nickName) updateData.nickName = userData.nickName
      if (userData.avatarUrl) updateData.avatarUrl = userData.avatarUrl
      await db.collection('users').doc(res.data[0]._id).update({
        data: updateData
      })
    }
    return { success: true }
  }

  // ---- getRemainingHours ----
  if (action === 'getRemainingHours') {
    var targetOpenid = event.openid
    // 如果前端传的 openid 为空，根据调用者角色自动查对方
    if (!targetOpenid) {
      // 查调用者的角色
      var callerRes = await db.collection('users').where({ openid: callerOpenid }).get()
      if (callerRes.data.length > 0) {
        var callerRole = callerRes.data[0].role
        if (callerRole === 'trainer') {
          // 教练查学员课时
          var studentRes = await db.collection('users').where({ role: 'student' }).get()
          if (studentRes.data.length > 0) {
            return { success: true, data: studentRes.data[0].remaining_hours }
          }
        } else {
          // 学员查自己课时
          return { success: true, data: callerRes.data[0].remaining_hours }
        }
      }
      return { success: true, data: 0 }
    }
    var res = await db.collection('users')
      .where({ openid: targetOpenid })
      .get()
    if (res.data.length === 0) {
      return { success: true, data: 0 }
    }
    return { success: true, data: res.data[0].remaining_hours }
  }

  // ---- sendReminder ----
  if (action === 'sendReminder') {
    var toOpenid = event.toOpenid
    // 如果前端传的 toOpenid 为空，自动查对方
    if (!toOpenid) {
      var callerRes = await db.collection('users').where({ openid: callerOpenid }).get()
      if (callerRes.data.length > 0) {
        var otherRole = callerRes.data[0].role === 'trainer' ? 'student' : 'trainer'
        var otherRes = await db.collection('users').where({ role: otherRole }).get()
        if (otherRes.data.length > 0 && otherRes.data[0].openid) {
          toOpenid = otherRes.data[0].openid
        }
      }
    }
    if (!toOpenid) {
      return { success: false, error: '对方尚未绑定，无法发送提醒' }
    }
    await db.collection('reminders').add({
      data: {
        from: callerOpenid,
        to: toOpenid,
        message: event.message,
        created_at: new Date().toISOString()
      }
    })
    return { success: true }
  }

  // ---- getReminders（消费型：读取后删除）----
  if (action === 'getReminders') {
    var res = await db.collection('reminders')
      .where({ to: callerOpenid })
      .get()
    var reminders = res.data

    if (reminders.length > 0) {
      var deletePromises = reminders.map(function (r) {
        return db.collection('reminders').doc(r._id).remove()
      })
      await Promise.all(deletePromises)
    }

    return { success: true, data: reminders }
  }

  return { success: false, error: '未知操作: ' + action }
}
