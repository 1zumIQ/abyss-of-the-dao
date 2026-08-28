import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import type { ReactNode } from 'react';

export function LegalDocument({
  children,
  summary,
}: Readonly<{
  children: ReactNode;
  summary: string;
}>) {
  return (
    <article className="c-legal-document">
      <header className="c-legal-document__header">
        <p className="c-legal-document__eyebrow">道渊 WIKI · Workshop</p>
        <h1>{DAOYUAN_WIKI_LEGAL_DOCUMENT.title}</h1>
        <p className="c-legal-document__summary">{summary}</p>
        <dl className="c-legal-document__metadata">
          <div>
            <dt>版本</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_VERSION}</dd>
          </div>
          <div>
            <dt>生效日期</dt>
            <dd>{DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}</dd>
          </div>
        </dl>
      </header>
      <div className="c-legal-document__body">{children}</div>
      <footer className="c-legal-document__footer">
        <p>
          运营主体：{DAOYUAN_WIKI_LEGAL_DOCUMENT.operatorName}。投诉、侵权通知或个人信息请求，请发送邮件至{' '}
          <a href={`mailto:${DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail}`}>
            {DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail}
          </a>
          。请勿在公开留言或普通邮件正文中提交密码、验证码、证件原件或无关的未公开内容。
        </p>
      </footer>
    </article>
  );
}
