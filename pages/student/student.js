var api = require('../../utils/api.js')
var util = require('../../utils/util.js')
var app = getApp()

Page({
  data: {
    remainingHours: 0,
    sessions: [],
    showDialog: false,
    inputHours: '',
    hasPending: false,
    reminderMsg: ''
  },

  refreshTimer: null,

  onLoad: function () {
    if (!app.globalData.userInfo) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    this.loadData()
  },

  onShow: function () {
    this.startAutoRefresh()
  },

  onHide: function () {
    this.stopAutoRefresh()
  },

  onUnload: function () {
    this.stopAutoRefresh()
  },

  startAutoRefresh: function () {
    this.stopAutoRefresh()
    var that = this
    this.refreshTimer = setInterval(function () {
      that.loadData()
    }, 3000)
  },

  stopAutoRefresh: function () {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
  },

  loadData: function () {
    var that = this
    var openid = app.globalData.userInfo.openid
    Promise.all([
      api.getRemainingHours(openid),
      api.getUserSessions(openid, 'student'),
      api.getReminders(openid)
    ]).then(function (results) {
      var hours = results[0]
      var sessions = results[1]
      var reminders = results[2]
      var formatted = sessions.map(function (s) {
        return Object.assign({}, s, {
          displayTime: util.formatTime(s.created_at),
          relativeTime: util.formatRelativeTime(s.created_at),
          statusText: util.getStatusText(s.status),
          typeText: util.getTypeText(s.type, s.hours)
        })
      })
      var hasPending = formatted.some(function (s) { return s.status === 'pending_trainer' })
      var updateData = {
        remainingHours: hours,
        sessions: formatted,
        hasPending: hasPending
      }
      // 有新提醒时显示
      if (reminders.length > 0) {
        updateData.reminderMsg = reminders[reminders.length - 1].message
      }
      that.setData(updateData)
    }).catch(function (err) {
      console.error('加载学员数据失败:', err)
    })
  },

  recordSession: function () {
    var that = this
    if (this.data.remainingHours <= 0) {
      wx.showToast({ title: '剩余课时为0，无法记录', icon: 'none' })
      return
    }
    wx.showModal({
      title: '记录上课',
      content: '确定要记录一次上课吗？',
      success: function (res) {
        if (res.confirm) {
          var openid = app.globalData.userInfo.openid
          wx.showLoading({ title: '记录中...' })
          api.createSession(openid, app.globalData.otherOpenid).then(function () {
            wx.hideLoading()
            wx.showToast({ title: '已记录', icon: 'success' })
            that.loadData()
          }).catch(function (err) {
            wx.hideLoading()
            wx.showToast({ title: '记录失败', icon: 'error' })
            console.error('记录课程失败:', err)
          })
        }
      }
    })
  },

  showAddHoursDialog: function () {
    this.setData({ showDialog: true, inputHours: '' })
  },

  hideDialog: function () {
    this.setData({ showDialog: false, inputHours: '' })
  },

  stopPropagation: function () {
    // 阻止事件冒泡到 overlay，防止弹窗意外关闭
  },

  onHoursInput: function (e) {
    this.setData({ inputHours: e.detail.value })
  },

  confirmAddHours: function () {
    var that = this
    var hours = parseInt(this.data.inputHours)
    if (!hours || hours <= 0) {
      wx.showToast({ title: '请输入有效课时数', icon: 'none' })
      return
    }
    wx.showModal({
      title: '添加课时',
      content: '确定要申请添加' + hours + '节课时吗？',
      success: function (res) {
        if (res.confirm) {
          var openid = app.globalData.userInfo.openid
          wx.showLoading({ title: '提交中...' })
          api.requestAddHours(openid, app.globalData.otherOpenid, hours).then(function () {
            wx.hideLoading()
            that.hideDialog()
            wx.showToast({ title: '已提交，等待教练确认', icon: 'none' })
            that.loadData()
          }).catch(function (err) {
            wx.hideLoading()
            wx.showToast({ title: '提交失败', icon: 'error' })
            console.error('提交添加课时失败:', err)
          })
        }
      }
    })
  },

  cancelSession: function (e) {
    var that = this
    var sessionId = e.currentTarget.dataset.id
    wx.showModal({
      title: '确认撤销',
      content: '确定要撤销这条记录吗？',
      success: function (res) {
        if (res.confirm) {
          api.cancelSession(sessionId).then(function () {
            wx.showToast({ title: '已撤销', icon: 'success' })
            that.loadData()
          }).catch(function (err) {
            wx.showToast({ title: '撤销失败', icon: 'error' })
            console.error('撤销失败:', err)
          })
        }
      }
    })
  },

  remindTrainer: function () {
    wx.showModal({
      title: '发送提醒',
      content: '确定要提醒教练确认课程吗？',
      success: function (res) {
        if (res.confirm) {
          var openid = app.globalData.userInfo.openid
          api.sendReminder(openid, app.globalData.otherOpenid, '学员提醒您确认课程').then(function () {
            wx.showToast({ title: '已发送提醒', icon: 'success' })
          })
        }
      }
    })
  },

  dismissReminder: function () {
    this.setData({ reminderMsg: '' })
  },

  logout: function () {
    var that = this
    wx.showModal({
      title: '退出登录',
      content: '确定要退出登录吗？',
      success: function (res) {
        if (res.confirm) {
          that.stopAutoRefresh()
          app.logout()
          wx.reLaunch({ url: '/pages/login/login' })
        }
      }
    })
  }
})