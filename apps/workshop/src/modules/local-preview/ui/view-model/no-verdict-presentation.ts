import type {
  LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain';

export type LocalPreviewNoVerdictPresentationV1 = Readonly<{
  title: string;
  description: string;
}>;

export function presentation(
  title: string,
  description: string,
): LocalPreviewNoVerdictPresentationV1 {
  return Object.freeze({ title, description });
}

export const localPreviewNoVerdictPresentationV1 = Object.freeze({
  checking: presentation('正在检查', '请稍候，结果会自动更新。'),
  'pending-card-context': presentation(
    '请选择角色卡',
    '选择后即可检查已安装扩展和已激活组件。',
  ),
  'unsupported-card': presentation(
    '暂时无法检查兼容性',
    '仍可查看已经识别的内容。',
  ),
  'package-release-not-in-snapshot': presentation(
    '找不到已安装的版本',
    '请刷新页面后重新选择角色卡。',
  ),
  'snapshot-expired': presentation(
    '当前预览已过期',
    '请刷新页面后重新选择角色卡。',
  ),
  cancelled: presentation('检查已取消', '上一次结果仍然保留。'),
  'network-incomplete': presentation(
    '检查没有完成',
    '部分内容加载失败，请重试。',
  ),
  'client-profile-limit-exceeded': presentation(
    '内容过多',
    '当前浏览器无法一次完成检查。',
  ),
  'resolution-incomplete': presentation(
    '本次调整尚未应用',
    '方案检查没有完成，请重新检查；若持续失败，请反馈问题。',
  ),
  'closure-incomplete': presentation(
    '部分内容尚未确认',
    '请稍后重试。',
  ),
}) satisfies Readonly<Record<
  LocalPreviewNoVerdictReason,
  LocalPreviewNoVerdictPresentationV1
>>;
