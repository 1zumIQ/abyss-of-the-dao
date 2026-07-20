'use client';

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
  { id: 'graph', label: '依赖图' },
  { id: 'entries', label: '条目配置' },
  { id: 'upgrade', label: '升级版本' },
] as const satisfies readonly Readonly<{ id: Stage; label: string }>[];

export function ConfigurationEditor({
  readModel,
}: ConfigurationEditorProps) {
  const [stage, setStage] = useState<Stage>('graph');

  return (
    <div className="c-config-editor">
      <div className="c-config-tabs">
        <div className="c-segmented" role="group" aria-label="配置编辑阶段">
          {stages.map((item) => (
            <button
              key={item.id}
              type="button"
              className="c-segmented__item"
              aria-pressed={stage === item.id}
              onClick={() => setStage(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div key={stage}>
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
