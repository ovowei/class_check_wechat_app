var api = require('../../utils/api.js')
var util = require('../../utils/util.js')
var app = getApp()

Page({
  data: {
    remainingHours: 0,
    pendingSessions: [],
    processedSessions: [],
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
      api.getRemainingHours(app.globalData.otherOpenid),
      api.getUserSessions(openid, 'trainer'),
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
      var updateData = {
        remainingHours: hours,
        pendingSessions: formatted.filter(function (s) { return s.status === 'pending_trainer' }),
        processedSessions: formatted.filter(function (s) { return s.status === 'confirmed' || s.status === 'rejected' })
      }
      if (reminders.length > 0) {
        updateData.reminderMsg = reminders[reminders.length - 1].message
      }
      that.setData(updateData)
    }).catch(function (err) {
      console.error('加载教练数据失败:', err)
    })
  },

  confirmSession: function (e) {
    var that = this
    var sessionId = e.currentTarget.dataset.id
    wx.showModal({
      title: '确认课程',
      content: '确定要确认这条记录吗？',
      success: function (res) {
        if (res.confirm) {
          wx.showLoading({ title: '确认中...' })
          api.confirmSession(sessionId).then(function () {
            wx.hideLoading()
            wx.showToast({ title: '已确认', icon: 'success' })
            that.loadData()
          }).catch(function (err) {
            wx.hideLoading()
            wx.showToast({ title: '确认失败', icon: 'error' })
            console.error('确认课程失败:', err)
          })
        }
      }
    })
  },

  rejectSession: function (e) {
    var that = this
    var sessionId = e.currentTarget.dataset.id
    wx.showModal({
      title: '确认拒绝',
      content: '确定要拒绝这条记录吗？',
      success: function (res) {
        if (res.confirm) {
          api.rejectSession(sessionId).then(function () {
            wx.showToast({ title: '已拒绝', icon: 'success' })
            that.loadData()
          }).catch(function (err) {
            wx.showToast({ title: '拒绝失败', icon: 'error' })
            console.error('拒绝失败:', err)
          })
        }
      }
    })
  },

  remindStudent: function () {
    wx.showModal({
      title: '发送提醒',
      content: '确定要提醒学员续课吗？',
      success: function (res) {
        if (res.confirm) {
          var openid = app.globalData.userInfo.openid
          api.sendReminder(openid, app.globalData.otherOpenid, '教练提醒您续课').then(function () {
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