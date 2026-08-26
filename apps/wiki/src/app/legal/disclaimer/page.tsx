import type { Metadata } from 'next';
import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';

import { LegalDocument } from '../_components/LegalDocument';

const document = getDaoyuanWikiLegalDocument('disclaimer');

export const metadata: Metadata = {
  title: document.title,
  description: '道渊 WIKI 与 Workshop 共用的免责声明。',
};

export default function DisclaimerPage() {
  return (
    <LegalDocument
      document={document}
      summary="请在使用资料、用户作品、MOD、脚本或第三方链接前阅读本文件。以下风险提示同时适用于道渊 WIKI 与 Workshop。"
    >
      <section className="c-legal-notice">
        <h2>重要提示</h2>
        <p>
          道渊 WIKI 是资料整理与社区创作服务，不代表任何原作者、游戏发行方、平台方或其他第三方权利人的官方立场。页面收录、自动校验、人工审核或 Workshop 发布均不等于官方认可，也不构成对准确性、合法性、安全性或适用性的保证。
        </p>
      </section>

      <section>
        <h2>一、资料与用户内容</h2>
        <p>
          Wiki 资料可能来自公开信息、社区整理或合理推断，受版本更新、翻译、录入和上下文差异影响，可能存在遗漏、延迟或错误。请以相关权利人正式发布的信息为准。
        </p>
        <p>
          Workshop 内容主要由用户创建并由相应投稿者负责。维护者可进行技术校验、审核与下架，但无法事先发现所有侵权、恶意或不兼容内容。发现问题时请停止使用并通过道渊 WIKI 正式页面公布的联系渠道反馈。
        </p>
      </section>

      <section>
        <h2>二、MOD、脚本与配置风险</h2>
        <div className="c-legal-notice">
          <p>
            安装或运行第三方 MOD、脚本、样式和配置前，请自行检查来源、权限、变更内容与依赖，并备份重要数据。此类内容可能修改应用行为、覆盖配置、造成兼容性问题、性能下降、数据丢失或安全风险。
          </p>
        </div>
        <p>
          Workshop 的预览、校验、审核、签名、发布记录或下载能力仅用于服务流程，不构成病毒查杀、完整安全审计、专业测试或适配承诺。你应在隔离或可恢复环境中验证内容，并自行判断是否适合目标软件和版本。
        </p>
      </section>

      <section>
        <h2>三、第三方服务与链接</h2>
        <p>
          登录、托管、数据库、对象存储、外部链接及目标应用由第三方独立运营，其可用性、内容、收费、数据处理和规则不受道渊 WIKI 维护者完全控制。访问第三方服务前，请自行审阅其条款与隐私规则。
        </p>
      </section>

      <section>
        <h2>四、可用性与数据</h2>
        <p>
          服务按现状和可用状态提供。维护者会采取合理措施保持安全与稳定，但不保证持续无中断、绝对无错误、永久保存或适合任何特定目的。维护、攻击、网络故障、第三方变更、不可抗力或功能调整可能造成延迟、中断、回滚或数据损失。请自行保留重要草稿、原始素材和已发布内容的副本。
        </p>
      </section>

      <section>
        <h2>五、责任限制</h2>
        <p>
          在适用法律允许的最大范围内，对于因依赖资料、使用用户内容、安装第三方内容、外部服务故障或未遵守本提示而产生的间接损失、预期利益损失或可由合理备份避免的数据损失，维护者不承担超出法律强制规定的责任。
        </p>
        <p>
          本条不排除因维护者故意或重大过失造成的责任，不限制人身损害、消费者法定权利，以及其他依法不得排除或限制的责任。若本免责声明与强制性法律冲突，以强制性法律为准，其余部分继续有效。
        </p>
      </section>
    </LegalDocument>
  );
}
