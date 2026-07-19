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
    if (error.code === 'UPGRADE_TARGET_INVALID') return '所选 package 暂无更高的兼容正式版本。';
    if (error.code === 'UPGRADE_PLAN_EMPTY') return '当前 catalog 不会产生任何升级变化。';
    if (error.code === 'UPGRADE_PLAN_STALE') return '升级计划已经过期，请重新生成。';
    if (error.code === 'CONFIGURATION_REVISION_CONFLICT') {
      return '配置 revision 已变化，正在丢弃旧计划并读取最新状态。';
    }
    if (error.code === 'CONFIGURATION_QUOTA_EXCEEDED') {
      return '应用升级会超过配置持久化配额，请先删除不再需要的配置。';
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
      setMessage('计划已生成。应用前请检查全部图与条目变化。');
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
      setMessage('升级已按确认计划原子应用。');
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
    <section className="c-configuration-upgrade" aria-labelledby="upgrade-stage-title">
      <div className="c-configuration-stage-heading">
        <div>
          <p>Explicit migration</p>
          <h2 id="upgrade-stage-title">PackageRelease 升级</h2>
          <span>
            新 release 不会静默进入现有配置。先生成完整计划，再按 plan hash 确认应用。
          </span>
        </div>
        <Badge variant="outline">当前 revision {configuration.revision}</Badge>
      </div>

      {closure.packages.length > 0 ? (
        <fieldset className="c-configuration-upgrade__targets">
          <legend>选择要检查的已启用 package</legend>
          {closure.packages.map((workshopPackage) => {
            const inputId = `upgrade-${configuration.configurationId}-${workshopPackage.id}`;
            return (
              <label key={workshopPackage.id} htmlFor={inputId}>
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
            {pending === 'plan' ? '正在求解完整图…' : '生成升级计划'}
          </Button>
        </fieldset>
      ) : (
        <div className="c-configuration-empty-stage">
          当前配置没有可升级的 DLC / MOD package。
        </div>
      )}

      {plan ? (
        <div className="c-configuration-upgrade__confirmation">
          <ConfigurationUpgradePlanView
            planResult={plan}
          />
          <div className="c-configuration-upgrade__actions">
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
              {pending === 'apply' ? '正在重新校验并应用…' : '确认原子升级'}
            </Button>
          </div>
        </div>
      ) : null}

      <p className="c-configuration-message" aria-live="polite">
        {message ?? '只有显式升级会考虑更高版本；core 切换始终新建独立配置。'}
      </p>
    </section>
  );
}
