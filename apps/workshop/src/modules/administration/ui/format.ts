export function formatAdministrationDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

export function roleLabel(role: 'admin' | 'moderator'): string {
  return role === 'admin' ? '管理员' : '审核员';
}

export function statusLabel(status: 'active' | 'banned'): string {
  return status === 'active' ? '正常' : '已封禁';
}
