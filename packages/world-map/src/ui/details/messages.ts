import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    runtime: 'Runtime', refresh: 'Refresh snapshot', pending: 'Waiting for the map…', unavailable: 'No reply from the map', none: 'No graphics',
    loaded: 'Loaded pictures', worker: 'Worker', page: 'Page', ratio: 'Pixel ratio', format: 'Format', screen: 'Canvas', mode: 'Motion',
    still: 'Still', animated: 'Animated', starting: 'Opening', lost: 'Graphics lost', cache: 'Cache', failed: 'Failed', loading: 'In flight',
    resolution: 'Resting / moving', limit: 'Texture limit', capabilities: 'Browser capabilities', yes: 'Available', no: 'Unavailable',
    checks: 'Terrain checks', hint: 'Distinct colors in each tile', run: 'Run checks', rerun: 'Run again', cancel: 'Stop', working: 'Checking…', stopped: 'Stopped',
    decoded: 'Decoded', uploaded: 'Uploaded', compressed: 'Packed', sampled: 'Sampled',
    device: 'Graphics setup', timeout: 'Timed out', failure: 'Check failed', dark: 'Black, mostly black or flat output', passed: 'Both tiles passed',
    repeated: 'Both tiles look identical', blocks: 'Copy mismatches', empty: 'Black ASTC endpoints',
    report: 'View report', measured: 'Test renderer', steps: 'Check details',
  },
  zh: {
    runtime: '运行参数', refresh: '刷新运行信息', pending: '等待地图响应…', unavailable: '地图未响应', none: '无图形后端',
    loaded: '已加载图片', worker: '工作线程', page: '页面主线程', ratio: '像素比', format: '纹理格式', screen: '画布', mode: '画面模式',
    still: '静态', animated: '动态', starting: '启动中', lost: '图形设备已丢失', cache: '纹理缓存', failed: '加载失败', loading: '加载中',
    resolution: '静止 / 移动分辨率', limit: '纹理边长上限', capabilities: '浏览器能力', yes: '可用', no: '不可用',
    checks: '地形检测', hint: '各阶段采样颜色数', run: '运行检测', rerun: '重新检测', cancel: '停止', working: '检测中…', stopped: '已停止',
    decoded: '解码后', uploaded: '上传后', compressed: '压缩后', sampled: '地图采样',
    device: '图形初始化', timeout: '检测超时', failure: '检测失败', dark: '检测到大面积变黑或纯色', passed: '两张瓦片均通过检测',
    repeated: '两张瓦片画面相同', blocks: '复制差异块', empty: '全黑端点块',
    report: '查看报告', measured: '检测后端', steps: '检测明细',
  },
});
