// utils/util.js - 通用工具函数

function formatTime(date) {
  if (typeof date === 'string') date = new Date(date)
  var year = date.getFullYear()
  var month = (date.getMonth() + 1).toString().padStart(2, '0')
  var day = date.getDate().toString().padStart(2, '0')
  var hour = date.getHours().toString().padStart(2, '0')
  var minute = date.getMinutes().toString().padStart(2, '0')
  return year + '-' + month + '-' + day + ' ' + hour + ':' + minute
}

function formatRelativeTime(dateStr) {
  var now = Date.now()
  var then = new Date(dateStr).getTime()
  var diff = Math.floor((now - then) / 1000)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return Math.floor(diff / 60) + '分钟前'
  if (diff < 86400) return Math.floor(diff / 3600) + '小时前'
  return Math.floor(diff / 86400) + '天前'
}

function getStatusText(status) {
  var map = {
    'pending_trainer': '等待教练确认',
    'confirmed': '已确认',
    'cancelled': '已撤销',
    'rejected': '已拒绝'
  }
  return map[status] || status
}

function getTypeText(type, hours) {
  if (type === 'add_hours') return '添加' + hours + '节课时'
  return '上课'
}

module.exports = {
  formatTime: formatTime,
  formatRelativeTime: formatRelativeTime,
  getStatusText: getStatusText,
  getTypeText: getTypeText
}
