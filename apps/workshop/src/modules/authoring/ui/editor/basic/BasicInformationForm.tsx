'use client';

import { Field, FieldLabel } from '@daoyuan/ui/field';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput, InputGroupTextarea } from '@daoyuan/ui/input-group';
import { useEffect, useMemo, useState } from 'react';

import {
  WORKSHOP_EDITOR_BASIC_MAX_BYTES,
  type WorkshopAuthoringBasicValueV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringEditorBasicV1,
} from '@/modules/authoring/domain';
import {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  packageSummarySchema,
  packageTitleSchema,
  packageVersionSchema,
  workshopPackageTagsSchema,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import { getBasicSection, saveBasicSection } from '../../api/basic';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { basicFieldIdForPointer, focusEditorElement } from '../navigation';
import { PackageCoverControl } from './PackageCoverControl';
import { PackageTagSelector } from './PackageTagSelector';


function byteLength(value: WorkshopAuthoringBasicValueV1): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

export interface BasicInformationFormProps {
  initial: WorkshopAuthoringEditorBasicV1;
  initialAssets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  variant?: 'full' | 'single_character';
  focusPointer?: string | null;
}

export function BasicInformationForm({
  editable,
  variant = 'full',
  focusPointer = null,
  initial,
  initialAssets,
}: BasicInformationFormProps) {
  const [touched, setTouched] = useState<
    ReadonlySet<keyof WorkshopAuthoringBasicValueV1>
  >(new Set());
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getBasicSection(initial.draftId);
      return {
        revision: loaded.revision,
        value: {
          version: loaded.version,
          displayName: loaded.displayName,
          summary: loaded.summary,
          tags: loaded.tags,
        },
      };
    },
    save: (value: WorkshopAuthoringBasicValueV1, expectedRevision: number) => (
      saveBasicSection(initial.draftId, expectedRevision, value)
    ),
  }), [initial.draftId]);
  const controller = useDraftSection<WorkshopAuthoringBasicValueV1>('basic', {
    revision: initial.revision,
    value: {
      version: initial.version,
      displayName: initial.displayName,
      summary: initial.summary,
      tags: initial.tags,
    },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'basic',
    target: { kind: 'basic', label: '基本信息' },
    valueSchema: workshopDraftWebMcpValueSchemas.basic,
    editable,
  });
  const value = controller.snapshot.value;
  const versionResult = packageVersionSchema.safeParse(value.version);
  const displayNameResult = packageTitleSchema.safeParse(value.displayName);
  const summaryResult = packageSummarySchema.safeParse(value.summary);
  const tagsResult = workshopPackageTagsSchema.safeParse(value.tags);
  const bytes = byteLength(value);
  const bytesExceeded = bytes > WORKSHOP_EDITOR_BASIC_MAX_BYTES;
  const versionIssues = useAuthoringFieldIssues({
    area: ['package', 'version'],
    pointer: '/version',
  });
  const displayNameIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/displayName',
  });
  const summaryIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/summary',
  });
  const tagIssues = useAuthoringFieldIssues({
    area: 'package',
    pointer: '/tags',
  });
  // blur 后就地显示校验错误;自动保存照常进行,不被错误态拦截。
  const versionError = versionIssues[0]?.message
    ?? (touched.has('version') && !versionResult.success ? '请输入不带前缀的三段版本号。' : null);
  const displayNameError = displayNameIssues[0]?.message
    ?? (touched.has('displayName') && !displayNameResult.success
      ? `标题不能为空、首尾不能包含空格，且最多 ${WORKSHOP_PACKAGE_TITLE_MAX_LENGTH} 个字符。`
      : null);
  const summaryError = summaryIssues[0]?.message
    ?? (touched.has('summary') && !summaryResult.success
      ? `简介不能为空、首尾不能包含空格，且最多 ${WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH} 个字符。`
      : null);
  const tagsError = tagIssues[0]?.message
    ?? (!tagsResult.success
      ? `请选择不超过 ${WORKSHOP_PACKAGE_TAG_MAX_COUNT} 个受支持的主题标签。`
      : null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      focusEditorElement(basicFieldIdForPointer(focusPointer));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusPointer]);

  function change<Key extends keyof WorkshopAuthoringBasicValueV1>(
    key: Key,
    next: WorkshopAuthoringBasicValueV1[Key],
  ) {
    controller.update({ ...value, [key]: next });
  }

  function blur(key: keyof WorkshopAuthoringBasicValueV1) {
    setTouched((current) => new Set(current).add(key));
  }

  return (
    <section className="c-basic" aria-labelledby="basic-title">
      <header className="c-basic-head">
        <div className="c-basic-head__title">
          <h2 id="basic-title">基本信息</h2>
          <WorkshopHelpHint label="基本信息">
            填写作品名称、版本号和简介，供读者在目录中查看。
          </WorkshopHelpHint>
        </div>
        <FeedbackHint label="基本信息保存" message={controller.snapshot.message} />
      </header>
      <div className="c-panel c-basic__panel">
        {variant === 'full' ? (
          <div className="c-basic__usage c-meter" data-state={bytesExceeded ? 'critical' : undefined}>
            <div className="c-meter__head">
              <span className="c-meter__label">基本信息内容大小</span>
              <span className="c-meter__value c-basic__usage-value">
                {bytes.toLocaleString('zh-CN')} / {WORKSHOP_EDITOR_BASIC_MAX_BYTES.toLocaleString('zh-CN')} 字节
                <FeedbackHint label="基本信息内容大小" message={bytesExceeded ? '已超过体积上限，请精简内容。' : null} />
              </span>
            </div>
            <div className="c-meter__track">
              <div
                className="c-meter__fill"
                style={{ width: `${Math.min(100, (bytes / WORKSHOP_EDITOR_BASIC_MAX_BYTES) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
        <div className="c-basic__grid">
          <Field data-invalid={versionError !== null}>
            <div className="c-basic__label-group">
              <FieldLabel htmlFor="draft-version">版本号</FieldLabel>
              <WorkshopHelpHint label="版本号" size="compact">
                使用三段数字，例如 1.2.0。更新已有作品时，版本号须高于已发布的版本。
              </WorkshopHelpHint>
            </div>
            <InputFeedback label="版本号" message={versionError} descriptionId="draft-version-error">
              <InputGroupInput
                id="draft-version"
                value={value.version}
                disabled={!editable}
                placeholder="1.2.0"
                inputMode="text"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={versionError ? 'draft-version-error' : undefined}
                aria-invalid={versionError !== null}
                onChange={(event) => change('version', event.currentTarget.value)}
                onBlur={() => blur('version')}
              />
            </InputFeedback>
          </Field>
          {variant === 'full' ? (
            <Field data-invalid={displayNameError !== null}>
              <div className="c-basic__label-row">
                <div className="c-basic__label-group">
                  <FieldLabel htmlFor="draft-display-name">作品名称</FieldLabel>
                  <WorkshopHelpHint label="作品名称" size="compact">
                    展示在目录和作品详情页，可在发布新版时修改。
                  </WorkshopHelpHint>
                </div>
                <span className="c-basic__count">{value.displayName.length} / {WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}</span>
              </div>
              <InputFeedback label="作品名称" message={displayNameError} descriptionId="draft-display-name-error">
                <InputGroupInput
                  id="draft-display-name"
                  value={value.displayName}
                  disabled={!editable}
                  maxLength={WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}
                  aria-describedby={displayNameError ? 'draft-display-name-error' : undefined}
                  aria-invalid={displayNameError !== null}
                  onChange={(event) => change('displayName', event.currentTarget.value)}
                  onBlur={() => blur('displayName')}
                />
              </InputFeedback>
            </Field>
          ) : null}
          <Field data-invalid={summaryError !== null} className="c-basic__field--full">
            <div className="c-basic__label-row">
              <div className="c-basic__label-group">
                <FieldLabel htmlFor="draft-summary">短简介</FieldLabel>
                <WorkshopHelpHint label="短简介" size="compact">
                  {variant === 'full' ? '简要介绍作品，展示在目录卡片上。详细说明可填写在 README 中。' : '用一句话介绍这个角色。'}
                </WorkshopHelpHint>
              </div>
              <span className="c-basic__count">{value.summary.length} / {WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH}</span>
            </div>
            <InputFeedback label="短简介" message={summaryError} descriptionId="draft-summary-error">
              <InputGroupTextarea
                id="draft-summary"
                className="c-basic__summary"
                value={value.summary}
                disabled={!editable}
                maxLength={WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH}
                aria-describedby={summaryError ? 'draft-summary-error' : undefined}
                aria-invalid={summaryError !== null}
                onChange={(event) => change('summary', event.currentTarget.value)}
                onBlur={() => blur('summary')}
              />
            </InputFeedback>
          </Field>
          {variant === 'full' ? (
            <Field data-invalid={tagsError !== null} className="c-basic__field--full">
              <PackageTagSelector
                feedback={<FeedbackHint label="主题标签" message={tagsError} />}
                disabled={!editable}
                value={value.tags}
                onChange={(tags) => change('tags', tags)}
              />
            </Field>
          ) : null}
        </div>
        {variant === 'full' ? <PackageCoverControl editable={editable} initial={initialAssets} /> : null}
      </div>
    </section>
  );
}
