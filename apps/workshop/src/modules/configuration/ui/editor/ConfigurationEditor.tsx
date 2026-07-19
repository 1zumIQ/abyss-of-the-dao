'use client';

import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import type { WorkshopConfigurationReadModelV1 } from '@/modules/configuration/domain';

import { ConfigurationUpgradePlanner } from '../upgrade';
import { ConfigurationEntryEditor } from './ConfigurationEntryEditor';
import { ConfigurationGraphEditor } from './ConfigurationGraphEditor';

export interface ConfigurationEditorProps {
  readModel: WorkshopConfigurationReadModelV1;
}

type Stage = 'graph' | 'entries' | 'upgrade';

const stages = [
  { id: 'graph', label: '1. 依赖图' },
  { id: 'entries', label: '2. 条目配置' },
  { id: 'upgrade', label: '显式升级' },
] as const satisfies readonly Readonly<{ id: Stage; label: string }>[];

export function ConfigurationEditor({
  readModel,
}: ConfigurationEditorProps) {
  const [stage, setStage] = useState<Stage>('graph');

  return (
    <div className="c-configuration-editor">
      <nav className="c-configuration-stage-nav" aria-label="配置编辑阶段">
        {stages.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant={stage === item.id ? 'secondary' : 'ghost'}
            aria-pressed={stage === item.id}
            onClick={() => setStage(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </nav>

      <div className="c-configuration-stage" key={stage}>
        {stage === 'graph' ? (
          <ConfigurationGraphEditor readModel={readModel} />
        ) : stage === 'entries' ? (
          <ConfigurationEntryEditor readModel={readModel} />
        ) : (
          <ConfigurationUpgradePlanner readModel={readModel} />
        )}
      </div>
    </div>
  );
}
