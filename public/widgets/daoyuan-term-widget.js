var me=Object.defineProperty;var ue=(e,n,t)=>n in e?me(e,n,{enumerable:!0,configurable:!0,writable:!0,value:t}):e[n]=t;var c=(e,n,t)=>ue(e,typeof n!="symbol"?n+"":n,t);var W="data-daoyuan-term-processed";var fe=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function $(e,n,t){if(e.getAttribute(W)==="true")return{replacementCount:0};let r=L(t?.maxMatchesPerRoot,100),i=L(t?.maxTextNodesPerRoot,500),o=L(t?.maxTextCharactersPerRoot,1e5);if(r<=0||i<=0||o<=0||pe(e))return{replacementCount:0};let s=0,a=0,d=0,u=he(e),l=u.nextNode();for(;l&&a<i&&d<o;){let E=r-s;if(E<=0)break;a+=1;let f=l.nodeValue??"",y=o-d,R=f.length>y?f.slice(0,y):f;d+=R.length;let w=n.findMatches(R,{maxMatches:E});if(w.length===0){l=u.nextNode();continue}let I=u.nextNode();be(l,w),s+=w.length,l=I}return s>0&&e.setAttribute(W,"true"),{replacementCount:s}}function he(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(t){return!t.nodeValue?.trim()||!t.parentElement||ge(t.parentElement,e)||q(t.parentElement,e)?2:1}})}function ge(e,n){let t=e;for(;t;){if(U(t))return!0;if(t===n)return!1;t=t.parentElement}return!1}function U(e){let n=e.tagName.toLowerCase();return n.startsWith("dao-")||fe.has(n)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function pe(e){let n=e;for(;n;){if(U(n))return!0;n=n.parentElement}return q(e)}function q(e,n){let t=e;for(;t;){if(t.hasAttribute("contenteditable"))return t.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(n&&t===n)return!1;t=t.parentElement}return!1}function be(e,n){let t=e.ownerDocument,r=e.nodeValue??"",i=t.createDocumentFragment(),o=0;for(let s of n){if(s.start<o)continue;s.start>o&&i.append(t.createTextNode(r.slice(o,s.start)));let a=t.createElement("dao-term");a.setAttribute("data-term-id",s.recordId),a.textContent=r.slice(s.start,s.end),i.append(a),o=s.end}o<r.length&&i.append(t.createTextNode(r.slice(o))),e.parentNode?.replaceChild(i,e)}function L(e,n){return e===void 0?n:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function X(e){let n=Ee(e.records),t=Te(n),r=Array.from(t.keys()).sort(xe),i=r.length>0?new RegExp(`(?=(${r.map(Me).join("|")}))`,"y"):null;return{findMatches(o,s){let a=Re(s?.maxMatches);return!i||a<=0||o.length===0?[]:ve(o,i,t,a)},getRecord(o){return n.get(o)}}}function Ee(e){let n=new Map;for(let t of e){let r=n.get(t.id);if(!r){n.set(t.id,{...t,terms:K(t.terms)});continue}r.terms=K([...r.terms,...t.terms])}return n}function K(e){return Array.from(new Set(e.map(n=>n.trim()).filter(Boolean)))}function Te(e){let n=new Map;for(let t of e.values())for(let r of t.terms){let i={term:r,recordId:t.id,record:t},o=n.get(r);(!o||ye(i,o)<0)&&n.set(r,i)}return n}function ve(e,n,t,r){let i=[],o;for(let s=0;s<e.length;s+=1){if(o&&s>=o.end&&(i.push(o),o=void 0,i.length>=r))return i;n.lastIndex=s;let a=n.exec(e);if(!a)continue;let d=a[1],u=t.get(d);if(u){let l={start:s,end:s+d.length,text:d,recordId:u.recordId,record:u.record};(!o||we(l,o)<0)&&(o=l)}}return o&&i.length<r&&i.push(o),i}function we(e,n){let t=V(n)-V(e);return t!==0?t:e.start-n.start}function V(e){return e.end-e.start}function ye(e,n){let t=Y(e.record.priority)-Y(n.record.priority);if(t!==0)return t;let r=B(e.record.kind)-B(n.record.kind);return r!==0?r:e.record.id.localeCompare(n.record.id)}function Y(e){return e??Number.POSITIVE_INFINITY}function Re(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function B(e){return e==="character"?0:1}function xe(e,n){let t=n.length-e.length;return t!==0?t:e.localeCompare(n)}function Me(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Ie="v52",j="__DaoYuanTermWidgetState__",D="data-daoyuan-term-processed",ee="data-term-id",M="data-dao-registry-key",T="data-dao-widget-id",ke=12e3,te="daoyuan-embed",Se="https://cdn.daoyuan.mayuworld.com",z=rt(),b=z.instances,v=z.recordRegistry,F=class extends HTMLElement{constructor(){super();c(this,"handleClick",t=>{t.preventDefault(),t.stopPropagation(),Xe(this)});this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let r=this.shadowRoot?.querySelector("button");if(r){r.focus(t);return}super.focus(t)}render(){if(!this.shadowRoot)return;let t=g(this.textContent??"");this.shadowRoot.innerHTML=`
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
    `}},C=class extends HTMLElement{constructor(){super();c(this,"registeredRecord");c(this,"anchor");c(this,"handleOutsidePointerDown",t=>{t.composedPath().includes(this)||this.close()});c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.close()});c(this,"handleViewportChange",()=>{this.anchor&&Q(this,this.anchor)});c(this,"handleOpenEmbed",()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),Ge(this,t),this.ownerDocument.body.append(t),this.remove()});this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&Q(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,r){this.registeredRecord=t,this.anchor=r instanceof HTMLElement?r:void 0,this.render()}close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,r=t.summary?.trim()?`<p class="summary">${g(t.summary.trim())}</p>`:"",i=Be(this.registeredRecord),o=Ye(t),s=this.registeredRecord.safeHref?`<a href="${g(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",a=this.registeredRecord.safeEmbedHref?`<button class="embed-button" type="button" data-open-embed aria-label="Open embed">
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
          ${i}
          <div class="body">
            <div class="meta">
              <span class="kind" data-kind-badge>${g(o)}</span>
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
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},_=class extends HTMLElement{constructor(){super();c(this,"returnFocusElement");c(this,"frameLoadTimeoutId");c(this,"iframeFailed",!1);c(this,"focusRestored",!1);c(this,"handleKeyDown",t=>{t.key==="Escape"&&this.requestClose()});c(this,"handleMessage",t=>{let r=N(p(this.src)??""),i=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==r||t.source!==i||tt(t.data)&&this.closeModal()});c(this,"handleClose",()=>{this.requestClose()});c(this,"handleFrameLoad",()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")});c(this,"handleFrameError",()=>{this.showFallback()});c(this,"showFallback",()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())});this.attachShadow({mode:"open"})}static get observedAttributes(){return["src","fallback-href"]}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,r,i){r!==i&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(t){let r=N(p(this.src)??""),i=this.shadowRoot?.querySelector("iframe")?.contentWindow;!r||!i||i.postMessage({source:te,version:1,type:t},r)}scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,ke))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=p(this.src),r=Ze(this.fallbackHref,t),i=t?`<iframe title="DaoYuan embed" src="${g(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",o=r?`<a href="${g(r)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",s=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${o}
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
          ${this.iframeFailed?s:i}
        </section>
      </div>
    `,this.shadowRoot.querySelectorAll("[data-close]").forEach(d=>{d.addEventListener("click",u=>{u.target===d&&this.handleClose()})});let a=this.shadowRoot.querySelector("iframe");a?(a.addEventListener("load",this.handleFrameLoad),a.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},O=class extends HTMLElement{};async function De(e={}){if(!de())throw new Error("DaoYuanTermWidget is not supported in this browser.");re();let n=e.version??Ie,t=et(e.origin??new URL(import.meta.url).origin),r=e.indexUrl??`${t}/widgets/term-index/${n}.json`,i=Ve(e.root);Ae(i,e.messageSelector);let o;try{o=await Fe(r)}catch(m){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",m),m}let s=`dao-widget-${z.nextInstanceId+=1}`,a=ae(t,o.canonicalOrigin),d=Je(t,o.canonicalOrigin),u=qe(s,o.records,a,d,t,o.canonicalOrigin),l=X(o),E=!1,f=new Set,y={},R={childList:!0,characterData:!0,subtree:!0},w=()=>{let m=y.current;!m||m.disposed||!b.has(s)||I(m)},I=(m,h)=>{x.disconnect();try{h?ie(h,l,e.maxMatchesPerRoot,s):Ce(i,l,e.messageSelector,e.maxMatchesPerRoot,s)}finally{x.takeRecords(),!m.disposed&&b.has(s)&&x.observe(i,R)}},ce=m=>{for(let h of m)f.add(h);f.size!==0&&(E||(E=!0,queueMicrotask(()=>{E=!1;let h=y.current;if(h&&!h.disposed&&b.has(s)){let le=Array.from(f);f.clear(),I(h,le)}else f.clear()})))},x=new MutationObserver(m=>{let h=Oe(i,e.messageSelector,m);h.size>0&&ce(h)}),k={id:s,observer:x,registryKeys:u,root:i,disposed:!1,refresh:w,uninstall(){ne(s)}};y.current=k;try{x.observe(i,R),b.set(s,k),w()}catch(m){throw Le(k),m}return{id:s,refresh:w,uninstall:k.uninstall}}function ne(e){let n=e?[e]:Array.from(b.keys());for(let t of n){let r=b.get(t);if(r){r.disposed=!0,r.observer.disconnect(),se(t),oe(r.root,t);for(let i of r.registryKeys)v.delete(i);b.delete(t)}}(!e||b.size===0)&&(je(),v.clear())}function re(){de()&&(S("dao-term",F),S("dao-term-popover",C),S("dao-modal-frame",_),S("dao-term-widget",O))}function S(e,n){customElements.get(e)||customElements.define(e,n)}function Ae(e,n){n?.trim()&&(e instanceof Element&&e.matches(n),e.querySelectorAll(n))}function Le(e){e.disposed=!0,e.observer.disconnect(),se(e.id),oe(e.root,e.id);for(let n of e.registryKeys)v.delete(n);b.delete(e.id)}async function Fe(e){let n=await fetch(e);if(!n.ok)throw new Error(`Failed to load DaoYuan term index: ${n.status}`);return await n.json()}function Ce(e,n,t,r,i){return ie(_e(e,t),n,r,i)}function ie(e,n,t,r){let i=0;for(let o of e){let s=$(o,n,{maxMatchesPerRoot:t});i+=s.replacementCount,Ue(o,r)}return i}function _e(e,n){if(n?.trim()){let t=new Set;return e instanceof Element&&e.matches(n)&&t.add(e),e.querySelectorAll(n).forEach(r=>t.add(r)),Array.from(t)}return e instanceof Element?[e]:e instanceof Document?e.body?[e.body]:[e.documentElement]:Array.from(e.children)}function Oe(e,n,t){let r=new Set;for(let i of t)Ne(i)||(G(r,e,n,i.target),i.addedNodes.forEach(o=>{G(r,e,n,o),He(r,e,n,o)}));return r.forEach(i=>i.removeAttribute(D)),r}function G(e,n,t,r){let i=r instanceof Element?r:r.parentElement;if(!i||!A(n,i))return;let o=Pe(n,t,i);o&&e.add(o)}function He(e,n,t,r){!t?.trim()||!(r instanceof Element)||r.querySelectorAll(t).forEach(i=>{A(n,i)&&e.add(i)})}function Ne(e){if(e.type!=="childList")return!1;let n=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return n.length>0&&n.every(ze)}function ze(e){if(!(e instanceof Element))return!1;let n=e.tagName.toLowerCase();return n==="dao-term-popover"||n==="dao-modal-frame"||e.hasAttribute(T)}function Pe(e,n,t){if(n?.trim()){let r=t.matches(n)?t:t.closest(n);return r&&A(e,r)?r:void 0}return e instanceof Element?e:e instanceof Document?e.body??e.documentElement:t}function A(e,n){return e instanceof Document?e.documentElement.contains(n):e instanceof Element&&e===n||e.contains(n)}function oe(e,n){let t=new Set;for(let r of We(e)){if(r.getAttribute(T)!==n)continue;let i=$e(r,e);i&&t.add(i),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}t.forEach(r=>r.removeAttribute(D))}function We(e){let n=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&n.push(e),e.querySelectorAll("dao-term").forEach(t=>{n.push(t)}),n}function $e(e,n){let t=e.parentElement;for(;t&&A(n,t);){if(t.hasAttribute(D))return t;if(t===n)break;t=t.parentElement}return n instanceof Element&&n.hasAttribute(D)?n:void 0}function Ue(e,n){let t=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of t){if(r.hasAttribute(M))continue;let i=r.getAttribute(ee);if(!i)continue;let o=P(n,i);v.has(o)&&(r.setAttribute(M,o),r.setAttribute(T,n))}}function qe(e,n,t,r,i,o){let s=new Set;for(let a of n){let d=P(e,a.id);v.set(d,{record:a,safeHref:Z(a.href,i,o,t),safeEmbedHref:Z(a.embedHref,i,o,t),safeImageThumb:p(a.imageThumb,{allowedOrigins:r})}),s.add(d)}return s}function P(e,n){return`${e}:${n}`}function Ke(e){let n=e.getAttribute(ee),t=e.getAttribute(T);if(!n)return;if(t){let i=P(t,n);return v.has(i)?i:void 0}let r=Array.from(v.keys()).filter(i=>i.endsWith(`:${n}`));return r.length===1?r[0]:void 0}function Ve(e){return e??document.body??document.documentElement}function Ye(e){if(e.kind==="character")return"Character";let n=e.category?.trim();return n?`Lore - ${n}`:"Lore"}function Be(e){let{record:n,safeImageThumb:t}=e;if(!t)return"";let r=J(n.imageThumbSize?.width),i=J(n.imageThumbSize?.height),o=r?` width="${r}"`:"",s=i?` height="${i}"`:"";return`<img class="thumbnail" data-thumbnail src="${g(t)}" alt="${g(n.title)}"${o}${s} loading="lazy" decoding="async" />`}function J(e){if(e===void 0||!Number.isFinite(e))return;let n=Math.trunc(e);return n>0?n:void 0}function Xe(e){let n=e.getAttribute(M)??Ke(e),t=n?v.get(n):void 0;if(!n||!t)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(o=>o.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(M,n);let i=e.getAttribute(T);i&&r.setAttribute(T,i),r.setRecord(t,e),e.ownerDocument.body.append(r)}function Q(e,n){let r=n.ownerDocument.documentElement,i=n.getBoundingClientRect(),o=parseFloat(getComputedStyle(r).fontSize)||16,s=window.innerWidth||r.clientWidth,a=window.innerHeight||r.clientHeight,d=o,u=Math.min(s-d*2,o*22),l=Math.min(a-d*2,o*32),E=nt(i.left,d,s-u-d),f=i.bottom+o*.5;f+l>a-d&&(f=Math.max(d,i.top-l-o*.5)),e.style.insetInlineStart=`${Math.max(d,E)}px`,e.style.insetBlockStart=`${Math.max(d,f)}px`}function je(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function se(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(n=>{n.getAttribute(T)===e&&n.remove()})}function Ge(e,n){for(let t of[T,M]){let r=e.getAttribute(t);r&&n.setAttribute(t,r)}}function ae(e,n){let t=new Set;return H(t,e),H(t,n),t}function Je(e,n){let t=new Set(ae(e,n));return H(t,Se),t}function H(e,n){let t=p(n);t&&e.add(new URL(t).origin)}function Z(e,n,t,r){return p(Qe(e,n,t),{allowedOrigins:r})}function Qe(e,n,t){let r=e?.trim();if(!r)return;let i=p(n),o=p(t);if(!i||!o)return r;try{let s=new URL(r),a=new URL(i).origin,d=new URL(o).origin;return s.origin!==d||s.origin===a?r:`${a}${s.pathname}${s.search}${s.hash}`}catch{return r}}function Ze(e,n){let t=n?N(n):"";return t?p(e,{allowedOrigins:new Set([t])}):p(e)}function p(e,n){let t=e?.trim();if(!t)return;let r;try{r=new URL(t)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(n?.allowedOrigins&&!n.allowedOrigins.has(r.origin)))return r.href}function et(e){return e.replace(/\/+$/,"")}function N(e){try{return new URL(e,window.location.href).origin}catch{return""}}function tt(e){if(!e||typeof e!="object")return!1;let n=e;return n.source===te&&n.version===1&&n.type==="close"}function nt(e,n,t){return Math.min(Math.max(e,n),Math.max(n,t))}function de(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function g(e){return e.replace(/[&<>"']/g,n=>{switch(n){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return n}})}function rt(){let e=window[j];if(e)return e;let n={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[j]=n,n}re();window.DaoYuanTermWidget={install:De,uninstall:ne};export{De as install,ne as uninstall};
