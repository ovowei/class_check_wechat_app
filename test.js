// 测试脚本 - 在微信开发者工具控制台运行
// Test Script - Run in WeChat Developer Tools Console

// 导入 API 模块
const api = require('./utils/api.js')

// 色彩输出辅助函数
const log = {
  success: (msg) => console.log(`%c✓ ${msg}`, 'color: green; font-weight: bold'),
  error: (msg) => console.log(`%c✗ ${msg}`, 'color: red; font-weight: bold'),
  info: (msg) => console.log(`%c📋 ${msg}`, 'color: blue; font-weight: bold'),
  warn: (msg) => console.log(`%c⚠️ ${msg}`, 'color: orange; font-weight: bold')
}

// 测试函数
const runTests = async () => {
  log.info('========================================')
  log.info('开始测试: 健身课时管理系统 API')
  log.info('========================================')

  try {
    // 测试1: 获取用户数据
    log.info('\n测试1: 获取用户数据')
    const trainer = await api.getUser('trainer_openid')
    if (trainer && trainer.role === 'trainer') {
      log.success('成功获取教练数据')
      console.log('教练信息:', trainer)
    } else {
      log.error('未能获取教练数据')
    }

    const student = await api.getUser('student_openid')
    if (student && student.role === 'student') {
      log.success('成功获取学员数据')
      console.log('学员信息:', student)
    } else {
      log.error('未能获取学员数据')
    }

    // 测试2: 获取会话数据
    log.info('\n测试2: 获取用户会话')
    const trainerSessions = await api.getUserSessions('trainer_openid', 'trainer')
    log.success(`教练查看: 获取 ${trainerSessions.length} 个会话`)
    console.log('教练看到的会话:', trainerSessions)

    const studentSessions = await api.getUserSessions('student_openid', 'student')
    log.success(`学员查看: 获取 ${studentSessions.length} 个会话`)
    console.log('学员看到的会话:', studentSessions)

    // 测试3: 获取剩余课时
    log.info('\n测试3: 获取剩余课时')
    const initialHours = await api.getRemainingHours('student_openid')
    log.success(`学员初始剩余课时: ${initialHours}`)

    // 测试4: 添加课时
    log.info('\n测试4: 添加课时')
    const addedHours = await api.addHours('student_openid', 5)
    log.success(`添加5节课时后，剩余课时: ${addedHours} (应为 ${initialHours + 5})`)
    if (addedHours === initialHours + 5) {
      log.success('课时添加成功验证')
    } else {
      log.error('课时添加失败验证')
    }

    // 测试5: 创建新会话
    log.info('\n测试5: 创建新会话')
    const session = await api.createSession('student_openid', 'trainer_openid')
    log.success(`成功创建会话: ${session.id}`)
    console.log('新会话详情:', {
      id: session.id,
      status: session.status,
      student_confirmed_at: session.student_confirmed_at,
      trainer_confirmed_at: session.trainer_confirmed_at
    })

    // 测试6: 教练确认会话
    log.info('\n测试6: 教练确认会话')
    const beforeHours = await api.getRemainingHours('student_openid')
    const confirmedSession = await api.confirmSession(session.id)
    const afterHours = await api.getRemainingHours('student_openid')
    
    log.success(`会话状态: ${confirmedSession.status}`)
    log.success(`确认前课时: ${beforeHours}, 确认后课时: ${afterHours}`)
    
    if (confirmedSession.status === 'confirmed' && confirmedSession.trainer_confirmed_at) {
      log.success('会话确认成功验证')
    } else {
      log.error('会话确认失败验证')
    }

    if (afterHours === beforeHours - 1) {
      log.success('课时扣减成功验证 (-1)')
    } else {
      log.error(`课时扣减失败: 应该从 ${beforeHours} 变为 ${beforeHours - 1}，实际为 ${afterHours}`)
    }

    // 测试7: 保存用户数据
    log.info('\n测试7: 保存用户数据')
    const newUserData = {
      nickName: '测试用户',
      avatarUrl: 'https://example.com/avatar.png',
      role: 'student'
    }
    await api.saveUser('test_user_openid', newUserData)
    const savedUser = await api.getUser('test_user_openid')
    if (savedUser && savedUser.nickName === '测试用户') {
      log.success('用户数据保存成功')
    } else {
      log.error('用户数据保存失败')
    }

    // 测试8: 完整流程模拟
    log.info('\n测试8: 完整流程模拟 (学员记录课程 -> 教练确认)')
    
    const beforeHours2 = await api.getRemainingHours('student_openid')
    log.info(`初始课时: ${beforeHours2}`)
    
    const newSession = await api.createSession('student_openid', 'trainer_openid')
    log.success(`学员记录课程: ${newSession.id}`)
    console.log(`课程状态: ${newSession.status}`)

    // 验证教练能看到
    const pendingSessions = await api.getUserSessions('trainer_openid', 'trainer')
    const foundPending = pendingSessions.find(s => s.id === newSession.id && !s.trainer_confirmed_at)
    if (foundPending) {
      log.success('教练能看到待确认课程')
    } else {
      log.error('教练看不到待确认课程')
    }

    // 教练确认
    const confirmed = await api.confirmSession(newSession.id)
    const afterHours2 = await api.getRemainingHours('student_openid')
    log.success(`教练确认课程`)
    log.success(`课时更新: ${beforeHours2} -> ${afterHours2}`)

    // 验证学员能看到确认
    const updatedSessions = await api.getUserSessions('student_openid', 'student')
    const confirmedInStudent = updatedSessions.find(s => s.id === newSession.id)
    if (confirmedInStudent && confirmedInStudent.status === 'confirmed') {
      log.success('学员能看到确认')
    } else {
      log.error('学员看不到确认')
    }

    log.info('\n========================================')
    log.success('所有测试完成！')
    log.info('========================================')

    // 显示最终数据库状态
    console.log('\n📊 最终数据库状态:')
    console.log('用户数据:', api.mockDatabase.users)
    console.log('会话数据:', api.mockDatabase.sessions)

  } catch (error) {
    log.error(`测试失败: ${error}`)
    console.error('详细错误:', error)
  }
}

// 导出测试函数供在控制台调用
window.testAPI = runTests

// 自动运行测试
console.log('%c💪 健身课时管理 - API 测试', 'font-size: 16px; font-weight: bold; color: purple')
console.log('在控制台执行: testAPI() 来运行完整的测试套件')
console.log('或者直接检查 api.mockDatabase 来查看当前数据')
