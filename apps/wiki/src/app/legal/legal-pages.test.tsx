/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';

import DisclaimerPage, { metadata } from './disclaimer/page';
import LegalLayout from './layout';

describe('disclaimer legal page', () => {
  it('renders the sole canonical legal document and current version', () => {
    const { container } = render(<DisclaimerPage />);

    expect(metadata.title).toBe(DAOYUAN_WIKI_LEGAL_DOCUMENT.title);
    expect(screen.getByRole('heading', {
      level: 1,
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.title,
    })).toBeInTheDocument();
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(
      DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE === DAOYUAN_WIKI_LEGAL_VERSION ? 2 : 1,
    );
    expect(container).toHaveTextContent('Workshop');
    expect(container).toHaveTextContent('个人信息说明');
    expect(container).toHaveTextContent('运营主体：道渊 WIKI');
    expect(container).toHaveTextContent('本服务不向中国大陆地区提供');
    expect(container).toHaveTextContent('不约定以中国大陆地区法律或法院作为默认');
    expect(container).toHaveTextContent('登录完成或短时间内失效');
    expect(container).toHaveTextContent('用于确认登录的记录，最长 30 天');
    expect(container).toHaveTextContent('只在完成该目的所需的短期内保留');
    expect(container).toHaveTextContent('访问和安全记录一般不超过 7 天');
    expect(container).toHaveTextContent('Discord');
    expect(container).toHaveTextContent('网站运行、内容传送和安全防护服务商');
    expect(container).toHaveTextContent('资料与文件保存服务商');
    expect(container).toHaveTextContent('互动、统计和滥用防护服务商');
    expect(container).toHaveTextContent('邮件与用户支持服务商');
    expect(container).toHaveTextContent('不得仅因提供技术或支持服务而自行决定');
    expect(container).toHaveTextContent('询问当前涉及的具体服务商、主要处理地点和保护方式');
    expect(screen.getAllByRole('link', {
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail,
    })[0]).toHaveAttribute(
      'href',
      `mailto:${DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail}`,
    );
    expect(container).not.toHaveTextContent('用户协议');
    expect(container).not.toHaveTextContent('隐私政策');
    expect(container).not.toHaveTextContent('中华人民共和国大陆地区法律');
    expect(container).not.toHaveTextContent('不满十四周岁');
    expect(screen.getByRole('link', { name: 'Discord 个人信息说明' })).toHaveAttribute(
      'href',
      'https://discord.com/privacy',
    );
    for (const internalDetail of [
      'Sentry',
      'Redis',
      'IndexedDB',
      'HttpOnly',
      'localStorage',
      'sessionStorage',
      'identify',
      'OAuth',
      'Registry',
      'CDN',
      'Cloudflare',
      'Neon',
      'Databricks',
      'Upstash',
      '10 分钟',
      '48 小时',
    ]) {
      expect(container).not.toHaveTextContent(internalDetail);
    }
    expect(container.textContent).not.toContain('《道渊》');
  });

  it('shows one concise legal document title in the header', () => {
    render(<LegalLayout><div>content</div></LegalLayout>);

    const navigation = screen.getByRole('navigation', { name: '法律文件' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(1);
    expect(within(navigation).getByRole('link', { name: '协议与声明' })).toHaveAttribute(
      'href',
      '/legal/disclaimer',
    );
    expect(navigation).not.toHaveTextContent('道渊 WIKI');
  });
});
