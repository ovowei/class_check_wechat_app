var api = require('../../utils/api.js')
var app = getApp()

Page({
  data: {
    selectedRole: 'student',
    password: '',
    showChangePwd: false,
    oldPassword: '',
    newPassword: '',
    confirmPassword: ''
  },

  onLoad: function () {
    var userInfo = app.globalData.userInfo
    if (userInfo) {
      this.redirectByRole(userInfo.role)
    }
  },

  selectStudent: function () {
    this.setData({ selectedRole: 'student' })
  },

  selectTrainer: function () {
    this.setData({ selectedRole: 'trainer' })
  },

  onPasswordInput: function (e) {
    this.setData({ password: e.detail.value })
  },

  doLogin: function () {
    var that = this
    var role = this.data.selectedRole
    var password = this.data.password

    if (!password) {
      wx.showToast({ title: '请输入密码', icon: 'none' })
      return
    }

    wx.showLoading({ title: '登录中...' })
    api.verifyPassword(role, password).then(function (verifyResult) {
      return app.login(role, verifyResult)
    }).then(function () {
      wx.hideLoading()
      that.redirectByRole(role)
    }).catch(function (err) {
      wx.hideLoading()
      wx.showToast({ title: err.message || '登录失败', icon: 'none' })
    })
  },

  // 修改密码相关
  showChangePwdForm: function () {
    this.setData({
      showChangePwd: true,
      oldPassword: '',
      newPassword: '',
      confirmPassword: ''
    })
  },

  backToLogin: function () {
    this.setData({
      showChangePwd: false,
      password: ''
    })
  },

  onOldPwdInput: function (e) {
    this.setData({ oldPassword: e.detail.value })
  },

  onNewPwdInput: function (e) {
    this.setData({ newPassword: e.detail.value })
  },

  onConfirmPwdInput: function (e) {
    this.setData({ confirmPassword: e.detail.value })
  },

  doChangePwd: function () {
    var that = this
    var role = this.data.selectedRole
    var oldPwd = this.data.oldPassword
    var newPwd = this.data.newPassword
    var confirmPwd = this.data.confirmPassword

    if (!oldPwd) {
      wx.showToast({ title: '请输入原密码', icon: 'none' })
      return
    }
    if (!newPwd || newPwd.length < 6) {
      wx.showToast({ title: '新密码至少6个字符', icon: 'none' })
      return
    }
    if (newPwd !== confirmPwd) {
      wx.showToast({ title: '两次密码不一致', icon: 'none' })
      return
    }

    api.changePassword(role, oldPwd, newPwd).then(function () {
      wx.showToast({ title: '密码修改成功', icon: 'success' })
      that.backToLogin()
    }).catch(function (err) {
      wx.showToast({ title: err.message || '修改失败', icon: 'none' })
    })
  },

  redirectByRole: function (role) {
    var url = role === 'trainer' ? '/pages/trainer/trainer' : '/pages/student/student'
    wx.reLaunch({ url: url })
  }
})