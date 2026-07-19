import { RegistryBadge } from './RegistryBadge';

export interface PackageTypeBadgeProps {
  type: 'dlc' | 'mod';
}

export function PackageTypeBadge({ type }: PackageTypeBadgeProps) {
  return (
    <RegistryBadge tone={type === 'dlc' ? 'default' : 'secondary'}>
      {type === 'dlc' ? '官方 DLC' : '社区 MOD'}
    </RegistryBadge>
  );
}
