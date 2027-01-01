package com.ais.app

/**
 * 发现模块小应用的独立窗口 Activity：由前端通过
 * `new WebviewWindow(label, { activityName: 'DiscoverAppActivity' })` 启动。
 * 平板、折叠屏上按 Activity Embedding 规则与主窗口并排显示，手机上进入返回栈。
 */
class DiscoverAppActivity : BaseTauriActivity()
