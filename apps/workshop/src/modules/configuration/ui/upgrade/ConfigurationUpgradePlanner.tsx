'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type {
  ConfigurationUpgradePlanResultV1,
  WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';

import {
  applyWorkshopConfigurationUpgrade,
  planWorkshopConfigurationUpgrade,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from '../api';
import { ConfigurationUpgradePlanView } from './ConfigurationUpgradePlanView';

export interface ConfigurationUpgradePlannerProps {
  readModel: WorkshopConfigurationReadModelV1;
}

function errorMessage(error: unknown): string {
  if (error instanceof WorkshopConfigurationApiError) {
    if (error.code === 'UPGRADE_TARGET_INVALID') return '所选 package 暂无更高的兼容版本。';
    if (error.code === 'UPGRADE_PLAN_EMPTY') return '当前内容目录不会产生任何升级变化。';
    if (error.code === 'UPGRADE_PLAN_STALE') return '升级计划已经过期，请重新生成。';
    if (error.code === 'CONFIGURATION_REVISION_CONFLICT') {
      return '配置已被其他修改更新，正在丢弃旧计划并读取最新状态。';
    }
    if (error.code === 'CONFIGURATION_QUOTA_EXCEEDED') {
      return '应用升级会超出配置数据空间上限，请先删除不再需要的配置。';
    }
    return error.issues[0]?.message ?? error.message;
  }
  if (error instanceof WorkshopConfigurationRequestError) return error.message;
  return '暂时无法处理升级计划。';
}

export function ConfigurationUpgradePlanner({
  readModel,
}: ConfigurationUpgradePlannerProps) {
  const router = useRouter();
  const configuration = readModel.configuration;
  const closure = configuration.lastValidClosure.data;
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [plan, setPlan] = useState<ConfigurationUpgradePlanResultV1 | null>(null);
  const [pending, setPending] = useState<'plan' | 'apply' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const packageNames = new Map(readModel.presentation.nodes
    .filter((node) => node.kind === 'package')
    .map((node) => [node.id, node.displayName] as const));

  function togglePackage(packageId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(packageId);
      else next.delete(packageId);
      return next;
    });
    setPlan(null);
    setMessage(null);
  }

  async function createPlan() {
    if (selectedIds.size === 0) return;
    setPending('plan');
    setMessage(null);
    setPlan(null);
    try {
      const result = await planWorkshopConfigurationUpgrade({
        configurationId: configuration.configurationId,
        expectedRevision: configuration.revision,
        packageIds: [...selectedIds].sort(),
      });
      setPlan(result);
      setMessage('计划已生成，确认前请检查全部变化。');
    } catch (error) {
      setMessage(errorMessage(error));
      if (
        error instanceof WorkshopConfigurationApiError
        && error.code === 'CONFIGURATION_REVISION_CONFLICT'
      ) router.refresh();
    } finally {
      setPending(null);
    }
  }

  async function applyPlan() {
    if (!plan) return;
    setPending('apply');
    setMessage(null);
    try {
      await applyWorkshopConfigurationUpgrade({
        configurationId: plan.plan.data.configurationId,
        expectedRevision: plan.plan.data.baseRevision,
        packageIds: plan.plan.data.packageIds,
        expectedPlanHash: plan.planHash,
      });
      setPlan(null);
      setSelectedIds(new Set());
      setMessage('升级已按确认的计划应用。');
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      if (shouldRefreshAfterConfigurationMutation(error, ['UPGRADE_PLAN_STALE'])) {
        setPlan(null);
        router.refresh();
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="l-stack" aria-labelledby="upgrade-stage-title">
      <div className="c-config-stage-head">
        <div className="c-config-stage-head__copy">
          <h2 className="c-config-stage-head__title" id="upgrade-stage-title">升级版本</h2>
          <p className="c-config-stage-head__description">
            新版本不会自动进入现有配置。先生成完整的升级计划，检查全部变化后再确认应用。
          </p>
        </div>
        <Badge variant="outline">revision {configuration.revision}</Badge>
      </div>

      {closure.packages.length > 0 ? (
        <fieldset className="c-config-targets">
          <legend>选择要升级的 package</legend>
          {closure.packages.map((workshopPackage) => {
            const inputId = `upgrade-${configuration.configurationId}-${workshopPackage.id}`;
            return (
              <label className="c-config-targets__option" key={workshopPackage.id} htmlFor={inputId}>
                <Checkbox
                  id={inputId}
                  checked={selectedIds.has(workshopPackage.id)}
                  disabled={pending !== null}
                  onCheckedChange={(checked) => {
                    if (typeof checked === 'boolean') {
                      togglePackage(workshopPackage.id, checked);
                    }
                  }}
                />
                <span>
                  <strong>{packageNames.get(workshopPackage.id) ?? workshopPackage.id}</strong>
                  <small>当前 v{workshopPackage.version}</small>
                </span>
              </label>
            );
          })}
          <Button
            type="button"
            variant="outline"
            disabled={selectedIds.size === 0 || pending !== null}
            onClick={() => void createPlan()}
          >
            {pending === 'plan' ? '正在生成计划…' : '生成升级计划'}
          </Button>
        </fieldset>
      ) : (
        <div className="c-empty">
          <p className="c-empty__description">当前配置没有可升级的 package。</p>
        </div>
      )}

      {plan ? (
        <div className="l-stack">
          <ConfigurationUpgradePlanView
            planResult={plan}
          />
          <div className="c-config-upgrade-actions">
            <Button
              type="button"
              variant="outline"
              disabled={pending !== null}
              onClick={() => {
                setPlan(null);
                setMessage('计划已取消，配置未改变。');
              }}
            >
              取消计划
            </Button>
            <Button
              type="button"
              disabled={pending !== null}
              onClick={() => void applyPlan()}
            >
              {pending === 'apply' ? '正在校验并应用…' : '确认升级'}
            </Button>
          </div>
        </div>
      ) : null}

      <p className="c-config-message" aria-live="polite">
        {message ?? '只有在这里确认升级，配置才会使用更高版本；Core 版本变化需要新建配置。'}
      </p>
    </section>
  );
}
