var X="data-daoyuan-term-processed";var Ie=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function J(e,t,n){if(e.getAttribute(X)==="true")return{replacementCount:0};let r=B(n?.maxMatchesPerRoot,100),o=B(n?.maxTextNodesPerRoot,500),i=B(n?.maxTextCharactersPerRoot,1e5);if(r<=0||o<=0||i<=0||ke(e))return{replacementCount:0};let a=0,s=0,d=0,f=xe(e),c=f.nextNode();for(;c&&s<o&&d<i;){let x=r-a;if(x<=0)break;s+=1;let p=c.nodeValue??"",g=i-d,v=p.length>g?p.slice(0,g):p;d+=v.length;let E=t.findMatches(v,{maxMatches:x});if(E.length===0){c=f.nextNode();continue}let w=f.nextNode();Ae(c,E),a+=E.length,c=w}return a>0&&e.setAttribute(X,"true"),{replacementCount:a}}function xe(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(n){return!n.nodeValue?.trim()||!n.parentElement||Se(n.parentElement,e)||Z(n.parentElement,e)?2:1}})}function Se(e,t){let n=e;for(;n;){if(Q(n))return!0;if(n===t)return!1;n=n.parentElement}return!1}function Q(e){let t=e.tagName.toLowerCase();return t.startsWith("dao-")||Ie.has(t)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function ke(e){let t=e;for(;t;){if(Q(t))return!0;t=t.parentElement}return Z(e)}function Z(e,t){let n=e;for(;n;){if(n.hasAttribute("contenteditable"))return n.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(t&&n===t)return!1;n=n.parentElement}return!1}function Ae(e,t){let n=e.ownerDocument,r=e.nodeValue??"",o=n.createDocumentFragment(),i=0;for(let a of t){if(a.start<i)continue;a.start>i&&o.append(n.createTextNode(r.slice(i,a.start)));let s=n.createElement("dao-term");s.setAttribute("data-term-id",a.recordId),s.textContent=r.slice(a.start,a.end),o.append(s),i=a.end}i<r.length&&o.append(n.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function B(e,t){return e===void 0?t:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function oe(e){let t=De(e.records),n=_e(t),r=Array.from(n.keys()).sort(Ne),o=r.length>0?new RegExp(`(?=(${r.map(Be).join("|")}))`,"y"):null;return{findMatches(i,a){let s=Oe(a?.maxMatches);return!o||s<=0||i.length===0?[]:Le(i,o,n,s)},getRecord(i){return t.get(i)}}}function De(e){let t=new Map;for(let n of e){let r=t.get(n.id);if(!r){t.set(n.id,{...n,terms:ee(n.terms)});continue}r.terms=ee([...r.terms,...n.terms])}return t}function ee(e){return Array.from(new Set(e.map(t=>t.trim()).filter(Boolean)))}function _e(e){let t=new Map;for(let n of e.values())for(let r of n.terms){let o={term:r,recordId:n.id,record:n},i=t.get(r);(!i||Ce(o,i)<0)&&t.set(r,o)}return t}function Le(e,t,n,r){let o=[],i;for(let a=0;a<e.length;a+=1){if(i&&a>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;t.lastIndex=a;let s=t.exec(e);if(!s)continue;let d=s[1],f=n.get(d);if(f){let c={start:a,end:a+d.length,text:d,recordId:f.recordId,record:f.record};(!i||Fe(c,i)<0)&&(i=c)}}return i&&o.length<r&&o.push(i),o}function Fe(e,t){let n=te(t)-te(e);return n!==0?n:e.start-t.start}function te(e){return e.end-e.start}function Ce(e,t){let n=ne(e.record.priority)-ne(t.record.priority);if(n!==0)return n;let r=re(e.record.kind)-re(t.record.kind);return r!==0?r:e.record.id.localeCompare(t.record.id)}function ne(e){return e??Number.POSITIVE_INFINITY}function Oe(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function re(e){return e==="character"?0:1}function Ne(e,t){let n=t.length-e.length;return n!==0?n:e.localeCompare(t)}function Be(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var ze="v52",U="latest",He='#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text',ie="__DaoYuanTermWidgetState__",Pe="__DaoYuanTermWidgetTavernBridge__",D="data-daoyuan-term-processed",ue="data-term-id",We="data-term-kind",L="data-dao-registry-key",M="data-dao-widget-id",Ue=12e3,me="daoyuan-embed",m=yt(),h=m.instances,I=m.recordRegistry,$=class extends HTMLElement{constructor(){super(),this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let n=this.shadowRoot?.querySelector("button");if(n){n.focus(t);return}super.focus(t)}handleClick=t=>{t.preventDefault(),t.stopPropagation(),gt(this)};render(){if(!this.shadowRoot)return;let t=R(this.textContent??"");this.shadowRoot.innerHTML=`<style>
        :host {
          --dao-term-character-color: var(--gold-bright, #e4c878);
          --dao-term-character-decoration: rgba(228, 200, 120, 0.4);
          --dao-term-character-decoration-hover: rgba(228, 200, 120, 0.8);
          --dao-term-character-focus: var(--ring, rgba(228, 200, 120, 0.5));
          --dao-term-lore-color: #9ed8cf;
          --dao-term-lore-decoration: rgba(121, 205, 193, 0.48);
          --dao-term-lore-decoration-hover: rgba(158, 216, 207, 0.86);
          --dao-term-color: var(--dao-term-lore-color);
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-color: #c4eee7;
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
          --dao-term-font: inherit;
          display: inline;
          font: var(--dao-term-font);
        }

        :host([data-term-kind="character"]) {
          --dao-term-color: var(--dao-term-character-color);
          --dao-term-decoration-color: var(--dao-term-character-decoration);
          --dao-term-decoration-style: solid;
          --dao-term-focus: var(--dao-term-character-focus);
          --dao-term-hover-bg: rgba(228, 200, 120, 0.08);
          --dao-term-hover-color: #f0d891;
          --dao-term-hover-decoration-color: var(--dao-term-character-decoration-hover);
        }

        :host([data-term-kind="lore"]) {
          --dao-term-color: var(--dao-term-lore-color);
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-color: #c4eee7;
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
        }

        button {
          all: unset;
          border-radius: 0.125rem;
          color: var(--dao-term-color);
          cursor: pointer;
          display: inline;
          font: inherit;
          line-height: inherit;
          text-decoration: underline;
          text-decoration-color: var(--dao-term-decoration-color);
          text-decoration-style: var(--dao-term-decoration-style);
          text-decoration-thickness: 0.0625rem;
          text-underline-offset: 0.125rem;
          transition: color 140ms ease, background-color 140ms ease, text-decoration-color 140ms ease;
        }

        button:hover {
          background-color: var(--dao-term-hover-bg);
          color: var(--dao-term-hover-color);
          text-decoration-color: var(--dao-term-hover-decoration-color);
        }

        button:focus-visible {
          outline: 0.125rem solid var(--dao-term-focus);
          outline-offset: 0.0625rem;
        }
      </style><button type="button" aria-haspopup="dialog">${t}</button>`}},V=class extends HTMLElement{registeredRecord;anchor;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&se(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,n){this.registeredRecord=t,this.anchor=n instanceof HTMLElement?n:void 0,this.render()}handleOutsidePointerDown=t=>{t.composedPath().includes(this)||this.close()};handleKeyDown=t=>{t.key==="Escape"&&this.close()};handleViewportChange=()=>{this.anchor&&se(this,this.anchor)};handleOpenEmbed=()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),pt(this,t),this.ownerDocument.body.append(t),this.remove()};close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,n=t.summary?.trim()?`<p class="summary">${R(t.summary.trim())}</p>`:"",r=ft(t),o=this.registeredRecord.safeHref?`<a class="action-button action-button--page" data-open-page href="${R(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer" aria-label="Open full page">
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
      <article class="card" role="dialog" aria-label="${R(t.title)}">
        <div class="header">
          <div class="identity">
            <span class="kind" data-kind-badge>${R(r)}</span>
            <h2 class="title">${R(t.title)}</h2>
          </div>
          <div class="actions">
            ${o}
            ${i}
          </div>
        </div>
        ${n}
      </article>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},K=class extends HTMLElement{static get observedAttributes(){return["src","fallback-href"]}returnFocusElement;frameLoadTimeoutId;iframeFailed=!1;focusRestored=!1;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,n,r){n!==r&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}handleKeyDown=t=>{t.key==="Escape"&&this.requestClose()};handleMessage=t=>{let n=Y(y(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==n||t.source!==r||Tt(t.data)&&this.closeModal()};handleFrameLoad=()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")};handleFrameError=()=>{this.showFallback()};get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0}),this.postEmbedMessage("focus-request")}postEmbedMessage(t){let n=Y(y(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;!n||!r||r.postMessage({source:me,version:1,type:t},n)}showFallback=()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())};scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,Ue))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=y(this.src),n=Et(this.fallbackHref,t),r=t?`<iframe title="DaoYuan embed" src="${R(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",o=n?`<a href="${R(n)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",i=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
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
    `;let a=this.shadowRoot.querySelector("iframe");a?(a.addEventListener("load",this.handleFrameLoad),a.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},q=class extends HTMLElement{};async function fe(e={}){if(!G())throw new Error("DaoYuanTermWidget is not supported in this browser.");he();let t=e.version??ze,n=Re(e.origin??new URL(import.meta.url).origin),r=t===U?U:t,o=e.indexUrl??`${n}/widgets/term-index/${r}.json`,i=Te(e.root);Ve(i,e.messageSelector);let a={root:i,selector:e.messageSelector,target:e.target??"selector",tavernBridge:e.tavernBridge??ye()},s;try{s=await qe(o)}catch(l){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",l),l}let d=`dao-widget-${m.nextInstanceId+=1}`,f=bt(n,s.canonicalOrigin),c=lt(d,s.records,f,n,s.canonicalOrigin),x=oe(s),p=!1,g=new Set,v={},E={childList:!0,characterData:!0,subtree:!0},w=()=>{let l=v.current;!l||l.disposed||!h.has(d)||S(l)},S=(l,u)=>{k.disconnect();try{u?pe(u,x,e.maxMatchesPerRoot,d):Ye(i,x,a,e.maxMatchesPerRoot,d)}finally{k.takeRecords(),!l.disposed&&h.has(d)&&k.observe(i,E)}},C=l=>{for(let u of l)g.add(u);g.size!==0&&(p||(p=!0,queueMicrotask(()=>{p=!1;let u=v.current;if(u&&!u.disposed&&h.has(d)){let T=Array.from(g);g.clear(),S(u,T)}else g.clear()})))},k=new MutationObserver(l=>{let u=je(i,a,l);u.size>0&&C(u)}),A={id:d,observer:k,registryKeys:c,eventStops:[],root:i,disposed:!1,refresh:w,uninstall(){ge(d)}};v.current=A;try{k.observe(i,E),h.set(d,A),A.eventStops.push(...it(a,{scanMessageById(l){let u=v.current;if(!u||u.disposed||!h.has(d))return;let T=nt(a,l);T&&(T.removeAttribute(D),S(u,[T]))},refreshVisibleMessages(){w()},scanLatestMessage(){let l=v.current;if(!l||l.disposed||!h.has(d))return;let T=be(i,a).at(-1);T&&(T.removeAttribute(D),S(l,[T]))}})),w()}catch(l){throw Ke(A),l}return{id:d,refresh:w,uninstall:A.uninstall}}async function $e(e={}){if(!G())return;let t=m.defaultInstanceId?h.get(m.defaultInstanceId):void 0;if(t&&!t.disposed)return t.refresh(),t;if(m.defaultInstallPromise)return m.defaultInstallPromise;let n=Re(e.origin??new URL(import.meta.url).origin),r=Te(e.root);if(!(!at(r)&&!e.messageSelector?.trim()))return m.defaultInstallPromise=fe({...e,root:r,origin:n,version:e.version??U,indexUrl:e.indexUrl??`${n}/widgets/term-index/latest.json`,messageSelector:e.messageSelector??He,target:e.target??"tavern-assistant-messages",tavernBridge:e.tavernBridge??ye()}).then(o=>(m.defaultInstanceId=o.id,m.defaultInstallPromise=void 0,o)).catch(o=>{m.defaultInstallPromise=void 0,e.debug&&console.warn("DaoYuanTermWidget auto-install failed.",o)}),m.defaultInstallPromise}function ge(e){let t=e?[e]:Array.from(h.keys());for(let n of t){let r=h.get(n);if(r){r.disposed=!0,r.observer.disconnect();for(let o of r.eventStops)o();r.eventStops=[],we(n),Ee(r.root,n);for(let o of r.registryKeys)I.delete(o);h.delete(n),m.defaultInstanceId===n&&(m.defaultInstanceId=void 0)}}(!e||h.size===0)&&(ht(),I.clear(),m.defaultInstanceId=void 0,m.defaultInstallPromise=void 0)}function he(){G()&&(O("dao-term",$),O("dao-term-popover",V),O("dao-modal-frame",K),O("dao-term-widget",q))}function O(e,t){customElements.get(e)||customElements.define(e,t)}function Ve(e,t){t?.trim()&&(e instanceof Element&&e.matches(t),e.querySelectorAll(t))}function Ke(e){e.disposed=!0,e.observer.disconnect();for(let t of e.eventStops)t();e.eventStops=[],we(e.id),Ee(e.root,e.id);for(let t of e.registryKeys)I.delete(t);h.delete(e.id)}async function qe(e){let t=await fetch(e);if(!t.ok)throw new Error(`Failed to load DaoYuan term index: ${t.status}`);return await t.json()}function Ye(e,t,n,r,o){return pe(be(e,n),t,r,o)}function pe(e,t,n,r){let o=0;for(let i of e){let a=J(i,t,{maxMatchesPerRoot:n});o+=a.replacementCount,ct(i,r)}return o}function be(e,t){let n=t.selector;if(n?.trim()){let r=new Set;return e instanceof Element&&e.matches(n)&&r.add(e),e.querySelectorAll(n).forEach(o=>r.add(o)),Array.from(r).filter(o=>b(o,t))}if(e instanceof Element)return b(e,t)?[e]:[];if(e instanceof Document){let r=e.body??e.documentElement;return b(r,t)?[r]:[]}return Array.from(e.children).filter(r=>b(r,t))}function je(e,t,n){let r=new Set;for(let o of n)Xe(o)||(ae(r,e,t,o.target),o.addedNodes.forEach(i=>{ae(r,e,t,i),Ge(r,e,t,i)}));return r.forEach(o=>o.removeAttribute(D)),r}function ae(e,t,n,r){let o=r instanceof Element?r:r.parentElement;if(!o||!F(t,o))return;let i=Qe(t,n,o);i&&e.add(i)}function Ge(e,t,n,r){let o=n.selector;!o?.trim()||!(r instanceof Element)||r.querySelectorAll(o).forEach(i=>{F(t,i)&&b(i,n)&&e.add(i)})}function Xe(e){if(e.type!=="childList")return!1;let t=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return t.length>0&&t.every(Je)}function Je(e){if(!(e instanceof Element))return!1;let t=e.tagName.toLowerCase();return t==="dao-term-popover"||t==="dao-modal-frame"||e.hasAttribute(M)}function Qe(e,t,n){let r=t.selector;if(r?.trim()){let o=n.matches(r)?n:n.closest(r);return o&&F(e,o)&&b(o,t)?o:void 0}if(e instanceof Element)return b(e,t)?e:void 0;if(e instanceof Document){let o=e.body??e.documentElement;return b(o,t)?o:void 0}return b(n,t)?n:void 0}function F(e,t){return e instanceof Document?e.documentElement.contains(t):e instanceof Element&&e===t||e.contains(t)}function b(e,t){if(t.target!=="tavern-assistant-messages")return!0;let n=Ze(e);if(!n)return!1;let r=et(n,t.tavernBridge);return r!==void 0?r:tt(n)}function Ze(e){return e.closest(".mes")??void 0}function et(e,t){let n=ve(e);if(!(n===void 0||typeof t?.getChatMessages!="function"))try{let r=z(t,n,{role:"assistant",hide_state:"unhidden"}),o=H(r);if(o!==void 0)return o;let i=z(t,n,{role:"all"}),a=H(i);if(a!==void 0)return a;let s=z(t,n),d=H(s);return d!==void 0?d:Array.isArray(r)||Array.isArray(i)||Array.isArray(s)?!1:void 0}catch{return}}function z(e,t,n){try{let r=e.getChatMessages?.(t,n);return Array.isArray(r)?r:void 0}catch{return}}function H(e){if(!(!e||e.length===0))return e.some(t=>Me(t)&&t.role==="assistant"&&t.is_hidden!==!0)}function tt(e){return!N(e,"is_user")&&!N(e,"data-is-user")&&!N(e,"is_system")&&!N(e,"data-is-system")&&!e.hasAttribute("hidden")&&e.getAttribute("aria-hidden")!=="true"&&!e.classList.contains("displayNone")}function N(e,t){let n=e.getAttribute(t);return n===""||n?.toLowerCase()==="true"||n==="1"}function ve(e){let t=e.getAttribute("mesid")??e.getAttribute("data-message-id")??e.getAttribute("data-mesid");if(!t)return;let n=Number.parseInt(t,10);return Number.isFinite(n)?n:void 0}function nt(e,t){let n=ot(e.tavernBridge?.retrieveDisplayedMessage?.(t));if(n&&F(e.root,n)&&b(n,e))return n;let r=rt(e.root,t);return r&&b(r,e)?r:void 0}function rt(e,t){return(e instanceof Element&&e.matches(".mes")?[e]:Array.from(e.querySelectorAll(".mes"))).find(o=>ve(o)===t)?.querySelector(".mes_text")??void 0}function ot(e){if(e instanceof Element)return e;if(!e||typeof e!="object")return;let t=e.get;if(typeof t=="function"){let r=t.call(e,0);return r instanceof Element?r:void 0}let n=e[0];return n instanceof Element?n:void 0}function it(e,t){let n=e.tavernBridge;if(typeof n?.eventOn!="function"||!n.tavern_events)return[];let r=[];return _(r,n,"CHARACTER_MESSAGE_RENDERED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MESSAGE_UPDATED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MESSAGE_SWIPED",o=>{let i=P(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MORE_MESSAGES_LOADED",()=>{t.refreshVisibleMessages()}),_(r,n,"STREAM_TOKEN_RECEIVED",()=>{t.scanLatestMessage()}),r}function _(e,t,n,r){let o=t.tavern_events?.[n];if(typeof o!="string")return;let i=t.eventOn?.(o,r);i&&typeof i.stop=="function"&&e.push(()=>{i.stop?.()})}function P(e){if(typeof e!="number"&&typeof e!="string")return;let t=typeof e=="number"?e:Number.parseInt(e,10);return Number.isFinite(t)?t:void 0}function at(e){return e instanceof Element&&e.matches("#chat")?!0:!!e.querySelector("#chat")}function Ee(e,t){let n=new Set;for(let r of st(e)){if(r.getAttribute(M)!==t)continue;let o=dt(r,e);o&&n.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}n.forEach(r=>r.removeAttribute(D))}function st(e){let t=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&t.push(e),e.querySelectorAll("dao-term").forEach(n=>{t.push(n)}),t}function dt(e,t){let n=e.parentElement;for(;n&&F(t,n);){if(n.hasAttribute(D))return n;if(n===t)break;n=n.parentElement}return t instanceof Element&&t.hasAttribute(D)?t:void 0}function ct(e,t){let n=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of n){if(r.hasAttribute(L))continue;let o=r.getAttribute(ue);if(!o)continue;let i=j(t,o),a=I.get(i);a&&(r.setAttribute(L,i),r.setAttribute(M,t),r.setAttribute(We,a.record.kind))}}function lt(e,t,n,r,o){let i=new Set;for(let a of t){let s=j(e,a.id);I.set(s,{record:a,safeHref:le(a.href,r,o,n),safeEmbedHref:le(a.embedHref,r,o,n)}),i.add(s)}return i}function j(e,t){return`${e}:${t}`}function ut(e){let t=e.getAttribute(ue),n=e.getAttribute(M);if(!t)return;if(n){let o=j(n,t);return I.has(o)?o:void 0}let r=Array.from(I.keys()).filter(o=>o.endsWith(`:${t}`));return r.length===1?r[0]:void 0}function Te(e){return e??document.body??document.documentElement}function ye(){return window[Pe]??mt(window)}function mt(e){let t=e,n={};return typeof t.eventOn=="function"&&(n.eventOn=t.eventOn),Me(t.tavern_events)&&(n.tavern_events=t.tavern_events),typeof t.retrieveDisplayedMessage=="function"&&(n.retrieveDisplayedMessage=t.retrieveDisplayedMessage),typeof t.getChatMessages=="function"&&(n.getChatMessages=t.getChatMessages),Object.keys(n).length>0?n:void 0}function ft(e){if(e.kind==="character")return"Character";let t=e.category?.trim();return t?`Lore - ${t}`:"Lore"}function gt(e){let t=e.getAttribute(L)??ut(e),n=t?I.get(t):void 0;if(!t||!n)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(L,t);let o=e.getAttribute(M);o&&r.setAttribute(M,o),r.setRecord(n,e),e.ownerDocument.body.append(r)}function se(e,t){let n=t.ownerDocument,r=n.documentElement,o=n.defaultView??window,i=t.getBoundingClientRect(),a=e.getBoundingClientRect(),s=parseFloat(o.getComputedStyle(r).fontSize)||16,d=o.innerWidth||r.clientWidth,f=o.innerHeight||r.clientHeight,c=s,x=de(a.width,Math.min(d-c*2,s*17.5)),p=de(a.height,Math.min(f-c*2,f*.52,s*16)),g=s*.5,v=W(i.left,c,d-x-c),E=i.bottom+g,w=i.top-p-g,S=f-p-c,C=f-c-E,k=i.top-c-g,A=p>C&&k>C?W(w,c,S):W(E,c,S);e.style.insetInlineStart=`${v}px`,e.style.insetBlockStart=`${A}px`}function de(e,t){return e>0?e:Math.max(0,t)}function ht(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function we(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(t=>{t.getAttribute(M)===e&&t.remove()})}function pt(e,t){for(let n of[M,L]){let r=e.getAttribute(n);r&&t.setAttribute(n,r)}}function bt(e,t){let n=new Set;return ce(n,e),ce(n,t),n}function ce(e,t){let n=y(t);n&&e.add(new URL(n).origin)}function le(e,t,n,r){return y(vt(e,t,n),{allowedOrigins:r})}function vt(e,t,n){let r=e?.trim();if(!r)return;let o=y(t),i=y(n);if(!o||!i)return r;try{let a=new URL(r),s=new URL(o).origin,d=new URL(i).origin;return a.origin!==d||a.origin===s?r:`${s}${a.pathname}${a.search}${a.hash}`}catch{return r}}function Et(e,t){let n=t?Y(t):"";return n?y(e,{allowedOrigins:new Set([n])}):y(e)}function y(e,t){let n=e?.trim();if(!n)return;let r;try{r=new URL(n)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(t?.allowedOrigins&&!t.allowedOrigins.has(r.origin)))return r.href}function Re(e){return e.replace(/\/+$/,"")}function Y(e){try{return new URL(e,window.location.href).origin}catch{return""}}function Tt(e){if(!e||typeof e!="object")return!1;let t=e;return t.source===me&&t.version===1&&t.type==="close"}function W(e,t,n){return Math.min(Math.max(e,t),Math.max(t,n))}function G(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function Me(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function R(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return t}})}function yt(){let e=window[ie];if(e)return e;let t={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[ie]=t,t}he();window.DaoYuanTermWidget={install:fe,autoInstall:$e,uninstall:ge};export{$e as autoInstall,fe as install,ge as uninstall};
