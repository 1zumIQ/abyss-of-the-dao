import {
  readWorkshopTavernFailureReason,
  type WorkshopRuntimeAdmissionReason,
} from '../runtime/contracts';
import type { WorkshopBootstrapFailureReason } from './bootstrap-error';

/** JS-Slash-Runner exposes the host's Toastr in its script iframe. */
export function showWorkshopBootstrapFailure(source: Window, failure: unknown): void {
  try {
    const toastr: unknown = Reflect.get(source, 'toastr');
    if (typeof toastr !== 'object' || toastr === null) return;
    const error: unknown = Reflect.get(toastr, 'error');
    if (typeof error !== 'function') return;
    const { title, message } = describeWorkshopBootstrapFailure(failure);
    error.call(toastr, `${message} 如仍无法打开，请反馈此提示及控制台中 [DaoYuan Workshop] 的错误详情。`, title, {
      timeOut: 0,
      extendedTimeOut: 0,
      closeButton: true,
      escapeHtml: true,
      preventDuplicates: true,
    });
  } catch {
    // Host presentation is best effort; the entrypoint reports the original error.
  }
}

type FailureNotice = Readonly<{ title: string; message: string }>;

const notices: Record<WorkshopRuntimeAdmissionReason | WorkshopBootstrapFailureReason | 'unknown', FailureNotice> = {
  legacy: {
    title: '创意工坊需要更新页面',
    message: '当前页面仍在运行旧版创意工坊。请先保存编辑内容，再刷新整个酒馆页面；若仍出现此提示，请检查是否同时启用了旧版脚本。',
  },
  'different-release': {
    title: '创意工坊版本冲突',
    message: '启动脚本与页面已加载的创意工坊版本不一致。请检查全局脚本和角色卡脚本，仅保留需要使用的同一版本与渠道，再保存内容并刷新整个酒馆页面。',
  },
  foreign: {
    title: '创意工坊接口被占用',
    message: '页面中的创意工坊接口已被其他对象占用。请检查重复或旧版创意工坊脚本，保存内容并刷新整个酒馆页面。',
  },
  incompatible: {
    title: '创意工坊运行环境不兼容',
    message: '页面中的创意工坊运行信息不符合当前版本要求。请检查创意工坊脚本版本，保存内容并刷新整个酒馆页面。',
  },
  disposing: {
    title: '创意工坊正在关闭',
    message: '当前创意工坊尚未完成清理。请先保存编辑内容，再刷新整个酒馆页面后打开。',
  },
  disposed: {
    title: '创意工坊已停止运行',
    message: '当前页面中的创意工坊已卸载或停止。请确认脚本已启用，保存内容并刷新整个酒馆页面。',
  },
  incomplete: {
    title: '创意工坊初始化未完成',
    message: '当前页面残留了未完成的启动状态。请保存内容并刷新整个酒馆页面；若再次失败，需要根据错误详情排查启动原因。',
  },
  'helper-api-missing': {
    title: '酒馆助手接口不可用',
    message: '酒馆助手未提供创意工坊需要的共享接口。请确认酒馆助手已启用、版本支持当前创意工坊，并通过酒馆助手运行此脚本。',
  },
  'host-api-missing': {
    title: '酒馆接口不完整',
    message: '当前酒馆缺少创意工坊需要的「{capability}」接口。请将酒馆助手更新到受支持的版本；若更新后仍出现，请检查酒馆本体版本是否兼容。保存内容并刷新整个酒馆页面重试。',
  },
  'host-unavailable': {
    title: '无法连接酒馆页面',
    message: '创意工坊无法访问所在的酒馆页面。请在酒馆助手中运行脚本，并确认酒馆主页面已加载完成。',
  },
  'context-unavailable': {
    title: '无法读取酒馆环境',
    message: '酒馆未提供可用的运行上下文。请确认酒馆与酒馆助手已加载完成，并检查版本兼容性。',
  },
  'character-refresh-unavailable': {
    title: '酒馆角色刷新功能不可用',
    message: '无法取得创意工坊需要的角色刷新功能。请检查酒馆版本兼容性，以及酒馆自身脚本是否加载成功。',
  },
  'character-refresh-timeout': {
    title: '连接酒馆功能超时',
    message: '等待酒馆角色刷新功能超过 20 秒。请检查酒馆脚本加载情况，保存内容后刷新整个酒馆页面重试。',
  },
  'controller-timeout': {
    title: '创意工坊启动超时',
    message: '等待创意工坊控制器就绪超过 20 秒。请检查网络及脚本资源是否加载成功，保存内容后刷新整个酒馆页面重试。',
  },
  'public-api-conflict': {
    title: '创意工坊共享接口冲突',
    message: '创意工坊共享接口已被另一对象占用。请检查重复或旧版创意工坊脚本，保存内容后刷新整个酒馆页面。',
  },
  'public-api-publication-failed': {
    title: '创意工坊接口注册失败',
    message: '酒馆助手未能注册创意工坊共享接口。请检查酒馆助手状态与版本兼容性。',
  },
  'button-api-missing': {
    title: '创意工坊按钮不可用',
    message: '酒馆助手未提供打开按钮需要的事件接口。请检查酒馆助手状态与版本兼容性；若命令已成功注册，可尝试输入 /dymod 打开。',
  },
  'slash-command-unavailable': {
    title: '创意工坊命令接口不可用',
    message: '酒馆未提供注册 /dymod 所需的命令接口。请检查酒馆版本兼容性；若按钮已成功注册，可尝试点击“道渊工坊”打开。',
  },
  'slash-command-registration-failed': {
    title: '创意工坊命令注册失败',
    message: '无法完成 /dymod 命令注册。请检查是否有其他脚本注册了同名命令；若按钮已成功注册，可尝试点击“道渊工坊”打开。',
  },
  unknown: {
    title: '创意工坊启动异常',
    message: '启动或打开创意工坊时发生了未识别的错误。请先保存内容，可尝试刷新整个酒馆页面；若无效，请提供错误详情以便排查。',
  },
};

const CAPABILITY_PLACEHOLDER = '{capability}';
const noticesByReason = new Map(Object.entries(notices));

function describeWorkshopBootstrapFailure(failure: unknown): FailureNotice {
  const reason = readWorkshopTavernFailureReason(failure);
  const notice = (typeof reason === 'string' ? noticesByReason.get(reason) : undefined)
    ?? notices.unknown;
  if (!notice.message.includes(CAPABILITY_PLACEHOLDER)) return notice;
  const capability = typeof failure === 'object' && failure !== null
    ? (failure as { capability?: unknown }).capability
    : undefined;
  const name = typeof capability === 'string' && capability !== '' ? capability : '未知';
  return { ...notice, message: notice.message.replace(CAPABILITY_PLACEHOLDER, () => name) };
}
