import { describe, expect, it } from 'vitest';

import { presentWorkshopTavernActionError } from './tavern-action-error';
import { WorkshopTavernBridgeActionError } from './workshop-preview-errors';

describe('Tavern action failure presentation', () => {
  it('reports an observed-text limit in UTF-16 code units without exposing content', () => {
    const message = presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      }));

    expect(message).toContain('4194304 个 UTF-16 代码单元');
    expect(message).toContain('当前角色 Regex 替换文本');
    expect(message).not.toContain('MiB');
  });

  it('distinguishes snapshot capacity from an individual text limit', () => {
    const message = presentWorkshopTavernActionError('capture', new WorkshopTavernBridgeActionError(
      'host-incompatible', false,
      { stage: 'snapshot-encoding', field: 'snapshot', reason: 'size-limit-exceeded' },
    ));
    expect(message).toContain('读取容量上限');
    expect(message).not.toContain('UTF-16');
  });

  it('explains failed runtime security verification without blaming content', () => {
    const message = presentWorkshopTavernActionError('prepare',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'artifact-verification', field: 'registry-snapshot',
      }));
    expect(message).toContain('运行环境未能完成安全校验');
    expect(message).toContain('本次尚未应用');
    expect(message).toContain('请重试');
    expect(message).not.toContain('更新浏览器');
    expect(message).not.toContain('安装内容或应用计划验证失败');
  });

  it('distinguishes a confirmed pre-write failure from a possibly partial write', () => {
    const before = presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('write-failed', false, { stage: 'apply-preflight', field: 'regexes' }));
    expect(before).toContain('尚未修改');
    expect(before).not.toContain('部分改变');
    const partial = presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('write-failed', true, { stage: 'apply-write', field: 'regexes' }));
    expect(partial).toContain('可能已部分改变');
    expect(partial).not.toContain('尚未修改');
  });

  it('keeps invalid content and unreadable Tavern data distinct', () => {
    expect(presentWorkshopTavernActionError('prepare',
      new WorkshopTavernBridgeActionError('verification-failed', false, {
        stage: 'artifact-verification', field: 'artifacts',
      }))).toContain('安装内容或应用计划验证失败');
    expect(presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
      }))).toContain('本地 Tavern 数据无法安全读取');
  });
});
