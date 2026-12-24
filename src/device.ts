// 设备判断：触屏手机用虚拟摇杆和按钮操作，页面加载时确定，之后不变。
// 没有 window 的环境（scripts/check-theme.mjs）一律当作键鼠。?touch 可以在电脑上强制打开触屏界面，方便调试
export const TOUCH = typeof matchMedia !== 'undefined' && typeof location !== 'undefined'
  && (new URLSearchParams(location.search).has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches)
