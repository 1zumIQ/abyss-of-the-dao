var ae=Object.defineProperty;var de=(e,t,n)=>t in e?ae(e,t,{enumerable:!0,configurable:!0,writable:!0,value:n}):e[t]=n;var c=(e,t,n)=>de(e,typeof t!="symbol"?t+"":t,n);var _="data-daoyuan-term-processed";var ce=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function W(e,t,n){if(e.getAttribute(_)==="true")return{replacementCount:0};let r=n?.maxMatchesPerRoot??100;if(r<=0||ue(e))return{replacementCount:0};let o=le(e),i=0;for(let s of o){let a=r-i;if(a<=0)break;let d=t.findMatches(s.nodeValue??"",{maxMatches:a});d.length!==0&&(fe(s,d),i+=d.length)}return i>0&&e.setAttribute(_,"true"),{replacementCount:i}}function le(e){let t=[],r=e.ownerDocument.createTreeWalker(e,4,{acceptNode(i){return!i.nodeValue?.trim()||!i.parentElement||me(i.parentElement,e)||$(i.parentElement,e)?2:1}}),o=r.nextNode();for(;o;)t.push(o),o=r.nextNode();return t}function me(e,t){let n=e;for(;n;){if(N(n))return!0;if(n===t)return!1;n=n.parentElement}return!1}function N(e){let t=e.tagName.toLowerCase();return t.startsWith("dao-")||ce.has(t)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function ue(e){let t=e;for(;t;){if(N(t))return!0;t=t.parentElement}return $(e)}function $(e,t){let n=e;for(;n;){if(n.hasAttribute("contenteditable"))return n.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(t&&n===t)return!1;n=n.parentElement}return!1}function fe(e,t){let n=e.ownerDocument,r=e.nodeValue??"",o=n.createDocumentFragment(),i=0;for(let s of t){if(s.start<i)continue;s.start>i&&o.append(n.createTextNode(r.slice(i,s.start)));let a=n.createElement("dao-term");a.setAttribute("data-term-id",s.recordId),a.textContent=r.slice(s.start,s.end),o.append(a),i=s.end}i<r.length&&o.append(n.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function V(e){let t=he(e.records),n=ge(t),r=Array.from(n.keys()).sort(we),o=r.length>0?new RegExp(`(?=(${r.map(ye).join("|")}))`,"y"):null;return{findMatches(i,s){let a=ve(s?.maxMatches);return!o||a<=0||i.length===0?[]:pe(i,o,n,a)},getRecord(i){return t.get(i)}}}function he(e){let t=new Map;for(let n of e){let r=t.get(n.id);if(!r){t.set(n.id,{...n,terms:P(n.terms)});continue}r.terms=P([...r.terms,...n.terms])}return t}function P(e){return Array.from(new Set(e.map(t=>t.trim()).filter(Boolean)))}function ge(e){let t=new Map;for(let n of e.values())for(let r of n.terms){let o={term:r,recordId:n.id,record:n},i=t.get(r);(!i||Ee(o,i)<0)&&t.set(r,o)}return t}function pe(e,t,n,r){let o=[],i;for(let s=0;s<e.length;s+=1){if(i&&s>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;t.lastIndex=s;let a=t.exec(e);if(!a)continue;let d=a[1],u=n.get(d);if(u){let h={start:s,end:s+d.length,text:d,recordId:u.recordId,record:u.record};(!i||be(h,i)<0)&&(i=h)}}return i&&o.length<r&&o.push(i),o}function be(e,t){let n=q(t)-q(e);return n!==0?n:e.start-t.start}function q(e){return e.end-e.start}function Ee(e,t){let n=K(e.record.priority)-K(t.record.priority);if(n!==0)return n;let r=U(e.record.kind)-U(t.record.kind);return r!==0?r:e.record.id.localeCompare(t.record.id)}function K(e){return e??Number.POSITIVE_INFINITY}function ve(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function U(e){return e==="character"?0:1}function we(e,t){let n=t.length-e.length;return n!==0?n:e.localeCompare(t)}function ye(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Te="v52",B="__DaoYuanTermWidgetState__",M="data-daoyuan-term-processed",X="data-term-id",T="data-dao-registry-key",b="data-dao-widget-id",Re=12e3,Q="daoyuan-embed",C=Xe(),g=C.instances,E=C.recordRegistry,S=class extends HTMLElement{constructor(){super();c(this,"handleClick",n=>{n.preventDefault(),n.stopPropagation(),Ke(this)});this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(n){let r=this.shadowRoot?.querySelector("button");if(r){r.focus(n);return}super.focus(n)}render(){if(!this.shadowRoot)return;let n=f(this.textContent??"");this.shadowRoot.innerHTML=`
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
      <button type="button" aria-haspopup="dialog">${n}</button>
    `}},D=class extends HTMLElement{constructor(){super();c(this,"registeredRecord");c(this,"anchor");c(this,"handleOutsidePointerDown",n=>{n.composedPath().includes(this)||this.close()});c(this,"handleKeyDown",n=>{n.key==="Escape"&&this.close()});c(this,"handleViewportChange",()=>{this.anchor&&G(this,this.anchor)});c(this,"handleOpenEmbed",()=>{if(!this.registeredRecord?.safeEmbedHref)return;let n=this.ownerDocument.createElement("dao-modal-frame");n.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&n.setAttribute("fallback-href",this.registeredRecord.safeHref),n.setReturnFocusElement(this.anchor),Ve(this,n),this.ownerDocument.body.append(n),this.remove()});this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&G(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(n,r){this.registeredRecord=n,this.anchor=r instanceof HTMLElement?r:void 0,this.render()}close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:n}=this.registeredRecord,r=n.summary?.trim()?`<p class="summary">${f(n.summary.trim())}</p>`:"",o=qe(this.registeredRecord),i=Pe(n),s=this.registeredRecord.safeHref?`<a href="${f(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",a=this.registeredRecord.safeEmbedHref?`<button class="embed-button" type="button" data-open-embed aria-label="Open embed">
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
      <article class="card" role="dialog" aria-label="${f(n.title)}">
        <div class="content">
          ${o}
          <div class="body">
            <div class="meta">
              <span class="kind" data-kind-badge>${f(i)}</span>
            </div>
            <h2 class="title">${f(n.title)}</h2>
            ${r}
            <div class="actions">
              ${s}
              ${a}
            </div>
          </div>
        </div>
      </article>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},L=class extends HTMLElement{constructor(){super();c(this,"returnFocusElement");c(this,"frameLoadTimeoutId");c(this,"iframeFailed",!1);c(this,"focusRestored",!1);c(this,"handleKeyDown",n=>{n.key==="Escape"&&this.requestClose()});c(this,"handleMessage",n=>{let r=A(p(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;n.origin!==r||n.source!==o||Ge(n.data)&&this.closeModal()});c(this,"handleClose",()=>{this.requestClose()});c(this,"handleFrameLoad",()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")});c(this,"handleFrameError",()=>{this.showFallback()});c(this,"showFallback",()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())});this.attachShadow({mode:"open"})}static get observedAttributes(){return["src","fallback-href"]}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(n,r,o){r!==o&&(n==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(n){this.returnFocusElement=n}get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(n){let r=A(p(this.src)??""),o=this.shadowRoot?.querySelector("iframe")?.contentWindow;!r||!o||o.postMessage({source:Q,version:1,type:n},r)}scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let n=this.ownerDocument.defaultView;!n||!this.isConnected||(this.frameLoadTimeoutId=n.setTimeout(this.showFallback,Re))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let n=p(this.src),r=Ye(this.fallbackHref,n),o=n?`<iframe title="DaoYuan embed" src="${f(n)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",i=r?`<a href="${f(r)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",s=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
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
    `,this.shadowRoot.querySelectorAll("[data-close]").forEach(d=>{d.addEventListener("click",u=>{u.target===d&&this.handleClose()})});let a=this.shadowRoot.querySelector("iframe");a?(a.addEventListener("load",this.handleFrameLoad),a.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},F=class extends HTMLElement{};async function xe(e={}){if(!oe())throw new Error("DaoYuanTermWidget is not supported in this browser.");ee();let t=e.version??Te,n=je(e.origin??new URL(import.meta.url).origin),r=e.indexUrl??`${n}/widgets/term-index/${t}.json`,o=$e(e.root);Me(o,e.messageSelector);let i;try{i=await Ie(r)}catch(l){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",l),l}let s=`dao-widget-${C.nextInstanceId+=1}`,a=Be(n,i.canonicalOrigin),d=We(s,i.records,a),u=V(i),h=!1,v=new Set,w={},z={childList:!0,characterData:!0,subtree:!0},I=()=>{let l=w.current;!l||l.disposed||!g.has(s)||O(l)},O=(l,m)=>{y.disconnect();try{m?te(m,u,e.maxMatchesPerRoot,s):Se(o,u,e.messageSelector,e.maxMatchesPerRoot,s)}finally{y.takeRecords(),!l.disposed&&g.has(s)&&y.observe(o,z)}},ie=l=>{for(let m of l)v.add(m);v.size!==0&&(h||(h=!0,queueMicrotask(()=>{h=!1;let m=w.current;if(m&&!m.disposed&&g.has(s)){let se=Array.from(v);v.clear(),O(m,se)}else v.clear()})))},y=new MutationObserver(l=>{let m=Le(o,e.messageSelector,l);m.size>0&&ie(m)}),R={id:s,observer:y,registryKeys:d,root:o,disposed:!1,refresh:I,uninstall(){Z(s)}};w.current=R;try{y.observe(o,z),g.set(s,R),I()}catch(l){throw ke(R),l}return{id:s,refresh:I,uninstall:R.uninstall}}function Z(e){let t=e?[e]:Array.from(g.keys());for(let n of t){let r=g.get(n);if(r){r.disposed=!0,r.observer.disconnect(),re(n),ne(r.root,n);for(let o of r.registryKeys)E.delete(o);g.delete(n)}}(!e||g.size===0)&&(Ue(),E.clear())}function ee(){oe()&&(x("dao-term",S),x("dao-term-popover",D),x("dao-modal-frame",L),x("dao-term-widget",F))}function x(e,t){customElements.get(e)||customElements.define(e,t)}function Me(e,t){t?.trim()&&(e instanceof Element&&e.matches(t),e.querySelectorAll(t))}function ke(e){e.disposed=!0,e.observer.disconnect(),re(e.id),ne(e.root,e.id);for(let t of e.registryKeys)E.delete(t);g.delete(e.id)}async function Ie(e){let t=await fetch(e);if(!t.ok)throw new Error(`Failed to load DaoYuan term index: ${t.status}`);return await t.json()}function Se(e,t,n,r,o){return te(De(e,n),t,r,o)}function te(e,t,n,r){let o=0;for(let i of e){let s=W(i,t,{maxMatchesPerRoot:n});o+=s.replacementCount,_e(i,r)}return o}function De(e,t){if(t?.trim()){let n=new Set;return e instanceof Element&&e.matches(t)&&n.add(e),e.querySelectorAll(t).forEach(r=>n.add(r)),Array.from(n)}return e instanceof Element?[e]:e instanceof Document?e.body?[e.body]:[e.documentElement]:Array.from(e.children)}function Le(e,t,n){let r=new Set;for(let o of n)Ae(o)||(Y(r,e,t,o.target),o.addedNodes.forEach(i=>{Y(r,e,t,i),Fe(r,e,t,i)}));return r.forEach(o=>o.removeAttribute(M)),r}function Y(e,t,n,r){let o=r instanceof Element?r:r.parentElement;if(!o||!k(t,o))return;let i=He(t,n,o);i&&e.add(i)}function Fe(e,t,n,r){!n?.trim()||!(r instanceof Element)||r.querySelectorAll(n).forEach(o=>{k(t,o)&&e.add(o)})}function Ae(e){if(e.type!=="childList")return!1;let t=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return t.length>0&&t.every(Ce)}function Ce(e){if(!(e instanceof Element))return!1;let t=e.tagName.toLowerCase();return t==="dao-term-popover"||t==="dao-modal-frame"||e.hasAttribute(b)}function He(e,t,n){if(t?.trim()){let r=n.matches(t)?n:n.closest(t);return r&&k(e,r)?r:void 0}return e instanceof Element?e:e instanceof Document?e.body??e.documentElement:n}function k(e,t){return e instanceof Document?e.documentElement.contains(t):e instanceof Element&&e===t||e.contains(t)}function ne(e,t){let n=new Set;for(let r of ze(e)){if(r.getAttribute(b)!==t)continue;let o=Oe(r,e);o&&n.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}n.forEach(r=>r.removeAttribute(M))}function ze(e){let t=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&t.push(e),e.querySelectorAll("dao-term").forEach(n=>{t.push(n)}),t}function Oe(e,t){let n=e.parentElement;for(;n&&k(t,n);){if(n.hasAttribute(M))return n;if(n===t)break;n=n.parentElement}return t instanceof Element&&t.hasAttribute(M)?t:void 0}function _e(e,t){let n=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of n){if(r.hasAttribute(T))continue;let o=r.getAttribute(X);if(!o)continue;let i=H(t,o);E.has(i)&&(r.setAttribute(T,i),r.setAttribute(b,t))}}function We(e,t,n){let r=new Set;for(let o of t){let i=H(e,o.id);E.set(i,{record:o,safeHref:p(o.href,{allowedOrigins:n}),safeEmbedHref:p(o.embedHref,{allowedOrigins:n}),safeImageThumb:p(o.imageThumb,{allowedOrigins:n})}),r.add(i)}return r}function H(e,t){return`${e}:${t}`}function Ne(e){let t=e.getAttribute(X),n=e.getAttribute(b);if(!t)return;if(n){let o=H(n,t);return E.has(o)?o:void 0}let r=Array.from(E.keys()).filter(o=>o.endsWith(`:${t}`));return r.length===1?r[0]:void 0}function $e(e){return e??document.body??document.documentElement}function Pe(e){if(e.kind==="character")return"Character";let t=e.category?.trim();return t?`Lore - ${t}`:"Lore"}function qe(e){let{record:t,safeImageThumb:n}=e;if(!n)return"";let r=j(t.imageThumbSize?.width),o=j(t.imageThumbSize?.height),i=r?` width="${r}"`:"",s=o?` height="${o}"`:"";return`<img class="thumbnail" data-thumbnail src="${f(n)}" alt="${f(t.title)}"${i}${s} loading="lazy" decoding="async" />`}function j(e){if(e===void 0||!Number.isFinite(e))return;let t=Math.trunc(e);return t>0?t:void 0}function Ke(e){let t=e.getAttribute(T)??Ne(e),n=t?E.get(t):void 0;if(!t||!n)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(T,t);let o=e.getAttribute(b);o&&r.setAttribute(b,o),r.setRecord(n,e),e.ownerDocument.body.append(r)}function G(e,t){let r=t.ownerDocument.documentElement,o=t.getBoundingClientRect(),i=parseFloat(getComputedStyle(r).fontSize)||16,s=window.innerWidth||r.clientWidth,a=window.innerHeight||r.clientHeight,d=i,u=Math.min(s-d*2,i*22),h=Math.min(a-d*2,i*32),v=Je(o.left,d,s-u-d),w=o.bottom+i*.5;w+h>a-d&&(w=Math.max(d,o.top-h-i*.5)),e.style.insetInlineStart=`${Math.max(d,v)}px`,e.style.insetBlockStart=`${Math.max(d,w)}px`}function Ue(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function re(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(t=>{t.getAttribute(b)===e&&t.remove()})}function Ve(e,t){for(let n of[b,T]){let r=e.getAttribute(n);r&&t.setAttribute(n,r)}}function Be(e,t){let n=new Set;return J(n,e),J(n,t),n}function J(e,t){let n=p(t);n&&e.add(new URL(n).origin)}function Ye(e,t){let n=t?A(t):"";return n?p(e,{allowedOrigins:new Set([n])}):p(e)}function p(e,t){let n=e?.trim();if(!n)return;let r;try{r=new URL(n)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(t?.allowedOrigins&&!t.allowedOrigins.has(r.origin)))return r.href}function je(e){return e.replace(/\/+$/,"")}function A(e){try{return new URL(e,window.location.href).origin}catch{return""}}function Ge(e){if(!e||typeof e!="object")return!1;let t=e;return t.source===Q&&t.version===1&&t.type==="close"}function Je(e,t,n){return Math.min(Math.max(e,t),Math.max(t,n))}function oe(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function f(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return t}})}function Xe(){let e=window[B];if(e)return e;let t={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[B]=t,t}ee();window.DaoYuanTermWidget={install:xe,uninstall:Z};export{xe as install,Z as uninstall};
