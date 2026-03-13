var cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// 辅助函数：根据角色查询对方的 openid
async function getOpenidByRole(db, role) {
  var res = await db.collection('users').where({ role: role }).get()
  if (res.data.length > 0 && res.data[0].openid) {
    return res.data[0].openid
  }
  return null
}

// 辅助函数：验证调用者是否为指定角色
async function verifyCallerRole(db, callerOpenid, expectedRole) {
  var res = await db.collection('users').where({ openid: callerOpenid }).get()
  return res.data.length > 0 && res.data[0].role === expectedRole
}

exports.main = async function (event, context) {
  var db = cloud.database()
  var _ = db.command
  var wxContext = cloud.getWXContext()
  var callerOpenid = wxContext.OPENID
  var action = event.action

  // ---- create（学员记录上课）----
  if (action === 'create') {
    // 从数据库查询教练 openid，不依赖前端传入
    var trainerOpenid = await getOpenidByRole(db, 'trainer')

    // 检查学员剩余课时
    var studentRes = await db.collection('users').where({ openid: callerOpenid }).get()
    if (studentRes.data.length > 0 && studentRes.data[0].remaining_hours <= 0) {
      return { success: false, error: '剩余课时为0，无法记录上课' }
    }

    var now = new Date().toISOString()
    var res = await db.collection('sessions').add({
      data: {
        type: 'class',
        hours: 1,
        student_openid: callerOpenid,
        trainer_openid: trainerOpenid,
        created_at: now,
        student_confirmed_at: now,
        trainer_confirmed_at: null,
        status: 'pending_trainer'
      }
    })
    return { success: true, data: { _id: res._id } }
  }

  // ---- requestAddHours（学员申请添加课时）----
  if (action === 'requestAddHours') {
    // 从数据库查询教练 openid
    var trainerOpenid = await getOpenidByRole(db, 'trainer')

    var now = new Date().toISOString()
    var res = await db.collection('sessions').add({
      data: {
        type: 'add_hours',
        hours: event.hours,
        student_openid: callerOpenid,
        trainer_openid: trainerOpenid,
        created_at: now,
        student_confirmed_at: now,
        trainer_confirmed_at: null,
        status: 'pending_trainer'
      }
    })
    return { success: true, data: { _id: res._id } }
  }

  // ---- getUserSessions（获取会话列表）----
  if (action === 'getUserSessions') {
    // 1 对 1 场景：直接按调用者 openid 和角色过滤
    var field = event.role === 'trainer' ? 'trainer_openid' : 'student_openid'
    var query = {}
    query[field] = callerOpenid
    var res = await db.collection('sessions')
      .where(query)
      .orderBy('created_at', 'desc')
      .limit(50)
      .get()
    var sessions = res.data.map(function (s) {
      s.id = s._id
      return s
    })
    return { success: true, data: sessions }
  }

  // ---- cancel（学员撤销）----
  if (action === 'cancel') {
    var sessionId = event.sessionId
    try {
      var res = await db.collection('sessions').doc(sessionId).get()
    } catch (e) {
      return { success: false, error: '会话不存在' }
    }
    var session = res.data
    if (session.student_openid !== callerOpenid) {
      return { success: false, error: '无权操作' }
    }
    if (session.status !== 'pending_trainer') {
      return { success: false, error: '仅待确认状态可撤销' }
    }
    await db.collection('sessions').doc(sessionId).update({
      data: { status: 'cancelled' }
    })
    return { success: true }
  }

  // ---- confirm（教练确认）----
  if (action === 'confirm') {
    var sessionId = event.sessionId

    // 验证调用者是教练
    var isTrainer = await verifyCallerRole(db, callerOpenid, 'trainer')
    if (!isTrainer) {
      return { success: false, error: '无权操作' }
    }

    try {
      var res = await db.collection('sessions').doc(sessionId).get()
    } catch (e) {
      return { success: false, error: '会话不存在' }
    }
    var session = res.data

    // 幂等
    if (session.status === 'confirmed') {
      return { success: true }
    }
    if (session.status !== 'pending_trainer') {
      return { success: false, error: '当前状态无法确认' }
    }

    var now = new Date().toISOString()

    // 更新会话状态
    await db.collection('sessions').doc(sessionId).update({
      data: {
        status: 'confirmed',
        trainer_confirmed_at: now
      }
    })

    // 调整学员课时（原子操作）
    var studentRes = await db.collection('users')
      .where({ openid: session.student_openid })
      .get()
    if (studentRes.data.length > 0) {
      var student = studentRes.data[0]
      if (session.type === 'add_hours') {
        // 添加课时
        await db.collection('users').doc(student._id).update({
          data: { remaining_hours: _.inc(session.hours) }
        })
      } else {
        // 上课扣减课时
        if (student.remaining_hours > 0) {
          var decrement = Math.min(student.remaining_hours, session.hours)
          await db.collection('users').doc(student._id).update({
            data: { remaining_hours: _.inc(-decrement) }
          })
        }
      }
    }

    return { success: true }
  }

  // ---- reject（教练拒绝）----
  if (action === 'reject') {
    var sessionId = event.sessionId

    // 验证调用者是教练
    var isTrainer = await verifyCallerRole(db, callerOpenid, 'trainer')
    if (!isTrainer) {
      return { success: false, error: '无权操作' }
    }

    try {
      var res = await db.collection('sessions').doc(sessionId).get()
    } catch (e) {
      return { success: false, error: '会话不存在' }
    }
    var session = res.data

    if (session.status !== 'pending_trainer') {
      return { success: true }
    }
    await db.collection('sessions').doc(sessionId).update({
      data: {
        status: 'rejected',
        trainer_confirmed_at: new Date().toISOString()
      }
    })
    return { success: true }
  }

  return { success: false, error: '未知操作: ' + action }
}
