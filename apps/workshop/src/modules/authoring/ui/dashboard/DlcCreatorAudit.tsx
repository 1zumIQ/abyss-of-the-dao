export interface DlcCreatorAuditProps {
  profileId: string;
}

export function DlcCreatorAudit({ profileId }: DlcCreatorAuditProps) {
  return (
    <div>
      <dt>创建者审计</dt>
      <dd><code>{profileId}</code></dd>
    </div>
  );
}
