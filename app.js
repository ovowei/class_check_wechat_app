// app.js
var api = require('./utils/api.js')

App({
  onLaunch: function () {
    // 初始化云开发
    wx.cloud.init({
      env: 'cloud1-0gqg8d35352fc00b',
      traceUser: true
    })

    // 从本地存储恢复登录状态
    var userInfo = wx.getStorageSync('userInfo')
    var otherOpenid = wx.getStorageSync('otherOpenid')
    if (userInfo) {
      this.globalData.userInfo = userInfo
    }
    if (otherOpenid) {
      this.globalData.otherOpenid = otherOpenid
    }
  },

  login: function (role, verifyResult) {
    // verifyResult 来自 api.verifyPassword 云函数返回
    // 包含 { openid, role, nickName, remaining_hours, otherOpenid }
    var that = this
    return new Promise(function (resolve, reject) {
      try {
        var userInfo = {
          openid: verifyResult.openid,
          role: verifyResult.role,
          nickName: verifyResult.nickName,
          avatarUrl: 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
        }

        // 保存用户信息
        wx.setStorageSync('userInfo', userInfo)
        that.globalData.userInfo = userInfo

        // 保存对方的 openid
        if (verifyResult.otherOpenid) {
          wx.setStorageSync('otherOpenid', verifyResult.otherOpenid)
          that.globalData.otherOpenid = verifyResult.otherOpenid
        }

        // 同步用户资料到云数据库
        api.saveUser(verifyResult.openid, {
          nickName: userInfo.nickName,
          avatarUrl: userInfo.avatarUrl,
          role: role
        }).then(function () {
          resolve(userInfo)
        }).catch(function (error) {
          console.error('保存用户失败:', error)
          reject(error)
        })
      } catch (error) {
        console.error('登录失败:', error)
        reject(error)
      }
    })
  },

  logout: function () {
    wx.clearStorageSync()
    this.globalData.userInfo = null
    this.globalData.otherOpenid = null
  },

  globalData: {
    userInfo: null,
    otherOpenid: null
  }
})
