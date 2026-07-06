var j="data-daoyuan-term-processed";var Re=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function G(e,t,n){if(e.getAttribute(j)==="true")return{replacementCount:0};let r=N(n?.maxMatchesPerRoot,100),o=N(n?.maxTextNodesPerRoot,500),i=N(n?.maxTextCharactersPerRoot,1e5);if(r<=0||o<=0||i<=0||xe(e))return{replacementCount:0};let s=0,d=0,a=0,g=Me(e),m=g.nextNode();for(;m&&d<o&&a<i;){let M=r-s;if(M<=0)break;d+=1;let h=m.nodeValue??"",E=i-a,T=h.length>E?h.slice(0,E):h;a+=T.length;let I=t.findMatches(T,{maxMatches:M});if(I.length===0){m=g.nextNode();continue}let x=g.nextNode();Se(m,I),s+=I.length,m=x}return s>0&&e.setAttribute(j,"true"),{replacementCount:s}}function Me(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(n){return!n.nodeValue?.trim()||!n.parentElement||Ie(n.parentElement,e)||J(n.parentElement,e)?2:1}})}function Ie(e,t){let n=e;for(;n;){if(X(n))return!0;if(n===t)return!1;n=n.parentElement}return!1}function X(e){let t=e.tagName.toLowerCase();return t.startsWith("dao-")||Re.has(t)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function xe(e){let t=e;for(;t;){if(X(t))return!0;t=t.parentElement}return J(e)}function J(e,t){let n=e;for(;n;){if(n.hasAttribute("contenteditable"))return n.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(t&&n===t)return!1;n=n.parentElement}return!1}function Se(e,t){let n=e.ownerDocument,r=e.nodeValue??"",o=n.createDocumentFragment(),i=0;for(let s of t){if(s.start<i)continue;s.start>i&&o.append(n.createTextNode(r.slice(i,s.start)));let d=n.createElement("dao-term");d.setAttribute("data-term-id",s.recordId),d.textContent=r.slice(s.start,s.end),o.append(d),i=s.end}i<r.length&&o.append(n.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function N(e,t){return e===void 0?t:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function ne(e){let t=Ae(e.records),n=De(t),r=Array.from(n.keys()).sort(Ce),o=r.length>0?new RegExp(`(?=(${r.map(Oe).join("|")}))`,"y"):null;return{findMatches(i,s){let d=Fe(s?.maxMatches);return!o||d<=0||i.length===0?[]:ke(i,o,n,d)},getRecord(i){return t.get(i)}}}function Ae(e){let t=new Map;for(let n of e){let r=t.get(n.id);if(!r){t.set(n.id,{...n,terms:Q(n.terms)});continue}r.terms=Q([...r.terms,...n.terms])}return t}function Q(e){return Array.from(new Set(e.map(t=>t.trim()).filter(Boolean)))}function De(e){let t=new Map;for(let n of e.values())for(let r of n.terms){let o={term:r,recordId:n.id,record:n},i=t.get(r);(!i||Le(o,i)<0)&&t.set(r,o)}return t}function ke(e,t,n,r){let o=[],i;for(let s=0;s<e.length;s+=1){if(i&&s>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;t.lastIndex=s;let d=t.exec(e);if(!d)continue;let a=d[1],g=n.get(a);if(g){let m={start:s,end:s+a.length,text:a,recordId:g.recordId,record:g.record};(!i||_e(m,i)<0)&&(i=m)}}return i&&o.length<r&&o.push(i),o}function _e(e,t){let n=Z(t)-Z(e);return n!==0?n:e.start-t.start}function Z(e){return e.end-e.start}function Le(e,t){let n=ee(e.record.priority)-ee(t.record.priority);if(n!==0)return n;let r=te(e.record.kind)-te(t.record.kind);return r!==0?r:e.record.id.localeCompare(t.record.id)}function ee(e){return e??Number.POSITIVE_INFINITY}function Fe(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function te(e){return e==="character"?0:1}function Ce(e,t){let n=t.length-e.length;return n!==0?n:e.localeCompare(t)}function Oe(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Ne="v52",B="latest",ze='#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text',re="__DaoYuanTermWidgetState__",He="__DaoYuanTermWidgetTavernBridge__",S="data-daoyuan-term-processed",de="data-term-id",_="data-dao-registry-key",w="data-dao-widget-id",Pe=12e3,ce="daoyuan-embed",u=Et(),f=u.instances,R=u.recordRegistry,W=class extends HTMLElement{constructor(){super(),this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let n=this.shadowRoot?.querySelector("button");if(n){n.focus(t);return}super.focus(t)}handleClick=t=>{t.preventDefault(),t.stopPropagation(),ut(this)};render(){if(!this.shadowRoot)return;let t=y(this.textContent??"");this.shadowRoot.innerHTML=`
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
    `}},U=class extends HTMLElement{registeredRecord;anchor;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&ie(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,n){this.registeredRecord=t,this.anchor=n instanceof HTMLElement?n:void 0,this.render()}handleOutsidePointerDown=t=>{t.composedPath().includes(this)||this.close()};handleKeyDown=t=>{t.key==="Escape"&&this.close()};handleViewportChange=()=>{this.anchor&&ie(this,this.anchor)};handleOpenEmbed=()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),ft(this,t),this.ownerDocument.body.append(t),this.remove()};close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,n=t.summary?.trim()?`<p class="summary">${y(t.summary.trim())}</p>`:"",r=lt(t),o=this.registeredRecord.safeHref?`<a class="action-button action-button--page" data-open-page href="${y(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer" aria-label="Open full page">
          <span class="action-logo action-logo--site" aria-hidden="true"></span>
        </a>`:"",i=this.registeredRecord.safeEmbedHref?`<button class="action-button action-button--embed" type="button" data-open-embed aria-label="Open embed">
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
      <article class="card" role="dialog" aria-label="${y(t.title)}">
        <div class="header">
          <div class="identity">
            <span class="kind" data-kind-badge>${y(r)}</span>
            <h2 class="title">${y(t.title)}</h2>
          </div>
          <div class="actions">
            ${o}
            ${i}
          </div>
        </div>
        ${n}
      </article>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},$=class extends HTMLElement{static get observedAttributes(){return["src","fallback-href"]}returnFocusElement;frameLoadTimeoutId;iframeFailed=!1;focusRestored=!1;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,n,r){n!==r&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}handleKeyDown=t=>{t.key==="Escape"&&this.requestClose()};handleMessage=t=>{let n=q(v(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==n||t.source!==r||bt(t.data)&&this.closeModal()};handleFrameLoad=()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")};handleFrameError=()=>{this.showFallback()};get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(t){let n=q(v(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;!n||!r||r.postMessage({source:ce,version:1,type:t},n)}showFallback=()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())};scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,Pe))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=v(this.src),n=pt(this.fallbackHref,t),r=t?`<iframe title="DaoYuan embed" src="${y(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",o=n?`<a href="${y(n)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",i=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${o}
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
          background: transparent;
          border: 0;
          border-radius: 0;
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
        <section class="frame" role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          ${this.iframeFailed?i:r}
        </section>
      </div>
    `;let s=this.shadowRoot.querySelector("iframe");s?(s.addEventListener("load",this.handleFrameLoad),s.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},V=class extends HTMLElement{};async function le(e={}){if(!Y())throw new Error("DaoYuanTermWidget is not supported in this browser.");me();let t=e.version??Ne,n=Te(e.origin??new URL(import.meta.url).origin),r=t===B?B:t,o=e.indexUrl??`${n}/widgets/term-index/${r}.json`,i=be(e.root);We(i,e.messageSelector);let s={root:i,selector:e.messageSelector,target:e.target??"selector",tavernBridge:e.tavernBridge??ve()},d;try{d=await $e(o)}catch(c){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",c),c}let a=`dao-widget-${u.nextInstanceId+=1}`,g=gt(n,d.canonicalOrigin),m=at(a,d.records,g,n,d.canonicalOrigin),M=ne(d),h=!1,E=new Set,T={},I={childList:!0,characterData:!0,subtree:!0},x=()=>{let c=T.current;!c||c.disposed||!f.has(a)||F(c)},F=(c,l)=>{A.disconnect();try{l?fe(l,M,e.maxMatchesPerRoot,a):Ve(i,M,s,e.maxMatchesPerRoot,a)}finally{A.takeRecords(),!c.disposed&&f.has(a)&&A.observe(i,I)}},we=c=>{for(let l of c)E.add(l);E.size!==0&&(h||(h=!0,queueMicrotask(()=>{h=!1;let l=T.current;if(l&&!l.disposed&&f.has(a)){let b=Array.from(E);E.clear(),F(l,b)}else E.clear()})))},A=new MutationObserver(c=>{let l=qe(i,s,c);l.size>0&&we(l)}),D={id:a,observer:A,registryKeys:m,eventStops:[],root:i,disposed:!1,refresh:x,uninstall(){ue(a)}};T.current=D;try{A.observe(i,I),f.set(a,D),D.eventStops.push(...nt(s,{scanMessageById(c){let l=T.current;if(!l||l.disposed||!f.has(a))return;let b=Ze(s,c);b&&(b.removeAttribute(S),F(l,[b]))},refreshVisibleMessages(){x()},scanLatestMessage(){let c=T.current;if(!c||c.disposed||!f.has(a))return;let b=ge(i,s).at(-1);b&&(b.removeAttribute(S),F(c,[b]))}})),x()}catch(c){throw Ue(D),c}return{id:a,refresh:x,uninstall:D.uninstall}}async function Be(e={}){if(!Y())return;let t=u.defaultInstanceId?f.get(u.defaultInstanceId):void 0;if(t&&!t.disposed)return t.refresh(),t;if(u.defaultInstallPromise)return u.defaultInstallPromise;let n=Te(e.origin??new URL(import.meta.url).origin),r=be(e.root);if(!(!rt(r)&&!e.messageSelector?.trim()))return u.defaultInstallPromise=le({...e,root:r,origin:n,version:e.version??B,indexUrl:e.indexUrl??`${n}/widgets/term-index/latest.json`,messageSelector:e.messageSelector??ze,target:e.target??"tavern-assistant-messages",tavernBridge:e.tavernBridge??ve()}).then(o=>(u.defaultInstanceId=o.id,u.defaultInstallPromise=void 0,o)).catch(o=>{u.defaultInstallPromise=void 0,e.debug&&console.warn("DaoYuanTermWidget auto-install failed.",o)}),u.defaultInstallPromise}function ue(e){let t=e?[e]:Array.from(f.keys());for(let n of t){let r=f.get(n);if(r){r.disposed=!0,r.observer.disconnect();for(let o of r.eventStops)o();r.eventStops=[],Ee(n),pe(r.root,n);for(let o of r.registryKeys)R.delete(o);f.delete(n),u.defaultInstanceId===n&&(u.defaultInstanceId=void 0)}}(!e||f.size===0)&&(mt(),R.clear(),u.defaultInstanceId=void 0,u.defaultInstallPromise=void 0)}function me(){Y()&&(C("dao-term",W),C("dao-term-popover",U),C("dao-modal-frame",$),C("dao-term-widget",V))}function C(e,t){customElements.get(e)||customElements.define(e,t)}function We(e,t){t?.trim()&&(e instanceof Element&&e.matches(t),e.querySelectorAll(t))}function Ue(e){e.disposed=!0,e.observer.disconnect();for(let t of e.eventStops)t();e.eventStops=[],Ee(e.id),pe(e.root,e.id);for(let t of e.registryKeys)R.delete(t);f.delete(e.id)}async function $e(e){let t=await fetch(e);if(!t.ok)throw new Error(`Failed to load DaoYuan term index: ${t.status}`);return await t.json()}function Ve(e,t,n,r,o){return fe(ge(e,n),t,r,o)}function fe(e,t,n,r){let o=0;for(let i of e){let s=G(i,t,{maxMatchesPerRoot:n});o+=s.replacementCount,st(i,r)}return o}function ge(e,t){let n=t.selector;if(n?.trim()){let r=new Set;return e instanceof Element&&e.matches(n)&&r.add(e),e.querySelectorAll(n).forEach(o=>r.add(o)),Array.from(r).filter(o=>p(o,t))}if(e instanceof Element)return p(e,t)?[e]:[];if(e instanceof Document){let r=e.body??e.documentElement;return p(r,t)?[r]:[]}return Array.from(e.children).filter(r=>p(r,t))}function qe(e,t,n){let r=new Set;for(let o of n)Ye(o)||(oe(r,e,t,o.target),o.addedNodes.forEach(i=>{oe(r,e,t,i),Ke(r,e,t,i)}));return r.forEach(o=>o.removeAttribute(S)),r}function oe(e,t,n,r){let o=r instanceof Element?r:r.parentElement;if(!o||!L(t,o))return;let i=Ge(t,n,o);i&&e.add(i)}function Ke(e,t,n,r){let o=n.selector;!o?.trim()||!(r instanceof Element)||r.querySelectorAll(o).forEach(i=>{L(t,i)&&p(i,n)&&e.add(i)})}function Ye(e){if(e.type!=="childList")return!1;let t=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return t.length>0&&t.every(je)}function je(e){if(!(e instanceof Element))return!1;let t=e.tagName.toLowerCase();return t==="dao-term-popover"||t==="dao-modal-frame"||e.hasAttribute(w)}function Ge(e,t,n){let r=t.selector;if(r?.trim()){let o=n.matches(r)?n:n.closest(r);return o&&L(e,o)&&p(o,t)?o:void 0}if(e instanceof Element)return p(e,t)?e:void 0;if(e instanceof Document){let o=e.body??e.documentElement;return p(o,t)?o:void 0}return p(n,t)?n:void 0}function L(e,t){return e instanceof Document?e.documentElement.contains(t):e instanceof Element&&e===t||e.contains(t)}function p(e,t){if(t.target!=="tavern-assistant-messages")return!0;let n=Xe(e);if(!n)return!1;let r=Je(n,t.tavernBridge);return r!==void 0?r:Qe(n)}function Xe(e){return e.closest(".mes")??void 0}function Je(e,t){let n=he(e);if(!(n===void 0||typeof t?.getChatMessages!="function"))try{let r=z(t,n,{role:"assistant",hide_state:"unhidden"}),o=H(r);if(o!==void 0)return o;let i=z(t,n,{role:"all"}),s=H(i);if(s!==void 0)return s;let d=z(t,n),a=H(d);return a!==void 0?a:Array.isArray(r)||Array.isArray(i)||Array.isArray(d)?!1:void 0}catch{return}}function z(e,t,n){try{let r=e.getChatMessages?.(t,n);return Array.isArray(r)?r:void 0}catch{return}}function H(e){if(!(!e||e.length===0))return e.some(t=>ye(t)&&t.role==="assistant"&&t.is_hidden!==!0)}function Qe(e){return!O(e,"is_user")&&!O(e,"data-is-user")&&!O(e,"is_system")&&!O(e,"data-is-system")&&!e.hasAttribute("hidden")&&e.getAttribute("aria-hidden")!=="true"&&!e.classList.contains("displayNone")}function O(e,t){let n=e.getAttribute(t);return n===""||n?.toLowerCase()==="true"||n==="1"}function he(e){let t=e.getAttribute("mesid")??e.getAttribute("data-message-id")??e.getAttribute("data-mesid");if(!t)return;let n=Number.parseInt(t,10);return Number.isFinite(n)?n:void 0}function Ze(e,t){let n=tt(e.tavernBridge?.retrieveDisplayedMessage?.(t));if(n&&L(e.root,n)&&p(n,e))return n;let r=et(e.root,t);return r&&p(r,e)?r:void 0}function et(e,t){return(e instanceof Element&&e.matches(".mes")?[e]:Array.from(e.querySelectorAll(".mes"))).find(o=>he(o)===t)?.querySelector(".mes_text")??void 0}function tt(e){if(e instanceof Element)return e;if(!e||typeof e!="object")return;let t=e.get;if(typeof t=="function"){let r=t.call(e,0);return r instanceof Element?r:void 0}let n=e[0];return n instanceof Element?n:void 0}function nt(e,t){let n=e.tavernBridge;if(typeof n?.eventOn!="function"||!n.tavern_events)return[];let r=[];return k(r,n,"CHARACTER_MESSAGE_RENDERED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),k(r,n,"MESSAGE_UPDATED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),k(r,n,"MESSAGE_SWIPED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),k(r,n,"MORE_MESSAGES_LOADED",()=>{t.refreshVisibleMessages()}),k(r,n,"STREAM_TOKEN_RECEIVED",()=>{t.scanLatestMessage()}),r}function k(e,t,n,r){let o=t.tavern_events?.[n];if(typeof o!="string")return;let i=t.eventOn?.(o,r);i&&typeof i.stop=="function"&&e.push(()=>{i.stop?.()})}function P(e){if(typeof e!="number"&&typeof e!="string")return;let t=typeof e=="number"?e:Number.parseInt(e,10);return Number.isFinite(t)?t:void 0}function rt(e){return e instanceof Element&&e.matches("#chat")?!0:!!e.querySelector("#chat")}function pe(e,t){let n=new Set;for(let r of ot(e)){if(r.getAttribute(w)!==t)continue;let o=it(r,e);o&&n.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}n.forEach(r=>r.removeAttribute(S))}function ot(e){let t=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&t.push(e),e.querySelectorAll("dao-term").forEach(n=>{t.push(n)}),t}function it(e,t){let n=e.parentElement;for(;n&&L(t,n);){if(n.hasAttribute(S))return n;if(n===t)break;n=n.parentElement}return t instanceof Element&&t.hasAttribute(S)?t:void 0}function st(e,t){let n=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of n){if(r.hasAttribute(_))continue;let o=r.getAttribute(de);if(!o)continue;let i=K(t,o);R.has(i)&&(r.setAttribute(_,i),r.setAttribute(w,t))}}function at(e,t,n,r,o){let i=new Set;for(let s of t){let d=K(e,s.id);R.set(d,{record:s,safeHref:ae(s.href,r,o,n),safeEmbedHref:ae(s.embedHref,r,o,n)}),i.add(d)}return i}function K(e,t){return`${e}:${t}`}function dt(e){let t=e.getAttribute(de),n=e.getAttribute(w);if(!t)return;if(n){let o=K(n,t);return R.has(o)?o:void 0}let r=Array.from(R.keys()).filter(o=>o.endsWith(`:${t}`));return r.length===1?r[0]:void 0}function be(e){return e??document.body??document.documentElement}function ve(){return window[He]??ct(window)}function ct(e){let t=e,n={};return typeof t.eventOn=="function"&&(n.eventOn=t.eventOn),ye(t.tavern_events)&&(n.tavern_events=t.tavern_events),typeof t.retrieveDisplayedMessage=="function"&&(n.retrieveDisplayedMessage=t.retrieveDisplayedMessage),typeof t.getChatMessages=="function"&&(n.getChatMessages=t.getChatMessages),Object.keys(n).length>0?n:void 0}function lt(e){if(e.kind==="character")return"Character";let t=e.category?.trim();return t?`Lore - ${t}`:"Lore"}function ut(e){let t=e.getAttribute(_)??dt(e),n=t?R.get(t):void 0;if(!t||!n)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(_,t);let o=e.getAttribute(w);o&&r.setAttribute(w,o),r.setRecord(n,e),e.ownerDocument.body.append(r)}function ie(e,t){let r=t.ownerDocument.documentElement,o=t.getBoundingClientRect(),i=parseFloat(getComputedStyle(r).fontSize)||16,s=window.innerWidth||r.clientWidth,d=window.innerHeight||r.clientHeight,a=i,g=Math.min(s-a*2,i*22),m=Math.min(d-a*2,i*32),M=vt(o.left,a,s-g-a),h=o.bottom+i*.5;h+m>d-a&&(h=Math.max(a,o.top-m-i*.5)),e.style.insetInlineStart=`${Math.max(a,M)}px`,e.style.insetBlockStart=`${Math.max(a,h)}px`}function mt(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function Ee(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(t=>{t.getAttribute(w)===e&&t.remove()})}function ft(e,t){for(let n of[w,_]){let r=e.getAttribute(n);r&&t.setAttribute(n,r)}}function gt(e,t){let n=new Set;return se(n,e),se(n,t),n}function se(e,t){let n=v(t);n&&e.add(new URL(n).origin)}function ae(e,t,n,r){return v(ht(e,t,n),{allowedOrigins:r})}function ht(e,t,n){let r=e?.trim();if(!r)return;let o=v(t),i=v(n);if(!o||!i)return r;try{let s=new URL(r),d=new URL(o).origin,a=new URL(i).origin;return s.origin!==a||s.origin===d?r:`${d}${s.pathname}${s.search}${s.hash}`}catch{return r}}function pt(e,t){let n=t?q(t):"";return n?v(e,{allowedOrigins:new Set([n])}):v(e)}function v(e,t){let n=e?.trim();if(!n)return;let r;try{r=new URL(n)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(t?.allowedOrigins&&!t.allowedOrigins.has(r.origin)))return r.href}function Te(e){return e.replace(/\/+$/,"")}function q(e){try{return new URL(e,window.location.href).origin}catch{return""}}function bt(e){if(!e||typeof e!="object")return!1;let t=e;return t.source===ce&&t.version===1&&t.type==="close"}function vt(e,t,n){return Math.min(Math.max(e,t),Math.max(t,n))}function Y(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function ye(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function y(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return t}})}function Et(){let e=window[re];if(e)return e;let t={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[re]=t,t}me();window.DaoYuanTermWidget={install:le,autoInstall:Be,uninstall:ue};export{Be as autoInstall,le as install,ue as uninstall};
