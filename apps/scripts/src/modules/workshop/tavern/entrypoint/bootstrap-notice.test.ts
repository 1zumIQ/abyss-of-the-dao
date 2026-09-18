import { describe, expect, it, vi } from 'vitest';
import {
  WorkshopRuntimeAdmissionError,
  brandWorkshopTavernFailure,
} from '../runtime/contracts';
import { WorkshopBootstrapError } from './bootstrap-error';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

function notice(failure: unknown) {
  const error = vi.fn();
  showWorkshopBootstrapFailure({ toastr: { error } } as unknown as Window, failure);
  return error.mock.calls[0]!;
}

describe('Workshop bootstrap failure notice', () => {
  it('offers an escalation for unknown errors without exposing arbitrary payloads', () => {
    const [message, title, options] = notice(new TypeError('<private error payload>'));
    expect(title).toContain('启动异常');
    expect(message).toContain('若无效');
    expect(message).toContain('[DaoYuan Workshop]');
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('asks for a whole-page upgrade only for a recognized legacy runtime', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('legacy'));
    expect(title).toContain('更新页面');
    expect(message).toContain('保存');
    expect(message).toContain('刷新整个酒馆页面');
  });

  it('explains persistent release conflicts and asks to check both script scopes', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('different-release'));
    expect(title).toContain('版本冲突');
    expect(message).toContain('全局脚本和角色卡脚本');
    expect(message).toContain('同一版本与渠道');
  });

  it.each([
    ['foreign', '接口被占用'],
    ['incompatible', '不兼容'],
    ['disposing', '正在关闭'],
    ['disposed', '已停止运行'],
    ['incomplete', '初始化未完成'],
  ] as const)('explains the runtime state for %s', (reason, titleFragment) => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError(reason));
    expect(title).toContain(titleFragment);
    expect(message).toContain('错误详情');
  });

  it.each([
    ['helper-api-missing', '酒馆助手'],
    ['host-api-missing', '酒馆助手'],
    ['host-unavailable', '酒馆助手中运行'],
    ['context-unavailable', '上下文'],
    ['character-refresh-unavailable', '角色刷新'],
    ['character-refresh-timeout', '20 秒'],
    ['controller-timeout', '脚本资源'],
    ['public-api-conflict', '占用'],
    ['public-api-publication-failed', '注册'],
    ['button-api-missing', '/dymod'],
    ['slash-command-unavailable', '道渊工坊'],
    ['slash-command-registration-failed', '同名命令'],
  ] as const)('provides actionable guidance for %s', (reason, guidance) => {
    const [message] = notice(new WorkshopBootstrapError(reason, 'private details'));
    expect(message).toContain(guidance);
    expect(message).not.toContain('private details');
  });

  it('does not infer a known diagnosis from an arbitrary error message', () => {
    const [, title] = notice(new Error('JS-Slash-Runner initializeGlobal is unavailable'));
    expect(title).toContain('启动异常');
  });

  it('names the missing interface and its restore path for capability failures', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'host-api-missing',
      'JS-Slash-Runner capability is missing: getCurrentCharacterId',
      'getCurrentCharacterId',
    ));
    expect(title).toContain('接口不完整');
    expect(message).toContain('getCurrentCharacterId');
    expect(message).toContain('酒馆助手');
    expect(message).toContain('[DaoYuan Workshop]');
  });

  it('renders a capability failure without the template placeholder when the name is absent', () => {
    const [message] = notice(new WorkshopBootstrapError('host-api-missing', 'capability is missing'));
    expect(message).not.toContain('{capability}');
  });

  it('recognizes a foreign realm copy of the classified errors through the reason brand', () => {
    const foreignRealmError = new Error('Workshop runtime has been disposed');
    brandWorkshopTavernFailure(foreignRealmError, 'disposed');
    const [message, title] = notice(foreignRealmError);
    expect(title).toContain('已停止运行');
    expect(message).toContain('错误详情');
  });

  it('escalates a reason this release does not recognize instead of guessing', () => {
    const futureReleaseError = new Error('Workshop runtime requires a newer loader');
    brandWorkshopTavernFailure(futureReleaseError, 'future-reason');
    const [message, title] = notice(futureReleaseError);
    expect(title).toContain('启动异常');
    expect(message).not.toContain('future-reason');
  });

  it('does not replace the original failure when host presentation is unavailable', () => {
    expect(() => showWorkshopBootstrapFailure({} as Window, new Error('original'))).not.toThrow();
    expect(() => showWorkshopBootstrapFailure({ toastr: { error() { throw new Error('host'); } } } as unknown as Window,
      new Error('original'))).not.toThrow();
  });
});
