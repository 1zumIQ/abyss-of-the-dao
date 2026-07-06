var G="data-daoyuan-term-processed";var Ie=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function J(e,t,r){if(e.getAttribute(G)==="true")return{replacementCount:0};let n=B(r?.maxMatchesPerRoot,100),o=B(r?.maxTextNodesPerRoot,500),i=B(r?.maxTextCharactersPerRoot,1e5);if(n<=0||o<=0||i<=0||ke(e))return{replacementCount:0};let s=0,a=0,d=0,f=xe(e),l=f.nextNode();for(;l&&a<o&&d<i;){let w=n-s;if(w<=0)break;a+=1;let p=l.nodeValue??"",g=i-d,b=p.length>g?p.slice(0,g):p;d+=b.length;let T=t.findMatches(b,{maxMatches:w});if(T.length===0){l=f.nextNode();continue}let R=f.nextNode();Ae(l,T),s+=T.length,l=R}return s>0&&e.setAttribute(G,"true"),{replacementCount:s}}function xe(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(r){return!r.nodeValue?.trim()||!r.parentElement||Se(r.parentElement,e)||Z(r.parentElement,e)?2:1}})}function Se(e,t){let r=e;for(;r;){if(Q(r))return!0;if(r===t)return!1;r=r.parentElement}return!1}function Q(e){let t=e.tagName.toLowerCase();return t.startsWith("dao-")||Ie.has(t)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function ke(e){let t=e;for(;t;){if(Q(t))return!0;t=t.parentElement}return Z(e)}function Z(e,t){let r=e;for(;r;){if(r.hasAttribute("contenteditable"))return r.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(t&&r===t)return!1;r=r.parentElement}return!1}function Ae(e,t){let r=e.ownerDocument,n=e.nodeValue??"",o=r.createDocumentFragment(),i=0;for(let s of t){if(s.start<i)continue;s.start>i&&o.append(r.createTextNode(n.slice(i,s.start)));let a=r.createElement("dao-term");a.setAttribute("data-term-id",s.recordId),a.textContent=n.slice(s.start,s.end),o.append(a),i=s.end}i<n.length&&o.append(r.createTextNode(n.slice(i))),e.parentNode?.replaceChild(o,e)}function B(e,t){return e===void 0?t:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function oe(e){let t=De(e.records),r=_e(t),n=Array.from(r.keys()).sort(Ne),o=n.length>0?new RegExp(`(?=(${n.map(ze).join("|")}))`,"y"):null;return{findMatches(i,s){let a=Oe(s?.maxMatches);return!o||a<=0||i.length===0?[]:Le(i,o,r,a)},getRecord(i){return t.get(i)}}}function De(e){let t=new Map;for(let r of e){let n=t.get(r.id);if(!n){t.set(r.id,{...r,terms:ee(r.terms)});continue}n.terms=ee([...n.terms,...r.terms])}return t}function ee(e){return Array.from(new Set(e.map(t=>t.trim()).filter(Boolean)))}function _e(e){let t=new Map;for(let r of e.values())for(let n of r.terms){let o={term:n,recordId:r.id,record:r},i=t.get(n);(!i||Fe(o,i)<0)&&t.set(n,o)}return t}function Le(e,t,r,n){let o=[],i;for(let s=0;s<e.length;s+=1){if(i&&s>=i.end&&(o.push(i),i=void 0,o.length>=n))return o;t.lastIndex=s;let a=t.exec(e);if(!a)continue;let d=a[1],f=r.get(d);if(f){let l={start:s,end:s+d.length,text:d,recordId:f.recordId,record:f.record};(!i||Ce(l,i)<0)&&(i=l)}}return i&&o.length<n&&o.push(i),o}function Ce(e,t){let r=te(t)-te(e);return r!==0?r:e.start-t.start}function te(e){return e.end-e.start}function Fe(e,t){let r=re(e.record.priority)-re(t.record.priority);if(r!==0)return r;let n=ne(e.record.kind)-ne(t.record.kind);return n!==0?n:e.record.id.localeCompare(t.record.id)}function re(e){return e??Number.POSITIVE_INFINITY}function Oe(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function ne(e){return e==="character"?0:1}function Ne(e,t){let r=t.length-e.length;return r!==0?r:e.localeCompare(t)}function ze(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Be="v52",U="latest",Pe='#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text',ie="__DaoYuanTermWidgetState__",He="__DaoYuanTermWidgetTavernBridge__",D="data-daoyuan-term-processed",ue="data-term-id",We="data-term-kind",L="data-dao-registry-key",I="data-dao-widget-id",Ue=12e3,me="daoyuan-embed",m=yt(),h=m.instances,x=m.recordRegistry,V=class extends HTMLElement{constructor(){super(),this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let r=this.shadowRoot?.querySelector("button");if(r){r.focus(t);return}super.focus(t)}handleClick=t=>{t.preventDefault(),t.stopPropagation(),gt(this)};render(){if(!this.shadowRoot)return;let t=A(this.textContent??"");this.shadowRoot.innerHTML=`<style>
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
      </style><button type="button" aria-haspopup="dialog">${t}</button>`}},$=class extends HTMLElement{registeredRecord;anchor;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&ae(this,this.anchor)}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,r){this.registeredRecord=t,this.anchor=r instanceof HTMLElement?r:void 0,this.render()}handleOutsidePointerDown=t=>{t.composedPath().includes(this)||this.close()};handleKeyDown=t=>{t.key==="Escape"&&this.close()};handleViewportChange=()=>{this.anchor&&ae(this,this.anchor)};handleOpenEmbed=()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),pt(this,t),this.ownerDocument.body.append(t),this.remove()};close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,r=t.summary?.trim()?`<p class="summary">${A(t.summary.trim())}</p>`:"",n=ft(t),o=this.registeredRecord.safeEmbedHref?`<button class="action-button action-button--embed" type="button" data-open-embed aria-label="\u6253\u5F00\u5B8C\u6574\u8BE6\u60C5">
          <span class="action-logo action-logo--embed" aria-hidden="true"></span>
        </button>`:"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          --dao-popover-bg: rgba(18, 20, 15, 0.98);
          --dao-popover-bg-solid: rgb(18, 20, 15);
          --dao-popover-border: rgba(242, 234, 216, 0.18);
          --dao-popover-border-strong: rgba(228, 200, 120, 0.36);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-button-bg: rgba(7, 8, 6, 0.88);
          --dao-popover-button-bg-hover: rgba(28, 30, 22, 0.96);
          --dao-popover-text: #f2ead8;
          --dao-popover-muted: #aaa08c;
          --dao-popover-gold: #e4c878;
          --dao-popover-jade: #85ad95;
          --dao-popover-arrow-inline: 1.5rem;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          max-inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          position: fixed;
          z-index: 2147483646;
        }

        .popover-shell {
          isolation: isolate;
          position: relative;
        }

        .popover-shell::before {
          background: var(--dao-popover-bg-solid);
          block-size: 0.625rem;
          border: 0.0625rem solid var(--dao-popover-border);
          box-sizing: border-box;
          content: "";
          inline-size: 0.625rem;
          inset-inline-start: var(--dao-popover-arrow-inline);
          position: absolute;
          transform: translateX(-50%) rotate(45deg);
          z-index: 0;
        }

        :host([data-placement="bottom"]) .popover-shell::before {
          border-block-end: 0;
          border-inline-end: 0;
          inset-block-start: -0.3125rem;
        }

        :host([data-placement="top"]) .popover-shell::before {
          border-block-start: 0;
          border-inline-start: 0;
          inset-block-end: -0.3125rem;
        }

        .card {
          background: var(--dao-popover-bg);
          border: 0.0625rem solid var(--dao-popover-border);
          border-radius: 0.5rem;
          box-shadow:
            0 0.875rem 2rem rgba(6, 7, 4, 0.36),
            0 0.25rem 0.75rem rgba(6, 7, 4, 0.24),
            inset 0 0 0 0.0625rem rgba(242, 234, 216, 0.055);
          box-sizing: border-box;
          max-block-size: min(52dvh, 16rem);
          overflow: auto;
          padding: 0.5625rem;
          position: relative;
          scrollbar-width: thin;
          z-index: 1;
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
          background: var(--dao-popover-button-bg);
          border: 0.0625rem solid var(--dao-popover-border-soft);
          border-radius: 999rem;
          box-shadow:
            inset 0 0.0625rem 0 rgba(242, 234, 216, 0.12),
            0 0.125rem 0.375rem rgba(6, 7, 4, 0.25);
          box-sizing: border-box;
          color: var(--dao-popover-gold);
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          block-size: 1.75rem;
          inline-size: 1.75rem;
          justify-content: center;
          padding: 0;
          text-decoration: none;
          transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, color 140ms ease, transform 140ms ease;
        }

        .action-button:hover {
          background: var(--dao-popover-button-bg-hover);
          border-color: var(--dao-popover-border-strong);
          box-shadow:
            inset 0 0.0625rem 0 rgba(242, 234, 216, 0.16),
            0 0.1875rem 0.5rem rgba(6, 7, 4, 0.3);
          color: #f8e8aa;
        }

        .action-button:active {
          transform: translateY(0.0625rem) scale(0.98);
        }

        .action-logo--embed {
          block-size: 0.9375rem;
          border: 0.125rem solid currentColor;
          border-radius: 0.1875rem;
          box-sizing: border-box;
          display: block;
          inline-size: 0.9375rem;
          position: relative;
        }

        .action-logo--embed::before {
          background: currentColor;
          block-size: 0.125rem;
          border-radius: 999rem;
          content: "";
          inline-size: 0.625rem;
          inset-block-start: 0.25rem;
          inset-inline-end: -0.125rem;
          position: absolute;
          transform: rotate(-45deg);
          transform-origin: center;
        }

        .action-logo--embed::after {
          block-size: 0.375rem;
          border-block-start: 0.125rem solid currentColor;
          border-inline-end: 0.125rem solid currentColor;
          box-sizing: border-box;
          content: "";
          inline-size: 0.375rem;
          inset-block-start: -0.0625rem;
          inset-inline-end: -0.0625rem;
          position: absolute;
        }

        .action-button:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="popover-shell">
        <article class="card" role="dialog" aria-label="${A(t.title)}">
          <div class="header">
            <div class="identity">
              <h2 class="title">${A(t.title)}</h2>
              <span class="kind" data-kind-badge>${A(n)}</span>
            </div>
            <div class="actions">
              ${o}
            </div>
          </div>
          ${r}
        </article>
      </div>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},K=class extends HTMLElement{static get observedAttributes(){return["src","fallback-href"]}returnFocusElement;frameLoadTimeoutId;iframeFailed=!1;focusRestored=!1;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,r,n){r!==n&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}handleKeyDown=t=>{t.key==="Escape"&&this.requestClose()};handleMessage=t=>{let r=Y(y(this.src)??""),n=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==r||t.source!==n||Tt(t.data)&&this.closeModal()};handleFrameLoad=()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")};handleFrameError=()=>{this.showFallback()};get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0})}postEmbedMessage(t){let r=Y(y(this.src)??""),n=this.shadowRoot?.querySelector("iframe")?.contentWindow;!r||!n||n.postMessage({source:me,version:1,type:t},r)}showFallback=()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())};scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,Ue))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=y(this.src),r=Et(this.fallbackHref,t),n=t?`<iframe title="DaoYuan embed" src="${A(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",o=r?`<a href="${A(r)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",i=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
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
          ${this.iframeFailed?i:n}
        </section>
      </div>
    `;let s=this.shadowRoot.querySelector("iframe");s?(s.addEventListener("load",this.handleFrameLoad),s.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},q=class extends HTMLElement{};async function fe(e={}){if(!j())throw new Error("DaoYuanTermWidget is not supported in this browser.");he();let t=e.version??Be,r=Re(e.origin??new URL(import.meta.url).origin),n=t===U?U:t,o=e.indexUrl??`${r}/widgets/term-index/${n}.json`,i=Te(e.root);$e(i,e.messageSelector);let s={root:i,selector:e.messageSelector,target:e.target??"selector",tavernBridge:e.tavernBridge??ye()},a;try{a=await qe(o)}catch(c){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",c),c}let d=`dao-widget-${m.nextInstanceId+=1}`,f=bt(r,a.canonicalOrigin),l=lt(d,a.records,f,r,a.canonicalOrigin),w=oe(a),p=!1,g=new Set,b={},T={childList:!0,characterData:!0,subtree:!0},R=()=>{let c=b.current;!c||c.disposed||!h.has(d)||S(c)},S=(c,u)=>{k.disconnect();try{u?pe(u,w,e.maxMatchesPerRoot,d):Ye(i,w,s,e.maxMatchesPerRoot,d)}finally{k.takeRecords(),!c.disposed&&h.has(d)&&k.observe(i,T)}},F=c=>{for(let u of c)g.add(u);g.size!==0&&(p||(p=!0,queueMicrotask(()=>{p=!1;let u=b.current;if(u&&!u.disposed&&h.has(d)){let v=Array.from(g);g.clear(),S(u,v)}else g.clear()})))},k=new MutationObserver(c=>{let u=Xe(i,s,c);u.size>0&&F(u)}),M={id:d,observer:k,registryKeys:l,eventStops:[],root:i,disposed:!1,refresh:R,uninstall(){ge(d)}};b.current=M;try{k.observe(i,T),h.set(d,M),M.eventStops.push(...it(s,{scanMessageById(c){let u=b.current;if(!u||u.disposed||!h.has(d))return;let v=rt(s,c);v&&(v.removeAttribute(D),S(u,[v]))},refreshVisibleMessages(){R()},scanLatestMessage(){let c=b.current;if(!c||c.disposed||!h.has(d))return;let v=be(i,s).at(-1);v&&(v.removeAttribute(D),S(c,[v]))}})),R()}catch(c){throw Ke(M),c}return{id:d,refresh:R,uninstall:M.uninstall}}async function Ve(e={}){if(!j())return;let t=m.defaultInstanceId?h.get(m.defaultInstanceId):void 0;if(t&&!t.disposed)return t.refresh(),t;if(m.defaultInstallPromise)return m.defaultInstallPromise;let r=Re(e.origin??new URL(import.meta.url).origin),n=Te(e.root);if(!(!st(n)&&!e.messageSelector?.trim()))return m.defaultInstallPromise=fe({...e,root:n,origin:r,version:e.version??U,indexUrl:e.indexUrl??`${r}/widgets/term-index/latest.json`,messageSelector:e.messageSelector??Pe,target:e.target??"tavern-assistant-messages",tavernBridge:e.tavernBridge??ye()}).then(o=>(m.defaultInstanceId=o.id,m.defaultInstallPromise=void 0,o)).catch(o=>{m.defaultInstallPromise=void 0,e.debug&&console.warn("DaoYuanTermWidget auto-install failed.",o)}),m.defaultInstallPromise}function ge(e){let t=e?[e]:Array.from(h.keys());for(let r of t){let n=h.get(r);if(n){n.disposed=!0,n.observer.disconnect();for(let o of n.eventStops)o();n.eventStops=[],we(r),Ee(n.root,r);for(let o of n.registryKeys)x.delete(o);h.delete(r),m.defaultInstanceId===r&&(m.defaultInstanceId=void 0)}}(!e||h.size===0)&&(ht(),x.clear(),m.defaultInstanceId=void 0,m.defaultInstallPromise=void 0)}function he(){j()&&(O("dao-term",V),O("dao-term-popover",$),O("dao-modal-frame",K),O("dao-term-widget",q))}function O(e,t){customElements.get(e)||customElements.define(e,t)}function $e(e,t){t?.trim()&&(e instanceof Element&&e.matches(t),e.querySelectorAll(t))}function Ke(e){e.disposed=!0,e.observer.disconnect();for(let t of e.eventStops)t();e.eventStops=[],we(e.id),Ee(e.root,e.id);for(let t of e.registryKeys)x.delete(t);h.delete(e.id)}async function qe(e){let t=await fetch(e);if(!t.ok)throw new Error(`Failed to load DaoYuan term index: ${t.status}`);return await t.json()}function Ye(e,t,r,n,o){return pe(be(e,r),t,n,o)}function pe(e,t,r,n){let o=0;for(let i of e){let s=J(i,t,{maxMatchesPerRoot:r});o+=s.replacementCount,ct(i,n)}return o}function be(e,t){let r=t.selector;if(r?.trim()){let n=new Set;return e instanceof Element&&e.matches(r)&&n.add(e),e.querySelectorAll(r).forEach(o=>n.add(o)),Array.from(n).filter(o=>E(o,t))}if(e instanceof Element)return E(e,t)?[e]:[];if(e instanceof Document){let n=e.body??e.documentElement;return E(n,t)?[n]:[]}return Array.from(e.children).filter(n=>E(n,t))}function Xe(e,t,r){let n=new Set;for(let o of r)Ge(o)||(se(n,e,t,o.target),o.addedNodes.forEach(i=>{se(n,e,t,i),je(n,e,t,i)}));return n.forEach(o=>o.removeAttribute(D)),n}function se(e,t,r,n){let o=n instanceof Element?n:n.parentElement;if(!o||!C(t,o))return;let i=Qe(t,r,o);i&&e.add(i)}function je(e,t,r,n){let o=r.selector;!o?.trim()||!(n instanceof Element)||n.querySelectorAll(o).forEach(i=>{C(t,i)&&E(i,r)&&e.add(i)})}function Ge(e){if(e.type!=="childList")return!1;let t=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return t.length>0&&t.every(Je)}function Je(e){if(!(e instanceof Element))return!1;let t=e.tagName.toLowerCase();return t==="dao-term-popover"||t==="dao-modal-frame"||e.hasAttribute(I)}function Qe(e,t,r){let n=t.selector;if(n?.trim()){let o=r.matches(n)?r:r.closest(n);return o&&C(e,o)&&E(o,t)?o:void 0}if(e instanceof Element)return E(e,t)?e:void 0;if(e instanceof Document){let o=e.body??e.documentElement;return E(o,t)?o:void 0}return E(r,t)?r:void 0}function C(e,t){return e instanceof Document?e.documentElement.contains(t):e instanceof Element&&e===t||e.contains(t)}function E(e,t){if(t.target!=="tavern-assistant-messages")return!0;let r=Ze(e);if(!r)return!1;let n=et(r,t.tavernBridge);return n!==void 0?n:tt(r)}function Ze(e){return e.closest(".mes")??void 0}function et(e,t){let r=ve(e);if(!(r===void 0||typeof t?.getChatMessages!="function"))try{let n=P(t,r,{role:"assistant",hide_state:"unhidden"}),o=H(n);if(o!==void 0)return o;let i=P(t,r,{role:"all"}),s=H(i);if(s!==void 0)return s;let a=P(t,r),d=H(a);return d!==void 0?d:Array.isArray(n)||Array.isArray(i)||Array.isArray(a)?!1:void 0}catch{return}}function P(e,t,r){try{let n=e.getChatMessages?.(t,r);return Array.isArray(n)?n:void 0}catch{return}}function H(e){if(!(!e||e.length===0))return e.some(t=>Me(t)&&t.role==="assistant"&&t.is_hidden!==!0)}function tt(e){return!N(e,"is_user")&&!N(e,"data-is-user")&&!N(e,"is_system")&&!N(e,"data-is-system")&&!e.hasAttribute("hidden")&&e.getAttribute("aria-hidden")!=="true"&&!e.classList.contains("displayNone")}function N(e,t){let r=e.getAttribute(t);return r===""||r?.toLowerCase()==="true"||r==="1"}function ve(e){let t=e.getAttribute("mesid")??e.getAttribute("data-message-id")??e.getAttribute("data-mesid");if(!t)return;let r=Number.parseInt(t,10);return Number.isFinite(r)?r:void 0}function rt(e,t){let r=ot(e.tavernBridge?.retrieveDisplayedMessage?.(t));if(r&&C(e.root,r)&&E(r,e))return r;let n=nt(e.root,t);return n&&E(n,e)?n:void 0}function nt(e,t){return(e instanceof Element&&e.matches(".mes")?[e]:Array.from(e.querySelectorAll(".mes"))).find(o=>ve(o)===t)?.querySelector(".mes_text")??void 0}function ot(e){if(e instanceof Element)return e;if(!e||typeof e!="object")return;let t=e.get;if(typeof t=="function"){let n=t.call(e,0);return n instanceof Element?n:void 0}let r=e[0];return r instanceof Element?r:void 0}function it(e,t){let r=e.tavernBridge;if(typeof r?.eventOn!="function"||!r.tavern_events)return[];let n=[];return _(n,r,"CHARACTER_MESSAGE_RENDERED",o=>{let i=W(o);i!==void 0&&t.scanMessageById(i)}),_(n,r,"MESSAGE_UPDATED",o=>{let i=W(o);i!==void 0&&t.scanMessageById(i)}),_(n,r,"MESSAGE_SWIPED",o=>{let i=W(o);i!==void 0&&t.scanMessageById(i)}),_(n,r,"MORE_MESSAGES_LOADED",()=>{t.refreshVisibleMessages()}),_(n,r,"STREAM_TOKEN_RECEIVED",()=>{t.scanLatestMessage()}),n}function _(e,t,r,n){let o=t.tavern_events?.[r];if(typeof o!="string")return;let i=t.eventOn?.(o,n);i&&typeof i.stop=="function"&&e.push(()=>{i.stop?.()})}function W(e){if(typeof e!="number"&&typeof e!="string")return;let t=typeof e=="number"?e:Number.parseInt(e,10);return Number.isFinite(t)?t:void 0}function st(e){return e instanceof Element&&e.matches("#chat")?!0:!!e.querySelector("#chat")}function Ee(e,t){let r=new Set;for(let n of at(e)){if(n.getAttribute(I)!==t)continue;let o=dt(n,e);o&&r.add(o),n.replaceWith(n.ownerDocument.createTextNode(n.textContent??""))}r.forEach(n=>n.removeAttribute(D))}function at(e){let t=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&t.push(e),e.querySelectorAll("dao-term").forEach(r=>{t.push(r)}),t}function dt(e,t){let r=e.parentElement;for(;r&&C(t,r);){if(r.hasAttribute(D))return r;if(r===t)break;r=r.parentElement}return t instanceof Element&&t.hasAttribute(D)?t:void 0}function ct(e,t){let r=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let n of r){if(n.hasAttribute(L))continue;let o=n.getAttribute(ue);if(!o)continue;let i=X(t,o),s=x.get(i);s&&(n.setAttribute(L,i),n.setAttribute(I,t),n.setAttribute(We,s.record.kind))}}function lt(e,t,r,n,o){let i=new Set;for(let s of t){let a=X(e,s.id);x.set(a,{record:s,safeHref:le(s.href,n,o,r),safeEmbedHref:le(s.embedHref,n,o,r)}),i.add(a)}return i}function X(e,t){return`${e}:${t}`}function ut(e){let t=e.getAttribute(ue),r=e.getAttribute(I);if(!t)return;if(r){let o=X(r,t);return x.has(o)?o:void 0}let n=Array.from(x.keys()).filter(o=>o.endsWith(`:${t}`));return n.length===1?n[0]:void 0}function Te(e){return e??document.body??document.documentElement}function ye(){return window[He]??mt(window)}function mt(e){let t=e,r={};return typeof t.eventOn=="function"&&(r.eventOn=t.eventOn),Me(t.tavern_events)&&(r.tavern_events=t.tavern_events),typeof t.retrieveDisplayedMessage=="function"&&(r.retrieveDisplayedMessage=t.retrieveDisplayedMessage),typeof t.getChatMessages=="function"&&(r.getChatMessages=t.getChatMessages),Object.keys(r).length>0?r:void 0}function ft(e){if(e.kind==="character")return"Character";let t=e.category?.trim();return t?`Lore - ${t}`:"Lore"}function gt(e){let t=e.getAttribute(L)??ut(e),r=t?x.get(t):void 0;if(!t||!r)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let n=e.ownerDocument.createElement("dao-term-popover");n.setAttribute(L,t);let o=e.getAttribute(I);o&&n.setAttribute(I,o),n.setRecord(r,e),e.ownerDocument.body.append(n)}function ae(e,t){let r=t.ownerDocument,n=r.documentElement,o=r.defaultView??window,i=t.getBoundingClientRect(),s=e.getBoundingClientRect(),a=parseFloat(o.getComputedStyle(n).fontSize)||16,d=o.innerWidth||n.clientWidth,f=o.innerHeight||n.clientHeight,l=a,w=de(s.width,Math.min(d-l*2,a*17.5)),p=de(s.height,Math.min(f-l*2,f*.52,a*16)),g=a*.5,b=z(i.left,l,d-w-l),T=i.bottom+g,R=i.top-p-g,S=f-p-l,F=f-l-T,k=i.top-l-g,M=p>F&&k>F,c=z(M?R:T,l,S),u=i.left+i.width/2,v=z(u-b,a*.75,w-a*.75);e.setAttribute("data-placement",M?"top":"bottom"),e.style.insetInlineStart=`${b}px`,e.style.insetBlockStart=`${c}px`,e.style.setProperty("--dao-popover-arrow-inline",`${v}px`)}function de(e,t){return e>0?e:Math.max(0,t)}function ht(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function we(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(t=>{t.getAttribute(I)===e&&t.remove()})}function pt(e,t){for(let r of[I,L]){let n=e.getAttribute(r);n&&t.setAttribute(r,n)}}function bt(e,t){let r=new Set;return ce(r,e),ce(r,t),r}function ce(e,t){let r=y(t);r&&e.add(new URL(r).origin)}function le(e,t,r,n){return y(vt(e,t,r),{allowedOrigins:n})}function vt(e,t,r){let n=e?.trim();if(!n)return;let o=y(t),i=y(r);if(!o||!i)return n;try{let s=new URL(n),a=new URL(o).origin,d=new URL(i).origin;return s.origin!==d||s.origin===a?n:`${a}${s.pathname}${s.search}${s.hash}`}catch{return n}}function Et(e,t){let r=t?Y(t):"";return r?y(e,{allowedOrigins:new Set([r])}):y(e)}function y(e,t){let r=e?.trim();if(!r)return;let n;try{n=new URL(r)}catch{return}if(!(n.protocol!=="http:"&&n.protocol!=="https:")&&!(t?.allowedOrigins&&!t.allowedOrigins.has(n.origin)))return n.href}function Re(e){return e.replace(/\/+$/,"")}function Y(e){try{return new URL(e,window.location.href).origin}catch{return""}}function Tt(e){if(!e||typeof e!="object")return!1;let t=e;return t.source===me&&t.version===1&&t.type==="close"}function z(e,t,r){return Math.min(Math.max(e,t),Math.max(t,r))}function j(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function Me(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function A(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return t}})}function yt(){let e=window[ie];if(e)return e;let t={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[ie]=t,t}he();window.DaoYuanTermWidget={install:fe,autoInstall:Ve,uninstall:ge};export{Ve as autoInstall,fe as install,ge as uninstall};
