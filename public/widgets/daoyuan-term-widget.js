var de=Object.defineProperty;var ce=(e,n,t)=>n in e?de(e,n,{enumerable:!0,configurable:!0,writable:!0,value:t}):e[n]=t;var c=(e,n,t)=>ce(e,typeof n!="symbol"?n+"":n,t);var W="data-daoyuan-term-processed";var le=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function P(e,n,t){if(e.getAttribute(W)==="true")return{replacementCount:0};let r=A(t?.maxMatchesPerRoot,100),o=A(t?.maxTextNodesPerRoot,500),i=A(t?.maxTextCharactersPerRoot,1e5);if(r<=0||o<=0||i<=0||fe(e))return{replacementCount:0};let a=0,s=0,d=0,u=ue(e),l=u.nextNode();for(;l&&s<o&&d<i;){let h=r-a;if(h<=0)break;s+=1;let f=l.nodeValue??"",R=i-d,w=f.length>R?f.slice(0,R):f;d+=w.length;let y=n.findMatches(w,{maxMatches:h});if(y.length===0){l=u.nextNode();continue}let L=u.nextNode();ge(l,y),a+=y.length,l=L}return a>0&&e.setAttribute(W,"true"),{replacementCount:a}}function ue(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(t){return!t.nodeValue?.trim()||!t.parentElement||me(t.parentElement,e)||U(t.parentElement,e)?2:1}})}function me(e,n){let t=e;for(;t;){if($(t))return!0;if(t===n)return!1;t=t.parentElement}return!1}function $(e){let n=e.tagName.toLowerCase();return n.startsWith("dao-")||le.has(n)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function fe(e){let n=e;for(;n;){if($(n))return!0;n=n.parentElement}return U(e)}function U(e,n){let t=e;for(;t;){if(t.hasAttribute("contenteditable"))return t.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(n&&t===n)return!1;t=t.parentElement}return!1}function ge(e,n){let t=e.ownerDocument,r=e.nodeValue??"",o=t.createDocumentFragment(),i=0;for(let a of n){if(a.start<i)continue;a.start>i&&o.append(t.createTextNode(r.slice(i,a.start)));let s=t.createElement("dao-term");s.setAttribute("data-term-id",a.recordId),s.textContent=r.slice(a.start,a.end),o.append(s),i=a.end}i<r.length&&o.append(t.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function A(e,n){return e===void 0?n:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function B(e){let n=he(e.records),t=pe(n),r=Array.from(t.keys()).sort(we),o=r.length>0?new RegExp(`(?=(${r.map(ye).join("|")}))`,"y"):null;return{findMatches(i,a){let s=Te(a?.maxMatches);return!o||s<=0||i.length===0?[]:be(i,o,t,s)},getRecord(i){return n.get(i)}}}function he(e){let n=new Map;for(let t of e){let r=n.get(t.id);if(!r){n.set(t.id,{...t,terms:q(t.terms)});continue}r.terms=q([...r.terms,...t.terms])}return n}function q(e){return Array.from(new Set(e.map(n=>n.trim()).filter(Boolean)))}function pe(e){let n=new Map;for(let t of e.values())for(let r of t.terms){let o={term:r,recordId:t.id,record:t},i=n.get(r);(!i||ve(o,i)<0)&&n.set(r,o)}return n}function be(e,n,t,r){let o=[],i;for(let a=0;a<e.length;a+=1){if(i&&a>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;n.lastIndex=a;let s=n.exec(e);if(!s)continue;let d=s[1],u=t.get(d);if(u){let l={start:a,end:a+d.length,text:d,recordId:u.recordId,record:u.record};(!i||Ee(l,i)<0)&&(i=l)}}return i&&o.length<r&&o.push(i),o}function Ee(e,n){let t=K(n)-K(e);return t!==0?t:e.start-n.start}function K(e){return e.end-e.start}function ve(e,n){let t=V(e.record.priority)-V(n.record.priority);if(t!==0)return t;let r=Y(e.record.kind)-Y(n.record.kind);return r!==0?r:e.record.id.localeCompare(n.record.id)}function V(e){return e??Number.POSITIVE_INFINITY}function Te(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function Y(e){return e==="character"?0:1}function we(e,n){let t=n.length-e.length;return t!==0?t:e.localeCompare(n)}function ye(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Re="v52",X="__DaoYuanTermWidgetState__",D="data-daoyuan-term-processed",Z="data-term-id",M="data-dao-registry-key",v="data-dao-widget-id",xe=12e3,ee="daoyuan-embed",z=Qe(),p=z.instances,T=z.recordRegistry,F=class extends HTMLElement{constructor(){super();c(this,"handleClick",t=>{t.preventDefault(),t.stopPropagation(),qe(this)});this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let r=this.shadowRoot?.querySelector("button");if(r){r.focus(t);return}super.focus(t)}render(){if(!this.shadowRoot)return;let t=E(this.textContent??"");this.shadowRoot.innerHTML=`
      <style>
        :host {
          --dao-term-accent: #0f766e;
          --dao-term-bg: color-mix(in srgb, var(--dao-term-accent) 12%, transparent);
          --dao-term-fg: #0f513f;
          --dao-term-radius: 0.25rem;
          --dao-term-font: inherit;
          display: inline;
          font: var(--dao-term-font);
        }

        button {
          all: unset;
          border-block-end: 0.0625rem solid var(--dao-term-accent);
          border-radius: var(--dao-term-radius);
          background: var(--dao-term-bg);
          color: var(--dao-term-fg);
          cursor: pointer;
          display: inline;
          font: inherit;
          line-height: inherit;
          padding-inline: 0.125em;
          text-decoration: none;
        }

        button:focus-visible {
          outline: 0.125rem solid var(--dao-term-accent);
          outline-offset: 0.125rem;
        }
      </style>
      <button type="button" aria-haspopup="dialog">${t}</button>
    `}},C=class extends HTMLElement{constructor(){super();c(this,"registeredRecord");c(this,"anchor");c(this,"handleOutsidePointerDown",t=>{t.composedPath().includes(this)||this.close()});c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.close()});c(this,"handleViewportChange",()=>{this.anchor&&G(this,this.anchor)});c(this,"handleOpenEmbed",()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),Ve(this,t),this.ownerDocument.body.append(t),this.remove()});this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&G(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,r){this.registeredRecord=t,this.anchor=r instanceof HTMLElement?r:void 0,this.render()}close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,r=t.summary?.trim()?`<p class="summary">${E(t.summary.trim())}</p>`:"",o=Ue(t),i=this.registeredRecord.safeHref?`<a class="action-button action-button--page" data-open-page href="${E(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer" aria-label="Open full page">
          <span class="action-logo action-logo--site" aria-hidden="true"></span>
        </a>`:"",a=this.registeredRecord.safeEmbedHref?`<button class="action-button action-button--embed" type="button" data-open-embed aria-label="Open embed">
          <span class="action-logo action-logo--embed" aria-hidden="true"></span>
        </button>`:"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          --dao-popover-bg: rgba(12, 14, 10, 0.96);
          --dao-popover-border: rgba(228, 200, 120, 0.22);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-text: #f2ead8;
          --dao-popover-muted: #aaa08c;
          --dao-popover-gold: #e4c878;
          --dao-popover-jade: #85ad95;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          max-inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          position: fixed;
          z-index: 2147483646;
        }

        .card {
          background:
            linear-gradient(180deg, rgba(242, 234, 216, 0.06), rgba(242, 234, 216, 0.015)),
            var(--dao-popover-bg);
          border: 0.0625rem solid var(--dao-popover-border);
          border-radius: 0.375rem;
          box-shadow:
            0 1rem 2.375rem rgba(0, 0, 0, 0.42),
            inset 0 0 0 0.0625rem rgba(242, 234, 216, 0.045);
          box-sizing: border-box;
          max-block-size: min(52dvh, 16rem);
          overflow: auto;
          padding: 0.5rem;
          scrollbar-width: thin;
        }

        .header {
          align-items: center;
          display: flex;
          gap: 0.5rem;
          justify-content: space-between;
        }

        .identity {
          align-items: baseline;
          display: flex;
          gap: 0.375rem;
          min-inline-size: 0;
        }

        .kind {
          background: rgba(200, 164, 90, 0.12);
          border: 0.0625rem solid rgba(228, 200, 120, 0.2);
          border-radius: 999rem;
          color: var(--dao-popover-gold);
          flex: 0 0 auto;
          font-size: 0.6875rem;
          font-weight: 700;
          line-height: 1.2;
          padding-block: 0.125rem;
          padding-inline: 0.375rem;
        }

        .title {
          color: var(--dao-popover-text);
          flex: 1 1 auto;
          font-size: 0.875rem;
          font-weight: 700;
          line-height: 1.3;
          margin: 0;
          min-inline-size: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .summary {
          color: var(--dao-popover-muted);
          font-size: 0.8125rem;
          line-height: 1.45;
          margin: 0.375rem 0 0;
        }

        .actions {
          align-items: center;
          display: flex;
          flex: 0 0 auto;
          gap: 0.375rem;
        }

        .action-button {
          align-items: center;
          background: rgba(8, 10, 7, 0.95);
          border: 0.0625rem solid var(--dao-popover-border-soft);
          border-radius: 999rem;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          block-size: 1.75rem;
          inline-size: 1.75rem;
          justify-content: center;
          padding: 0;
          text-decoration: none;
          transition: background 140ms ease, border-color 140ms ease, transform 140ms ease;
        }

        .action-button:hover {
          background: rgba(8, 10, 7, 1);
          border-color: rgba(228, 200, 120, 0.42);
        }

        .action-button:active {
          transform: translateY(0.0625rem);
        }

        .action-logo--site {
          align-items: center;
          background:
            linear-gradient(135deg, rgba(228, 200, 120, 0.92), rgba(132, 162, 141, 0.78));
          block-size: 1rem;
          border-radius: 0.1875rem;
          color: #0c0e0a;
          display: inline-flex;
          font-size: 0.75rem;
          font-weight: 800;
          inline-size: 1rem;
          justify-content: center;
          line-height: 1;
        }

        .action-logo--site::before {
          content: "D";
        }

        .action-logo--embed {
          block-size: 0.9375rem;
          border: 0.09375rem solid var(--dao-popover-gold);
          border-radius: 0.1875rem;
          box-sizing: border-box;
          display: block;
          inline-size: 0.9375rem;
          position: relative;
        }

        .action-logo--embed::before {
          background: rgba(228, 200, 120, 0.9);
          block-size: 0.125rem;
          content: "";
          inline-size: 0.375rem;
          inset-block-start: 0.1875rem;
          inset-inline-end: 0.1875rem;
          position: absolute;
        }

        .action-logo--embed::after {
          background: rgba(228, 200, 120, 0.2);
          block-size: 0.3125rem;
          border-radius: 0.0625rem;
          content: "";
          inline-size: 0.5rem;
          inset-block-end: 0.15625rem;
          inset-inline-start: 0.15625rem;
          position: absolute;
        }

        .action-button:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <article class="card" role="dialog" aria-label="${E(t.title)}">
        <div class="header">
          <div class="identity">
            <span class="kind" data-kind-badge>${E(o)}</span>
            <h2 class="title">${E(t.title)}</h2>
          </div>
          <div class="actions">
            ${i}
            ${a}
          </div>
        </div>
        ${r}
      </article>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},_=class extends HTMLElement{constructor(){super();c(this,"returnFocusElement");c(this,"frameLoadTimeoutId");c(this,"iframeFailed",!1);c(this,"focusRestored",!1);c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.requestClose()});c(this,"handleMessage",t=>{let r=H(b(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==r||t.source!==o||Ge(t.data)&&this.closeModal()});c(this,"handleClose",()=>{this.requestClose()});c(this,"handleFrameLoad",()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")});c(this,"handleFrameError",()=>{this.showFallback()});c(this,"showFallback",()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())});this.attachShadow({mode:"open"})}static get observedAttributes(){return["src","fallback-href"]}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,r,o){r!==o&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(t){let r=H(b(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;!r||!o||o.postMessage({source:ee,version:1,type:t},r)}scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,xe))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=b(this.src),r=Xe(this.fallbackHref,t),o=t?`<iframe title="DaoYuan embed" src="${E(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",i=r?`<a href="${E(r)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",a=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${i}
        </div>`:"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          color: #f2ead8;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        .overlay {
          background: transparent;
          box-sizing: border-box;
          display: block;
          inset: 0;
          padding: 0;
          position: fixed;
        }

        .frame {
          background: rgba(8, 10, 7, 0.62);
          border: 0;
          border-radius: 0;
          box-shadow: 0 0 2.5rem rgba(0, 0, 0, 0.45);
          box-sizing: border-box;
          display: grid;
          grid-template-rows: 1fr;
          inline-size: 100dvw;
          block-size: 100dvh;
          overflow: hidden;
          position: relative;
        }

        iframe {
          background: transparent;
          border: 0;
          block-size: 100%;
          grid-area: 1 / 1;
          inline-size: 100%;
        }

        .fallback {
          align-self: center;
          box-sizing: border-box;
          color: #aaa08c;
          grid-area: 1 / 1;
          justify-self: center;
          max-inline-size: 28rem;
          padding: 1.25rem;
          text-align: center;
        }

        .fallback__title {
          color: #f2ead8;
          font-size: 1rem;
          font-weight: 700;
          margin: 0;
        }

        .fallback__text {
          font-size: 0.875rem;
          line-height: 1.5;
          margin-block: 0.5rem 1rem;
        }

        .fallback a {
          border: 0.0625rem solid rgba(228, 200, 120, 0.28);
          border-radius: 0.375rem;
          color: #e4c878;
          display: inline-flex;
          font-size: 0.875rem;
          padding-block: 0.5rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        .fallback a:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="overlay">
        <section class="frame" data-close role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          ${this.iframeFailed?a:o}
        </section>
      </div>
    `,this.shadowRoot.querySelectorAll("[data-close]").forEach(d=>{d.addEventListener("click",u=>{u.target===d&&this.handleClose()})});let s=this.shadowRoot.querySelector("iframe");s?(s.addEventListener("load",this.handleFrameLoad),s.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},O=class extends HTMLElement{};async function Me(e={}){if(!ae())throw new Error("DaoYuanTermWidget is not supported in this browser.");ne();let n=e.version??Re,t=je(e.origin??new URL(import.meta.url).origin),r=e.indexUrl??`${t}/widgets/term-index/${n}.json`,o=$e(e.root);ke(o,e.messageSelector);let i;try{i=await De(r)}catch(m){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",m),m}let a=`dao-widget-${z.nextInstanceId+=1}`,s=Ye(t,i.canonicalOrigin),d=We(a,i.records,s,t,i.canonicalOrigin),u=B(i),l=!1,h=new Set,f={},R={childList:!0,characterData:!0,subtree:!0},w=()=>{let m=f.current;!m||m.disposed||!p.has(a)||y(m)},y=(m,g)=>{x.disconnect();try{g?re(g,u,e.maxMatchesPerRoot,a):Se(o,u,e.messageSelector,e.maxMatchesPerRoot,a)}finally{x.takeRecords(),!m.disposed&&p.has(a)&&x.observe(o,R)}},L=m=>{for(let g of m)h.add(g);h.size!==0&&(l||(l=!0,queueMicrotask(()=>{l=!1;let g=f.current;if(g&&!g.disposed&&p.has(a)){let se=Array.from(h);h.clear(),y(g,se)}else h.clear()})))},x=new MutationObserver(m=>{let g=Ae(o,e.messageSelector,m);g.size>0&&L(g)}),k={id:a,observer:x,registryKeys:d,root:o,disposed:!1,refresh:w,uninstall(){te(a)}};f.current=k;try{x.observe(o,R),p.set(a,k),w()}catch(m){throw Ie(k),m}return{id:a,refresh:w,uninstall:k.uninstall}}function te(e){let n=e?[e]:Array.from(p.keys());for(let t of n){let r=p.get(t);if(r){r.disposed=!0,r.observer.disconnect(),ie(t),oe(r.root,t);for(let o of r.registryKeys)T.delete(o);p.delete(t)}}(!e||p.size===0)&&(Ke(),T.clear())}function ne(){ae()&&(I("dao-term",F),I("dao-term-popover",C),I("dao-modal-frame",_),I("dao-term-widget",O))}function I(e,n){customElements.get(e)||customElements.define(e,n)}function ke(e,n){n?.trim()&&(e instanceof Element&&e.matches(n),e.querySelectorAll(n))}function Ie(e){e.disposed=!0,e.observer.disconnect(),ie(e.id),oe(e.root,e.id);for(let n of e.registryKeys)T.delete(n);p.delete(e.id)}async function De(e){let n=await fetch(e);if(!n.ok)throw new Error(`Failed to load DaoYuan term index: ${n.status}`);return await n.json()}function Se(e,n,t,r,o){return re(Le(e,t),n,r,o)}function re(e,n,t,r){let o=0;for(let i of e){let a=P(i,n,{maxMatchesPerRoot:t});o+=a.replacementCount,Ne(i,r)}return o}function Le(e,n){if(n?.trim()){let t=new Set;return e instanceof Element&&e.matches(n)&&t.add(e),e.querySelectorAll(n).forEach(r=>t.add(r)),Array.from(t)}return e instanceof Element?[e]:e instanceof Document?e.body?[e.body]:[e.documentElement]:Array.from(e.children)}function Ae(e,n,t){let r=new Set;for(let o of t)Ce(o)||(j(r,e,n,o.target),o.addedNodes.forEach(i=>{j(r,e,n,i),Fe(r,e,n,i)}));return r.forEach(o=>o.removeAttribute(D)),r}function j(e,n,t,r){let o=r instanceof Element?r:r.parentElement;if(!o||!S(n,o))return;let i=Oe(n,t,o);i&&e.add(i)}function Fe(e,n,t,r){!t?.trim()||!(r instanceof Element)||r.querySelectorAll(t).forEach(o=>{S(n,o)&&e.add(o)})}function Ce(e){if(e.type!=="childList")return!1;let n=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return n.length>0&&n.every(_e)}function _e(e){if(!(e instanceof Element))return!1;let n=e.tagName.toLowerCase();return n==="dao-term-popover"||n==="dao-modal-frame"||e.hasAttribute(v)}function Oe(e,n,t){if(n?.trim()){let r=t.matches(n)?t:t.closest(n);return r&&S(e,r)?r:void 0}return e instanceof Element?e:e instanceof Document?e.body??e.documentElement:t}function S(e,n){return e instanceof Document?e.documentElement.contains(n):e instanceof Element&&e===n||e.contains(n)}function oe(e,n){let t=new Set;for(let r of He(e)){if(r.getAttribute(v)!==n)continue;let o=ze(r,e);o&&t.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}t.forEach(r=>r.removeAttribute(D))}function He(e){let n=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&n.push(e),e.querySelectorAll("dao-term").forEach(t=>{n.push(t)}),n}function ze(e,n){let t=e.parentElement;for(;t&&S(n,t);){if(t.hasAttribute(D))return t;if(t===n)break;t=t.parentElement}return n instanceof Element&&n.hasAttribute(D)?n:void 0}function Ne(e,n){let t=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of t){if(r.hasAttribute(M))continue;let o=r.getAttribute(Z);if(!o)continue;let i=N(n,o);T.has(i)&&(r.setAttribute(M,i),r.setAttribute(v,n))}}function We(e,n,t,r,o){let i=new Set;for(let a of n){let s=N(e,a.id);T.set(s,{record:a,safeHref:Q(a.href,r,o,t),safeEmbedHref:Q(a.embedHref,r,o,t)}),i.add(s)}return i}function N(e,n){return`${e}:${n}`}function Pe(e){let n=e.getAttribute(Z),t=e.getAttribute(v);if(!n)return;if(t){let o=N(t,n);return T.has(o)?o:void 0}let r=Array.from(T.keys()).filter(o=>o.endsWith(`:${n}`));return r.length===1?r[0]:void 0}function $e(e){return e??document.body??document.documentElement}function Ue(e){if(e.kind==="character")return"Character";let n=e.category?.trim();return n?`Lore - ${n}`:"Lore"}function qe(e){let n=e.getAttribute(M)??Pe(e),t=n?T.get(n):void 0;if(!n||!t)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(M,n);let o=e.getAttribute(v);o&&r.setAttribute(v,o),r.setRecord(t,e),e.ownerDocument.body.append(r)}function G(e,n){let r=n.ownerDocument.documentElement,o=n.getBoundingClientRect(),i=parseFloat(getComputedStyle(r).fontSize)||16,a=window.innerWidth||r.clientWidth,s=window.innerHeight||r.clientHeight,d=i,u=Math.min(a-d*2,i*22),l=Math.min(s-d*2,i*32),h=Je(o.left,d,a-u-d),f=o.bottom+i*.5;f+l>s-d&&(f=Math.max(d,o.top-l-i*.5)),e.style.insetInlineStart=`${Math.max(d,h)}px`,e.style.insetBlockStart=`${Math.max(d,f)}px`}function Ke(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function ie(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(n=>{n.getAttribute(v)===e&&n.remove()})}function Ve(e,n){for(let t of[v,M]){let r=e.getAttribute(t);r&&n.setAttribute(t,r)}}function Ye(e,n){let t=new Set;return J(t,e),J(t,n),t}function J(e,n){let t=b(n);t&&e.add(new URL(t).origin)}function Q(e,n,t,r){return b(Be(e,n,t),{allowedOrigins:r})}function Be(e,n,t){let r=e?.trim();if(!r)return;let o=b(n),i=b(t);if(!o||!i)return r;try{let a=new URL(r),s=new URL(o).origin,d=new URL(i).origin;return a.origin!==d||a.origin===s?r:`${s}${a.pathname}${a.search}${a.hash}`}catch{return r}}function Xe(e,n){let t=n?H(n):"";return t?b(e,{allowedOrigins:new Set([t])}):b(e)}function b(e,n){let t=e?.trim();if(!t)return;let r;try{r=new URL(t)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(n?.allowedOrigins&&!n.allowedOrigins.has(r.origin)))return r.href}function je(e){return e.replace(/\/+$/,"")}function H(e){try{return new URL(e,window.location.href).origin}catch{return""}}function Ge(e){if(!e||typeof e!="object")return!1;let n=e;return n.source===ee&&n.version===1&&n.type==="close"}function Je(e,n,t){return Math.min(Math.max(e,n),Math.max(n,t))}function ae(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function E(e){return e.replace(/[&<>"']/g,n=>{switch(n){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return n}})}function Qe(){let e=window[X];if(e)return e;let n={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[X]=n,n}ne();window.DaoYuanTermWidget={install:Me,uninstall:te};export{Me as install,te as uninstall};
