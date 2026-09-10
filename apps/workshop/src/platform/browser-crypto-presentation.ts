import type { WorkshopCryptoFailureReason } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

/** Shared recovery guidance for directory and installation verification. */
export function presentWorkshopCryptoFailure(reason: WorkshopCryptoFailureReason) {
  if (reason === 'CRYPTO_OPERATION_FAILED') {
    return {
      title: '安全校验暂时无法完成',
      description: '执行安全校验时发生异常。请重试；若仍然失败，请提供诊断信息反馈问题。',
      retryable: true,
    } as const;
  }
  return {
    title: '当前浏览器不支持所需的安全校验',
    description: '请更新浏览器后重试。如果正在应用内打开，请改用最新版独立浏览器；若已是最新版，请检查是否使用 HTTPS 安全连接。',
    retryable: false,
  } as const;
}
