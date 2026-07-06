var le=Object.defineProperty;var me=(e,n,t)=>n in e?le(e,n,{enumerable:!0,configurable:!0,writable:!0,value:t}):e[n]=t;var c=(e,n,t)=>me(e,typeof n!="symbol"?n+"":n,t);var W="data-daoyuan-term-processed";var ue=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function $(e,n,t){if(e.getAttribute(W)==="true")return{replacementCount:0};let r=L(t?.maxMatchesPerRoot,100),o=L(t?.maxTextNodesPerRoot,500),i=L(t?.maxTextCharactersPerRoot,1e5);if(r<=0||o<=0||i<=0||ge(e))return{replacementCount:0};let s=0,a=0,d=0,u=fe(e),l=u.nextNode();for(;l&&a<o&&d<i;){let E=r-s;if(E<=0)break;a+=1;let f=l.nodeValue??"",y=i-d,R=f.length>y?f.slice(0,y):f;d+=R.length;let w=n.findMatches(R,{maxMatches:E});if(w.length===0){l=u.nextNode();continue}let I=u.nextNode();pe(l,w),s+=w.length,l=I}return s>0&&e.setAttribute(W,"true"),{replacementCount:s}}function fe(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(t){return!t.nodeValue?.trim()||!t.parentElement||he(t.parentElement,e)||q(t.parentElement,e)?2:1}})}function he(e,n){let t=e;for(;t;){if(U(t))return!0;if(t===n)return!1;t=t.parentElement}return!1}function U(e){let n=e.tagName.toLowerCase();return n.startsWith("dao-")||ue.has(n)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function ge(e){let n=e;for(;n;){if(U(n))return!0;n=n.parentElement}return q(e)}function q(e,n){let t=e;for(;t;){if(t.hasAttribute("contenteditable"))return t.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(n&&t===n)return!1;t=t.parentElement}return!1}function pe(e,n){let t=e.ownerDocument,r=e.nodeValue??"",o=t.createDocumentFragment(),i=0;for(let s of n){if(s.start<i)continue;s.start>i&&o.append(t.createTextNode(r.slice(i,s.start)));let a=t.createElement("dao-term");a.setAttribute("data-term-id",s.recordId),a.textContent=r.slice(s.start,s.end),o.append(a),i=s.end}i<r.length&&o.append(t.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function L(e,n){return e===void 0?n:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function X(e){let n=be(e.records),t=Ee(n),r=Array.from(t.keys()).sort(Re),o=r.length>0?new RegExp(`(?=(${r.map(xe).join("|")}))`,"y"):null;return{findMatches(i,s){let a=ye(s?.maxMatches);return!o||a<=0||i.length===0?[]:Te(i,o,t,a)},getRecord(i){return n.get(i)}}}function be(e){let n=new Map;for(let t of e){let r=n.get(t.id);if(!r){n.set(t.id,{...t,terms:K(t.terms)});continue}r.terms=K([...r.terms,...t.terms])}return n}function K(e){return Array.from(new Set(e.map(n=>n.trim()).filter(Boolean)))}function Ee(e){let n=new Map;for(let t of e.values())for(let r of t.terms){let o={term:r,recordId:t.id,record:t},i=n.get(r);(!i||we(o,i)<0)&&n.set(r,o)}return n}function Te(e,n,t,r){let o=[],i;for(let s=0;s<e.length;s+=1){if(i&&s>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;n.lastIndex=s;let a=n.exec(e);if(!a)continue;let d=a[1],u=t.get(d);if(u){let l={start:s,end:s+d.length,text:d,recordId:u.recordId,record:u.record};(!i||ve(l,i)<0)&&(i=l)}}return i&&o.length<r&&o.push(i),o}function ve(e,n){let t=V(n)-V(e);return t!==0?t:e.start-n.start}function V(e){return e.end-e.start}function we(e,n){let t=Y(e.record.priority)-Y(n.record.priority);if(t!==0)return t;let r=B(e.record.kind)-B(n.record.kind);return r!==0?r:e.record.id.localeCompare(n.record.id)}function Y(e){return e??Number.POSITIVE_INFINITY}function ye(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function B(e){return e==="character"?0:1}function Re(e,n){let t=n.length-e.length;return t!==0?t:e.localeCompare(n)}function xe(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Me="v52",j="__DaoYuanTermWidgetState__",D="data-daoyuan-term-processed",Z="data-term-id",M="data-dao-registry-key",T="data-dao-widget-id",Ie=12e3,ee="daoyuan-embed",ke="https://cdn.daoyuan.mayuworld.com",z=tt(),p=z.instances,v=z.recordRegistry,F=class extends HTMLElement{constructor(){super();c(this,"handleClick",t=>{t.preventDefault(),t.stopPropagation(),Be(this)});this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let r=this.shadowRoot?.querySelector("button");if(r){r.focus(t);return}super.focus(t)}render(){if(!this.shadowRoot)return;let t=g(this.textContent??"");this.shadowRoot.innerHTML=`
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
    `}},C=class extends HTMLElement{constructor(){super();c(this,"registeredRecord");c(this,"anchor");c(this,"handleOutsidePointerDown",t=>{t.composedPath().includes(this)||this.close()});c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.close()});c(this,"handleViewportChange",()=>{this.anchor&&Q(this,this.anchor)});c(this,"handleOpenEmbed",()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),je(this,t),this.ownerDocument.body.append(t),this.remove()});this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&Q(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,r){this.registeredRecord=t,this.anchor=r instanceof HTMLElement?r:void 0,this.render()}close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,r=t.summary?.trim()?`<p class="summary">${g(t.summary.trim())}</p>`:"",o=Ye(this.registeredRecord),i=Ve(t),s=this.registeredRecord.safeHref?`<a href="${g(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",a=this.registeredRecord.safeEmbedHref?`<button class="embed-button" type="button" data-open-embed aria-label="Open embed">
          <span aria-hidden="true">&#8599;</span>
        </button>`:"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          box-sizing: border-box;
          color: #111827;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 2rem), 22rem);
          max-inline-size: min(calc(100dvw - 2rem), 22rem);
          position: fixed;
          z-index: 2147483646;
        }

        .card {
          background: #ffffff;
          border: 0.0625rem solid rgba(15, 23, 42, 0.12);
          border-radius: 0.75rem;
          box-shadow: 0 1rem 2.5rem rgba(15, 23, 42, 0.18);
          box-sizing: border-box;
          max-block-size: min(70dvh, 32rem);
          overflow: auto;
          padding: 0.875rem;
        }

        .content {
          align-items: flex-start;
          display: flex;
          gap: 0.75rem;
        }

        .thumbnail {
          aspect-ratio: 3 / 4;
          background: #f3f4f6;
          border-radius: 0.625rem;
          flex: 0 0 min(7rem, 34%);
          inline-size: min(7rem, 34%);
          object-fit: cover;
        }

        .body {
          min-inline-size: 0;
        }

        .meta {
          align-items: center;
          display: flex;
          flex-wrap: wrap;
          gap: 0.375rem;
          margin-block-end: 0.375rem;
        }

        .kind {
          background: rgba(15, 118, 110, 0.1);
          border: 0.0625rem solid rgba(15, 118, 110, 0.22);
          border-radius: 999rem;
          color: #0f766e;
          font-size: 0.75rem;
          font-weight: 700;
          line-height: 1.2;
          padding-block: 0.1875rem;
          padding-inline: 0.5rem;
        }

        .title {
          font-size: 1rem;
          font-weight: 700;
          line-height: 1.35;
          margin: 0;
        }

        .summary {
          color: #374151;
          font-size: 0.875rem;
          line-height: 1.5;
          margin: 0.5rem 0 0;
        }

        .actions {
          align-items: center;
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-block-start: 0.75rem;
        }

        a,
        button {
          align-items: center;
          border-radius: 0.5rem;
          box-sizing: border-box;
          display: inline-flex;
          font: inherit;
          font-size: 0.875rem;
          justify-content: center;
          min-block-size: 2.25rem;
          padding-block: 0.375rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        a {
          color: #0f766e;
        }

        button {
          background: #0f766e;
          border: 0;
          color: #ffffff;
          cursor: pointer;
        }

        .embed-button {
          border-radius: 999rem;
          inline-size: 2.25rem;
          padding-inline: 0;
        }

        a:focus-visible,
        button:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }
      </style>
      <article class="card" role="dialog" aria-label="${g(t.title)}">
        <div class="content">
          ${o}
          <div class="body">
            <div class="meta">
              <span class="kind" data-kind-badge>${g(i)}</span>
            </div>
            <h2 class="title">${g(t.title)}</h2>
            ${r}
            <div class="actions">
              ${s}
              ${a}
            </div>
          </div>
        </div>
      </article>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},_=class extends HTMLElement{constructor(){super();c(this,"returnFocusElement");c(this,"frameLoadTimeoutId");c(this,"iframeFailed",!1);c(this,"focusRestored",!1);c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.requestClose()});c(this,"handleMessage",t=>{let r=N(b(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==r||t.source!==o||Ze(t.data)&&this.closeModal()});c(this,"handleClose",()=>{this.requestClose()});c(this,"handleFrameLoad",()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")});c(this,"handleFrameError",()=>{this.showFallback()});c(this,"showFallback",()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())});this.attachShadow({mode:"open"})}static get observedAttributes(){return["src","fallback-href"]}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,r,o){r!==o&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(t){let r=N(b(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;!r||!o||o.postMessage({source:ee,version:1,type:t},r)}scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,Ie))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=b(this.src),r=Je(this.fallbackHref,t),o=t?`<iframe title="DaoYuan embed" src="${g(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",i=r?`<a href="${g(r)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",s=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${i}
        </div>`:"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          color: #111827;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        .overlay {
          align-items: center;
          background: rgba(15, 23, 42, 0.58);
          box-sizing: border-box;
          display: flex;
          inset: 0;
          justify-content: center;
          padding: clamp(1rem, 3dvw, 2rem);
          position: fixed;
        }

        .frame {
          background: #ffffff;
          border-radius: 0.875rem;
          box-shadow: 0 1.5rem 4rem rgba(15, 23, 42, 0.28);
          box-sizing: border-box;
          display: grid;
          grid-template-rows: auto 1fr;
          inline-size: min(100%, 56rem);
          block-size: min(82dvh, 44rem);
          overflow: hidden;
        }

        .toolbar {
          align-items: center;
          border-block-end: 0.0625rem solid rgba(15, 23, 42, 0.1);
          display: flex;
          justify-content: flex-end;
          min-block-size: 2.75rem;
          padding-inline: 0.5rem;
        }

        button {
          align-items: center;
          background: transparent;
          border: 0;
          border-radius: 999rem;
          color: #111827;
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          font-size: 1.25rem;
          inline-size: 2.25rem;
          justify-content: center;
          min-block-size: 2.25rem;
        }

        button:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }

        iframe {
          border: 0;
          block-size: 100%;
          inline-size: 100%;
        }

        .fallback {
          align-self: center;
          box-sizing: border-box;
          color: #374151;
          justify-self: center;
          max-inline-size: 28rem;
          padding: 1.25rem;
          text-align: center;
        }

        .fallback__title {
          color: #111827;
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
          border: 0.0625rem solid rgba(15, 118, 110, 0.28);
          border-radius: 0.5rem;
          color: #0f766e;
          display: inline-flex;
          font-size: 0.875rem;
          padding-block: 0.5rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        .fallback a:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }
      </style>
      <div class="overlay" data-close>
        <section class="frame" role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          <div class="toolbar">
            <button type="button" data-close aria-label="Close">&times;</button>
          </div>
          ${this.iframeFailed?s:o}
        </section>
      </div>
    `,this.shadowRoot.querySelectorAll("[data-close]").forEach(d=>{d.addEventListener("click",u=>{u.target===d&&this.handleClose()})});let a=this.shadowRoot.querySelector("iframe");a?(a.addEventListener("load",this.handleFrameLoad),a.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},O=class extends HTMLElement{};async function Se(e={}){if(!ae())throw new Error("DaoYuanTermWidget is not supported in this browser.");ne();let n=e.version??Me,t=Qe(e.origin??new URL(import.meta.url).origin),r=e.indexUrl??`${t}/widgets/term-index/${n}.json`,o=Ke(e.root);De(o,e.messageSelector);let i;try{i=await Le(r)}catch(m){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",m),m}let s=`dao-widget-${z.nextInstanceId+=1}`,a=se(t,i.canonicalOrigin),d=Ge(t,i.canonicalOrigin),u=Ue(s,i.records,a,d),l=X(i),E=!1,f=new Set,y={},R={childList:!0,characterData:!0,subtree:!0},w=()=>{let m=y.current;!m||m.disposed||!p.has(s)||I(m)},I=(m,h)=>{x.disconnect();try{h?re(h,l,e.maxMatchesPerRoot,s):Fe(o,l,e.messageSelector,e.maxMatchesPerRoot,s)}finally{x.takeRecords(),!m.disposed&&p.has(s)&&x.observe(o,R)}},de=m=>{for(let h of m)f.add(h);f.size!==0&&(E||(E=!0,queueMicrotask(()=>{E=!1;let h=y.current;if(h&&!h.disposed&&p.has(s)){let ce=Array.from(f);f.clear(),I(h,ce)}else f.clear()})))},x=new MutationObserver(m=>{let h=_e(o,e.messageSelector,m);h.size>0&&de(h)}),k={id:s,observer:x,registryKeys:u,root:o,disposed:!1,refresh:w,uninstall(){te(s)}};y.current=k;try{x.observe(o,R),p.set(s,k),w()}catch(m){throw Ae(k),m}return{id:s,refresh:w,uninstall:k.uninstall}}function te(e){let n=e?[e]:Array.from(p.keys());for(let t of n){let r=p.get(t);if(r){r.disposed=!0,r.observer.disconnect(),ie(t),oe(r.root,t);for(let o of r.registryKeys)v.delete(o);p.delete(t)}}(!e||p.size===0)&&(Xe(),v.clear())}function ne(){ae()&&(S("dao-term",F),S("dao-term-popover",C),S("dao-modal-frame",_),S("dao-term-widget",O))}function S(e,n){customElements.get(e)||customElements.define(e,n)}function De(e,n){n?.trim()&&(e instanceof Element&&e.matches(n),e.querySelectorAll(n))}function Ae(e){e.disposed=!0,e.observer.disconnect(),ie(e.id),oe(e.root,e.id);for(let n of e.registryKeys)v.delete(n);p.delete(e.id)}async function Le(e){let n=await fetch(e);if(!n.ok)throw new Error(`Failed to load DaoYuan term index: ${n.status}`);return await n.json()}function Fe(e,n,t,r,o){return re(Ce(e,t),n,r,o)}function re(e,n,t,r){let o=0;for(let i of e){let s=$(i,n,{maxMatchesPerRoot:t});o+=s.replacementCount,$e(i,r)}return o}function Ce(e,n){if(n?.trim()){let t=new Set;return e instanceof Element&&e.matches(n)&&t.add(e),e.querySelectorAll(n).forEach(r=>t.add(r)),Array.from(t)}return e instanceof Element?[e]:e instanceof Document?e.body?[e.body]:[e.documentElement]:Array.from(e.children)}function _e(e,n,t){let r=new Set;for(let o of t)He(o)||(G(r,e,n,o.target),o.addedNodes.forEach(i=>{G(r,e,n,i),Oe(r,e,n,i)}));return r.forEach(o=>o.removeAttribute(D)),r}function G(e,n,t,r){let o=r instanceof Element?r:r.parentElement;if(!o||!A(n,o))return;let i=ze(n,t,o);i&&e.add(i)}function Oe(e,n,t,r){!t?.trim()||!(r instanceof Element)||r.querySelectorAll(t).forEach(o=>{A(n,o)&&e.add(o)})}function He(e){if(e.type!=="childList")return!1;let n=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return n.length>0&&n.every(Ne)}function Ne(e){if(!(e instanceof Element))return!1;let n=e.tagName.toLowerCase();return n==="dao-term-popover"||n==="dao-modal-frame"||e.hasAttribute(T)}function ze(e,n,t){if(n?.trim()){let r=t.matches(n)?t:t.closest(n);return r&&A(e,r)?r:void 0}return e instanceof Element?e:e instanceof Document?e.body??e.documentElement:t}function A(e,n){return e instanceof Document?e.documentElement.contains(n):e instanceof Element&&e===n||e.contains(n)}function oe(e,n){let t=new Set;for(let r of Pe(e)){if(r.getAttribute(T)!==n)continue;let o=We(r,e);o&&t.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}t.forEach(r=>r.removeAttribute(D))}function Pe(e){let n=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&n.push(e),e.querySelectorAll("dao-term").forEach(t=>{n.push(t)}),n}function We(e,n){let t=e.parentElement;for(;t&&A(n,t);){if(t.hasAttribute(D))return t;if(t===n)break;t=t.parentElement}return n instanceof Element&&n.hasAttribute(D)?n:void 0}function $e(e,n){let t=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of t){if(r.hasAttribute(M))continue;let o=r.getAttribute(Z);if(!o)continue;let i=P(n,o);v.has(i)&&(r.setAttribute(M,i),r.setAttribute(T,n))}}function Ue(e,n,t,r){let o=new Set;for(let i of n){let s=P(e,i.id);v.set(s,{record:i,safeHref:b(i.href,{allowedOrigins:t}),safeEmbedHref:b(i.embedHref,{allowedOrigins:t}),safeImageThumb:b(i.imageThumb,{allowedOrigins:r})}),o.add(s)}return o}function P(e,n){return`${e}:${n}`}function qe(e){let n=e.getAttribute(Z),t=e.getAttribute(T);if(!n)return;if(t){let o=P(t,n);return v.has(o)?o:void 0}let r=Array.from(v.keys()).filter(o=>o.endsWith(`:${n}`));return r.length===1?r[0]:void 0}function Ke(e){return e??document.body??document.documentElement}function Ve(e){if(e.kind==="character")return"Character";let n=e.category?.trim();return n?`Lore - ${n}`:"Lore"}function Ye(e){let{record:n,safeImageThumb:t}=e;if(!t)return"";let r=J(n.imageThumbSize?.width),o=J(n.imageThumbSize?.height),i=r?` width="${r}"`:"",s=o?` height="${o}"`:"";return`<img class="thumbnail" data-thumbnail src="${g(t)}" alt="${g(n.title)}"${i}${s} loading="lazy" decoding="async" />`}function J(e){if(e===void 0||!Number.isFinite(e))return;let n=Math.trunc(e);return n>0?n:void 0}function Be(e){let n=e.getAttribute(M)??qe(e),t=n?v.get(n):void 0;if(!n||!t)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(M,n);let o=e.getAttribute(T);o&&r.setAttribute(T,o),r.setRecord(t,e),e.ownerDocument.body.append(r)}function Q(e,n){let r=n.ownerDocument.documentElement,o=n.getBoundingClientRect(),i=parseFloat(getComputedStyle(r).fontSize)||16,s=window.innerWidth||r.clientWidth,a=window.innerHeight||r.clientHeight,d=i,u=Math.min(s-d*2,i*22),l=Math.min(a-d*2,i*32),E=et(o.left,d,s-u-d),f=o.bottom+i*.5;f+l>a-d&&(f=Math.max(d,o.top-l-i*.5)),e.style.insetInlineStart=`${Math.max(d,E)}px`,e.style.insetBlockStart=`${Math.max(d,f)}px`}function Xe(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function ie(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(n=>{n.getAttribute(T)===e&&n.remove()})}function je(e,n){for(let t of[T,M]){let r=e.getAttribute(t);r&&n.setAttribute(t,r)}}function se(e,n){let t=new Set;return H(t,e),H(t,n),t}function Ge(e,n){let t=new Set(se(e,n));return H(t,ke),t}function H(e,n){let t=b(n);t&&e.add(new URL(t).origin)}function Je(e,n){let t=n?N(n):"";return t?b(e,{allowedOrigins:new Set([t])}):b(e)}function b(e,n){let t=e?.trim();if(!t)return;let r;try{r=new URL(t)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(n?.allowedOrigins&&!n.allowedOrigins.has(r.origin)))return r.href}function Qe(e){return e.replace(/\/+$/,"")}function N(e){try{return new URL(e,window.location.href).origin}catch{return""}}function Ze(e){if(!e||typeof e!="object")return!1;let n=e;return n.source===ee&&n.version===1&&n.type==="close"}function et(e,n,t){return Math.min(Math.max(e,n),Math.max(n,t))}function ae(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function g(e){return e.replace(/[&<>"']/g,n=>{switch(n){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return n}})}function tt(){let e=window[j];if(e)return e;let n={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[j]=n,n}ne();window.DaoYuanTermWidget={install:Se,uninstall:te};export{Se as install,te as uninstall};
