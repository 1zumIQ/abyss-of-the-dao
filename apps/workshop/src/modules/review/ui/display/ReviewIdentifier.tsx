/**
 * 长标识符(包 ID、提交编号、发布者 ID):单行折叠,点击展开完整值。
 * 原生 details/summary,零 JS、自带键盘与读屏语义;`min-width: 0` 切断
 * 不可断行字符串对网格/弹性轨道的 min-content 撑爆(概览卡片溢出根因)。
 */
export function ReviewIdentifier({
  className,
  value,
}: Readonly<{
  className?: string;
  value: string;
}>) {
  return (
    <details
      className={className === undefined
        ? 'c-review-identifier'
        : `c-review-identifier ${className}`}
    >
      <summary className="c-review-identifier__summary" title={value}>
        <code className="c-mono">{value}</code>
      </summary>
    </details>
  );
}
