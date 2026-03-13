var cloud = require('wx-server-sdk')
var bcrypt = require('bcryptjs')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async function (event, context) {
  var db = cloud.database()
  var wxContext = cloud.getWXContext()
  var callerOpenid = wxContext.OPENID
  var action = event.action

  // ---- verifyPassword ----
  if (action === 'verifyPassword') {
    var role = event.role
    var password = event.password

    // 按角色查询用户
    var res = await db.collection('users').where({ role: role }).get()
    if (res.data.length === 0) {
      return { success: false, error: '用户不存在' }
    }
    var user = res.data[0]

    // 验证密码
    var match = bcrypt.compareSync(password, user.password)
    if (!match) {
      return { success: false, error: '密码错误' }
    }

    // 每次登录更新 openid（不做绑定限制，任何微信号均可登录）
    await db.collection('users').doc(user._id).update({
      data: {
        openid: callerOpenid,
        updated_at: new Date().toISOString()
      }
    })
    user.openid = callerOpenid

    // 查询对方的 openid
    var otherRole = role === 'trainer' ? 'student' : 'trainer'
    var otherRes = await db.collection('users').where({ role: otherRole }).get()
    var otherOpenid = null
    if (otherRes.data.length > 0 && otherRes.data[0].openid) {
      otherOpenid = otherRes.data[0].openid
    }

    return {
      success: true,
      data: {
        openid: user.openid,
        role: user.role,
        nickName: user.nickName,
        remaining_hours: user.remaining_hours,
        otherOpenid: otherOpenid
      }
    }
  }

  // ---- changePassword ----
  if (action === 'changePassword') {
    var role = event.role
    var oldPassword = event.oldPassword
    var newPassword = event.newPassword

    var res = await db.collection('users').where({ role: role }).get()
    if (res.data.length === 0) {
      return { success: false, error: '用户不存在' }
    }
    var user = res.data[0]

    if (!bcrypt.compareSync(oldPassword, user.password)) {
      return { success: false, error: '原密码错误' }
    }

    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: '新密码至少6个字符' }
    }

    var hash = bcrypt.hashSync(newPassword, 10)
    await db.collection('users').doc(user._id).update({
      data: {
        password: hash,
        updated_at: new Date().toISOString()
      }
    })

    return { success: true }
  }

  return { success: false, error: '未知操作: ' + action }
}
