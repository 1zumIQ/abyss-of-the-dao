var J="data-daoyuan-term-processed";var Se=new Set(["a","button","code","input","kbd","noscript","option","pre","samp","script","select","style","textarea"]);function Q(e,t,n){if(e.getAttribute(J)==="true")return{replacementCount:0};let r=B(n?.maxMatchesPerRoot,100),o=B(n?.maxTextNodesPerRoot,500),i=B(n?.maxTextCharactersPerRoot,1e5);if(r<=0||o<=0||i<=0||ke(e))return{replacementCount:0};let a=0,s=0,d=0,f=Ae(e),l=f.nextNode();for(;l&&s<o&&d<i;){let w=r-a;if(w<=0)break;s+=1;let p=l.nodeValue??"",g=i-d,b=p.length>g?p.slice(0,g):p;d+=b.length;let y=t.findMatches(b,{maxMatches:w});if(y.length===0){l=f.nextNode();continue}let R=f.nextNode();_e(l,y),a+=y.length,l=R}return a>0&&e.setAttribute(J,"true"),{replacementCount:a}}function Ae(e){return e.ownerDocument.createTreeWalker(e,4,{acceptNode(n){return!n.nodeValue?.trim()||!n.parentElement||De(n.parentElement,e)||ee(n.parentElement,e)?2:1}})}function De(e,t){let n=e;for(;n;){if(Z(n))return!0;if(n===t)return!1;n=n.parentElement}return!1}function Z(e){let t=e.tagName.toLowerCase();return t.startsWith("dao-")||Se.has(t)||e.hasAttribute("data-daoyuan-term-ignore")||e.getAttribute("aria-hidden")==="true"}function ke(e){let t=e;for(;t;){if(Z(t))return!0;t=t.parentElement}return ee(e)}function ee(e,t){let n=e;for(;n;){if(n.hasAttribute("contenteditable"))return n.getAttribute("contenteditable")?.trim().toLowerCase()!=="false";if(t&&n===t)return!1;n=n.parentElement}return!1}function _e(e,t){let n=e.ownerDocument,r=e.nodeValue??"",o=n.createDocumentFragment(),i=0;for(let a of t){if(a.start<i)continue;a.start>i&&o.append(n.createTextNode(r.slice(i,a.start)));let s=n.createElement("dao-term");s.setAttribute("data-term-id",a.recordId),s.textContent=r.slice(a.start,a.end),o.append(s),i=a.end}i<r.length&&o.append(n.createTextNode(r.slice(i))),e.parentNode?.replaceChild(o,e)}function B(e,t){return e===void 0?t:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function ie(e){let t=Le(e.records),n=Ce(t),r=Array.from(n.keys()).sort(Be),o=r.length>0?new RegExp(`(?=(${r.map(He).join("|")}))`,"y"):null;return{findMatches(i,a){let s=Pe(a?.maxMatches);return!o||s<=0||i.length===0?[]:Fe(i,o,n,s)},getRecord(i){return t.get(i)}}}function Le(e){let t=new Map;for(let n of e){let r=t.get(n.id);if(!r){t.set(n.id,{...n,terms:te(n.terms)});continue}r.terms=te([...r.terms,...n.terms])}return t}function te(e){return Array.from(new Set(e.map(t=>t.trim()).filter(Boolean)))}function Ce(e){let t=new Map;for(let n of e.values())for(let r of n.terms){let o={term:r,recordId:n.id,record:n},i=t.get(r);(!i||Ne(o,i)<0)&&t.set(r,o)}return t}function Fe(e,t,n,r){let o=[],i;for(let a=0;a<e.length;a+=1){if(i&&a>=i.end&&(o.push(i),i=void 0,o.length>=r))return o;t.lastIndex=a;let s=t.exec(e);if(!s)continue;let d=s[1],f=n.get(d);if(f){let l={start:a,end:a+d.length,text:d,recordId:f.recordId,record:f.record};(!i||Oe(l,i)<0)&&(i=l)}}return i&&o.length<r&&o.push(i),o}function Oe(e,t){let n=ne(t)-ne(e);return n!==0?n:e.start-t.start}function ne(e){return e.end-e.start}function Ne(e,t){let n=re(e.record.priority)-re(t.record.priority);if(n!==0)return n;let r=oe(e.record.kind)-oe(t.record.kind);return r!==0?r:e.record.id.localeCompare(t.record.id)}function re(e){return e??Number.POSITIVE_INFINITY}function Pe(e){return e===void 0?Number.POSITIVE_INFINITY:Number.isFinite(e)?Math.max(0,Math.trunc(e)):e>0?Number.POSITIVE_INFINITY:0}function oe(e){return e==="character"?0:1}function Be(e,t){let n=t.length-e.length;return n!==0?n:e.localeCompare(t)}function He(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var We="v52",U="latest",ze='#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text',ae="__DaoYuanTermWidgetState__",Ue="__DaoYuanTermWidgetTavernBridge__",k="data-daoyuan-term-processed",me="data-term-id",Ve="data-term-kind",L="data-dao-registry-key",I="data-dao-widget-id",$e=12e3,fe="daoyuan-embed",ge="data-dao-embed-prefetch",qe=250,Ke=1500,m=Dt(),h=m.instances,x=m.recordRegistry,V=new Set,$=class extends HTMLElement{constructor(){super(),this.attachShadow({mode:"open"}),this.addEventListener("click",this.handleClick)}connectedCallback(){this.render()}focus(t){let n=this.shadowRoot?.querySelector("button");if(n){n.focus(t);return}super.focus(t)}handleClick=t=>{t.preventDefault(),t.stopPropagation(),vt(this)};render(){if(!this.shadowRoot)return;let t=D(this.textContent??"");this.shadowRoot.innerHTML=`<style>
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
      </style><button type="button" aria-haspopup="dialog">${t}</button>`}},q=class extends HTMLElement{registeredRecord;anchor;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.addEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.addEventListener("scroll",this.handleViewportChange,!0),this.anchor&&de(this,this.anchor),this.scheduleEmbedPrefetch()}disconnectedCallback(){this.ownerDocument.removeEventListener("pointerdown",this.handleOutsidePointerDown,!0),this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),this.ownerDocument.defaultView?.removeEventListener("resize",this.handleViewportChange),this.ownerDocument.defaultView?.removeEventListener("scroll",this.handleViewportChange,!0)}setRecord(t,n){this.registeredRecord=t,this.anchor=n instanceof HTMLElement?n:void 0,this.render(),this.isConnected&&this.scheduleEmbedPrefetch()}handleOutsidePointerDown=t=>{t.composedPath().includes(this)||this.close()};handleKeyDown=t=>{t.key==="Escape"&&this.close()};handleViewportChange=()=>{this.anchor&&de(this,this.anchor)};handleOpenEmbed=()=>{if(!this.registeredRecord?.safeEmbedHref)return;let t=this.ownerDocument.createElement("dao-modal-frame");t.setAttribute("src",this.registeredRecord.safeEmbedHref),this.registeredRecord.safeHref&&t.setAttribute("fallback-href",this.registeredRecord.safeHref),t.setReturnFocusElement(this.anchor),Tt(this,t),this.ownerDocument.body.append(t),this.remove()};scheduleEmbedPrefetch(){this.registeredRecord?.safeEmbedHref&&Mt(this.ownerDocument,this.registeredRecord.safeEmbedHref)}close(){this.remove(),this.anchor?.isConnected&&this.anchor.focus({preventScroll:!0})}render(){if(!this.shadowRoot||!this.registeredRecord)return;let{record:t}=this.registeredRecord,n=t.summary?.trim()?`<p class="summary">${D(t.summary.trim())}</p>`:"",r=bt(t),o=this.registeredRecord.safeEmbedHref?'<button class="action-button action-button--embed" type="button" data-open-embed aria-label="\u7AA5\u63A2\u5929\u9053">\u7AA5\u63A2\u5929\u9053</button>':"";this.shadowRoot.innerHTML=`
      <style>
        :host {
          --dao-popover-bg: rgba(18, 20, 15, 0.98);
          --dao-popover-bg-solid: rgb(18, 20, 15);
          --dao-popover-border: rgba(242, 234, 216, 0.18);
          --dao-popover-border-strong: rgba(228, 200, 120, 0.36);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-button-bg: rgba(18, 20, 15, 0.72);
          --dao-popover-button-bg-hover: rgba(31, 31, 22, 0.9);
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
          flex: 1 1 auto;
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
          border: 0.0625rem solid rgba(228, 200, 120, 0.44);
          border-radius: 0.3125rem;
          box-sizing: border-box;
          color: var(--dao-popover-gold);
          cursor: pointer;
          display: inline-flex;
          font-family: inherit;
          font-size: 0.6875rem;
          font-weight: 700;
          block-size: 1.375rem;
          inline-size: auto;
          justify-content: center;
          letter-spacing: 0;
          line-height: 1;
          margin: 0;
          min-inline-size: 0;
          padding-block: 0;
          padding-inline: 0.375rem;
          text-decoration: none;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
          white-space: nowrap;
        }

        .action-button:hover {
          background: var(--dao-popover-button-bg-hover);
          border-color: rgba(228, 200, 120, 0.68);
          color: #f8e8aa;
        }

        .action-button:active {
          transform: translateY(0.0625rem) scale(0.98);
        }

        .action-button:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="popover-shell">
        <article class="card" role="dialog" aria-label="${D(t.title)}">
          <div class="header">
            <div class="identity">
              <h2 class="title">${D(t.title)}</h2>
              <span class="kind" data-kind-badge>${D(r)}</span>
            </div>
            <div class="actions">
              ${o}
            </div>
          </div>
          ${n}
        </article>
      </div>
    `,this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click",this.handleOpenEmbed)}},K=class extends HTMLElement{static get observedAttributes(){return["src","fallback-href"]}returnFocusElement;frameLoadTimeoutId;iframeFailed=!1;focusRestored=!1;constructor(){super(),this.attachShadow({mode:"open"})}connectedCallback(){this.render(),this.ownerDocument.addEventListener("keydown",this.handleKeyDown),window.addEventListener("message",this.handleMessage),this.focusFrame()}disconnectedCallback(){this.ownerDocument.removeEventListener("keydown",this.handleKeyDown),window.removeEventListener("message",this.handleMessage),this.clearFrameLoadTimeout(),this.restoreFocus()}attributeChangedCallback(t,n,r){n!==r&&(t==="src"&&(this.iframeFailed=!1),this.render())}setReturnFocusElement(t){this.returnFocusElement=t}handleKeyDown=t=>{t.key==="Escape"&&this.requestClose()};handleMessage=t=>{let n=X(T(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;t.origin!==n||t.source!==r||At(t.data)&&this.closeModal()};handleFrameLoad=()=>{this.clearFrameLoadTimeout(),this.postEmbedMessage("focus-request")};handleFrameError=()=>{this.showFallback()};get src(){return this.getAttribute("src")??""}get fallbackHref(){return this.getAttribute("fallback-href")??""}requestClose(){this.postEmbedMessage("close-request"),this.closeModal()}closeModal(){this.isConnected?this.remove():this.restoreFocus()}focusFrame(){this.shadowRoot?.querySelector("iframe")?.focus({preventScroll:!0})}postEmbedMessage(t){let n=X(T(this.src)??""),r=this.shadowRoot?.querySelector("iframe")?.contentWindow;!n||!r||r.postMessage({source:fe,version:1,type:t},n)}showFallback=()=>{this.iframeFailed||(this.iframeFailed=!0,this.clearFrameLoadTimeout(),this.render())};scheduleFrameLoadTimeout(){this.clearFrameLoadTimeout();let t=this.ownerDocument.defaultView;!t||!this.isConnected||(this.frameLoadTimeoutId=t.setTimeout(this.showFallback,$e))}clearFrameLoadTimeout(){this.frameLoadTimeoutId!==void 0&&(this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId),this.frameLoadTimeoutId=void 0)}restoreFocus(){this.focusRestored||(this.focusRestored=!0,this.returnFocusElement?.isConnected&&this.returnFocusElement.focus({preventScroll:!0}))}render(){if(!this.shadowRoot)return;let t=T(this.src),n=Rt(this.fallbackHref,t),r=t?`<iframe title="DaoYuan embed" src="${D(t)}" allow="clipboard-write; fullscreen; web-share"></iframe>`:"",o=n?`<a href="${D(n)}" target="_blank" rel="noopener noreferrer">Open full page</a>`:"",i=this.iframeFailed?`<div class="fallback" data-frame-fallback role="status">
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
    `;let a=this.shadowRoot.querySelector("iframe");a?(a.addEventListener("load",this.handleFrameLoad),a.addEventListener("error",this.handleFrameError),this.scheduleFrameLoadTimeout()):this.clearFrameLoadTimeout()}},Y=class extends HTMLElement{};async function he(e={}){if(!G())throw new Error("DaoYuanTermWidget is not supported in this browser.");be();let t=e.version??We,n=Ie(e.origin??new URL(import.meta.url).origin),r=t===U?U:t,o=e.indexUrl??`${n}/widgets/term-index/${r}.json`,i=we(e.root);Xe(i,e.messageSelector);let a={root:i,selector:e.messageSelector,target:e.target??"selector",tavernBridge:e.tavernBridge??Re()},s;try{s=await Ge(o)}catch(c){throw e.debug&&console.warn("DaoYuanTermWidget failed to load term index.",c),c}let d=`dao-widget-${m.nextInstanceId+=1}`,f=yt(n,s.canonicalOrigin),l=gt(d,s.records,f,n,s.canonicalOrigin),w=ie(s),p=!1,g=new Set,b={},y={childList:!0,characterData:!0,subtree:!0},R=()=>{let c=b.current;!c||c.disposed||!h.has(d)||S(c)},S=(c,u)=>{A.disconnect();try{u?ve(u,w,e.maxMatchesPerRoot,d):Je(i,w,a,e.maxMatchesPerRoot,d)}finally{A.takeRecords(),!c.disposed&&h.has(d)&&A.observe(i,y)}},F=c=>{for(let u of c)g.add(u);g.size!==0&&(p||(p=!0,queueMicrotask(()=>{p=!1;let u=b.current;if(u&&!u.disposed&&h.has(d)){let v=Array.from(g);g.clear(),S(u,v)}else g.clear()})))},A=new MutationObserver(c=>{let u=Qe(i,a,c);u.size>0&&F(u)}),M={id:d,observer:A,registryKeys:l,eventStops:[],root:i,disposed:!1,refresh:R,uninstall(){pe(d)}};b.current=M;try{A.observe(i,y),h.set(d,M),M.eventStops.push(...ct(a,{scanMessageById(c){let u=b.current;if(!u||u.disposed||!h.has(d))return;let v=at(a,c);v&&(v.removeAttribute(k),S(u,[v]))},refreshVisibleMessages(){R()},scanLatestMessage(){let c=b.current;if(!c||c.disposed||!h.has(d))return;let v=Ee(i,a).at(-1);v&&(v.removeAttribute(k),S(c,[v]))}})),R()}catch(c){throw je(M),c}return{id:d,refresh:R,uninstall:M.uninstall}}async function Ye(e={}){if(!G())return;let t=m.defaultInstanceId?h.get(m.defaultInstanceId):void 0;if(t&&!t.disposed)return t.refresh(),t;if(m.defaultInstallPromise)return m.defaultInstallPromise;let n=Ie(e.origin??new URL(import.meta.url).origin),r=we(e.root);if(!(!lt(r)&&!e.messageSelector?.trim()))return m.defaultInstallPromise=he({...e,root:r,origin:n,version:e.version??U,indexUrl:e.indexUrl??`${n}/widgets/term-index/latest.json`,messageSelector:e.messageSelector??ze,target:e.target??"tavern-assistant-messages",tavernBridge:e.tavernBridge??Re()}).then(o=>(m.defaultInstanceId=o.id,m.defaultInstallPromise=void 0,o)).catch(o=>{m.defaultInstallPromise=void 0,e.debug&&console.warn("DaoYuanTermWidget auto-install failed.",o)}),m.defaultInstallPromise}function pe(e){let t=e?[e]:Array.from(h.keys());for(let n of t){let r=h.get(n);if(r){r.disposed=!0,r.observer.disconnect();for(let o of r.eventStops)o();r.eventStops=[],Me(n),ye(r.root,n);for(let o of r.registryKeys)x.delete(o);h.delete(n),m.defaultInstanceId===n&&(m.defaultInstanceId=void 0)}}(!e||h.size===0)&&(Et(),x.clear(),m.defaultInstanceId=void 0,m.defaultInstallPromise=void 0)}function be(){G()&&(O("dao-term",$),O("dao-term-popover",q),O("dao-modal-frame",K),O("dao-term-widget",Y))}function O(e,t){customElements.get(e)||customElements.define(e,t)}function Xe(e,t){t?.trim()&&(e instanceof Element&&e.matches(t),e.querySelectorAll(t))}function je(e){e.disposed=!0,e.observer.disconnect();for(let t of e.eventStops)t();e.eventStops=[],Me(e.id),ye(e.root,e.id);for(let t of e.registryKeys)x.delete(t);h.delete(e.id)}async function Ge(e){let t=await fetch(e);if(!t.ok)throw new Error(`Failed to load DaoYuan term index: ${t.status}`);return await t.json()}function Je(e,t,n,r,o){return ve(Ee(e,n),t,r,o)}function ve(e,t,n,r){let o=0;for(let i of e){let a=Q(i,t,{maxMatchesPerRoot:n});o+=a.replacementCount,ft(i,r)}return o}function Ee(e,t){let n=t.selector;if(n?.trim()){let r=new Set;return e instanceof Element&&e.matches(n)&&r.add(e),e.querySelectorAll(n).forEach(o=>r.add(o)),Array.from(r).filter(o=>E(o,t))}if(e instanceof Element)return E(e,t)?[e]:[];if(e instanceof Document){let r=e.body??e.documentElement;return E(r,t)?[r]:[]}return Array.from(e.children).filter(r=>E(r,t))}function Qe(e,t,n){let r=new Set;for(let o of n)et(o)||(se(r,e,t,o.target),o.addedNodes.forEach(i=>{se(r,e,t,i),Ze(r,e,t,i)}));return r.forEach(o=>o.removeAttribute(k)),r}function se(e,t,n,r){let o=r instanceof Element?r:r.parentElement;if(!o||!C(t,o))return;let i=nt(t,n,o);i&&e.add(i)}function Ze(e,t,n,r){let o=n.selector;!o?.trim()||!(r instanceof Element)||r.querySelectorAll(o).forEach(i=>{C(t,i)&&E(i,n)&&e.add(i)})}function et(e){if(e.type!=="childList")return!1;let t=[...Array.from(e.addedNodes),...Array.from(e.removedNodes)];return t.length>0&&t.every(tt)}function tt(e){if(!(e instanceof Element))return!1;let t=e.tagName.toLowerCase();return t==="dao-term-popover"||t==="dao-modal-frame"||e.hasAttribute(I)}function nt(e,t,n){let r=t.selector;if(r?.trim()){let o=n.matches(r)?n:n.closest(r);return o&&C(e,o)&&E(o,t)?o:void 0}if(e instanceof Element)return E(e,t)?e:void 0;if(e instanceof Document){let o=e.body??e.documentElement;return E(o,t)?o:void 0}return E(n,t)?n:void 0}function C(e,t){return e instanceof Document?e.documentElement.contains(t):e instanceof Element&&e===t||e.contains(t)}function E(e,t){if(t.target!=="tavern-assistant-messages")return!0;let n=rt(e);if(!n)return!1;let r=ot(n,t.tavernBridge);return r!==void 0?r:it(n)}function rt(e){return e.closest(".mes")??void 0}function ot(e,t){let n=Te(e);if(!(n===void 0||typeof t?.getChatMessages!="function"))try{let r=H(t,n,{role:"assistant",hide_state:"unhidden"}),o=W(r);if(o!==void 0)return o;let i=H(t,n,{role:"all"}),a=W(i);if(a!==void 0)return a;let s=H(t,n),d=W(s);return d!==void 0?d:Array.isArray(r)||Array.isArray(i)||Array.isArray(s)?!1:void 0}catch{return}}function H(e,t,n){try{let r=e.getChatMessages?.(t,n);return Array.isArray(r)?r:void 0}catch{return}}function W(e){if(!(!e||e.length===0))return e.some(t=>xe(t)&&t.role==="assistant"&&t.is_hidden!==!0)}function it(e){return!N(e,"is_user")&&!N(e,"data-is-user")&&!N(e,"is_system")&&!N(e,"data-is-system")&&!e.hasAttribute("hidden")&&e.getAttribute("aria-hidden")!=="true"&&!e.classList.contains("displayNone")}function N(e,t){let n=e.getAttribute(t);return n===""||n?.toLowerCase()==="true"||n==="1"}function Te(e){let t=e.getAttribute("mesid")??e.getAttribute("data-message-id")??e.getAttribute("data-mesid");if(!t)return;let n=Number.parseInt(t,10);return Number.isFinite(n)?n:void 0}function at(e,t){let n=dt(e.tavernBridge?.retrieveDisplayedMessage?.(t));if(n&&C(e.root,n)&&E(n,e))return n;let r=st(e.root,t);return r&&E(r,e)?r:void 0}function st(e,t){return(e instanceof Element&&e.matches(".mes")?[e]:Array.from(e.querySelectorAll(".mes"))).find(o=>Te(o)===t)?.querySelector(".mes_text")??void 0}function dt(e){if(e instanceof Element)return e;if(!e||typeof e!="object")return;let t=e.get;if(typeof t=="function"){let r=t.call(e,0);return r instanceof Element?r:void 0}let n=e[0];return n instanceof Element?n:void 0}function ct(e,t){let n=e.tavernBridge;if(typeof n?.eventOn!="function"||!n.tavern_events)return[];let r=[];return _(r,n,"CHARACTER_MESSAGE_RENDERED",o=>{let i=z(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MESSAGE_UPDATED",o=>{let i=z(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MESSAGE_SWIPED",o=>{let i=z(o);i!==void 0&&t.scanMessageById(i)}),_(r,n,"MORE_MESSAGES_LOADED",()=>{t.refreshVisibleMessages()}),_(r,n,"STREAM_TOKEN_RECEIVED",()=>{t.scanLatestMessage()}),r}function _(e,t,n,r){let o=t.tavern_events?.[n];if(typeof o!="string")return;let i=t.eventOn?.(o,r);i&&typeof i.stop=="function"&&e.push(()=>{i.stop?.()})}function z(e){if(typeof e!="number"&&typeof e!="string")return;let t=typeof e=="number"?e:Number.parseInt(e,10);return Number.isFinite(t)?t:void 0}function lt(e){return e instanceof Element&&e.matches("#chat")?!0:!!e.querySelector("#chat")}function ye(e,t){let n=new Set;for(let r of ut(e)){if(r.getAttribute(I)!==t)continue;let o=mt(r,e);o&&n.add(o),r.replaceWith(r.ownerDocument.createTextNode(r.textContent??""))}n.forEach(r=>r.removeAttribute(k))}function ut(e){let t=[];return e instanceof Element&&e.tagName.toLowerCase()==="dao-term"&&t.push(e),e.querySelectorAll("dao-term").forEach(n=>{t.push(n)}),t}function mt(e,t){let n=e.parentElement;for(;n&&C(t,n);){if(n.hasAttribute(k))return n;if(n===t)break;n=n.parentElement}return t instanceof Element&&t.hasAttribute(k)?t:void 0}function ft(e,t){let n=e.matches("dao-term")?[e]:Array.from(e.querySelectorAll("dao-term"));for(let r of n){if(r.hasAttribute(L))continue;let o=r.getAttribute(me);if(!o)continue;let i=j(t,o),a=x.get(i);a&&(r.setAttribute(L,i),r.setAttribute(I,t),r.setAttribute(Ve,a.record.kind))}}function gt(e,t,n,r,o){let i=new Set;for(let a of t){let s=j(e,a.id);x.set(s,{record:a,safeHref:ue(a.href,r,o,n),safeEmbedHref:ue(a.embedHref,r,o,n)}),i.add(s)}return i}function j(e,t){return`${e}:${t}`}function ht(e){let t=e.getAttribute(me),n=e.getAttribute(I);if(!t)return;if(n){let o=j(n,t);return x.has(o)?o:void 0}let r=Array.from(x.keys()).filter(o=>o.endsWith(`:${t}`));return r.length===1?r[0]:void 0}function we(e){return e??document.body??document.documentElement}function Re(){return window[Ue]??pt(window)}function pt(e){let t=e,n={};return typeof t.eventOn=="function"&&(n.eventOn=t.eventOn),xe(t.tavern_events)&&(n.tavern_events=t.tavern_events),typeof t.retrieveDisplayedMessage=="function"&&(n.retrieveDisplayedMessage=t.retrieveDisplayedMessage),typeof t.getChatMessages=="function"&&(n.getChatMessages=t.getChatMessages),Object.keys(n).length>0?n:void 0}function bt(e){if(e.kind==="character")return"Character";let t=e.category?.trim();return t?`Lore - ${t}`:"Lore"}function vt(e){let t=e.getAttribute(L)??ht(e),n=t?x.get(t):void 0;if(!t||!n)return;e.ownerDocument.querySelectorAll("dao-term-popover").forEach(i=>i.remove());let r=e.ownerDocument.createElement("dao-term-popover");r.setAttribute(L,t);let o=e.getAttribute(I);o&&r.setAttribute(I,o),r.setRecord(n,e),e.ownerDocument.body.append(r)}function de(e,t){let n=t.ownerDocument,r=n.documentElement,o=n.defaultView??window,i=t.getBoundingClientRect(),a=e.getBoundingClientRect(),s=parseFloat(o.getComputedStyle(r).fontSize)||16,d=o.innerWidth||r.clientWidth,f=o.innerHeight||r.clientHeight,l=s,w=ce(a.width,Math.min(d-l*2,s*17.5)),p=ce(a.height,Math.min(f-l*2,f*.52,s*16)),g=s*.5,b=P(i.left,l,d-w-l),y=i.bottom+g,R=i.top-p-g,S=f-p-l,F=f-l-y,A=i.top-l-g,M=p>F&&A>F,c=P(M?R:y,l,S),u=i.left+i.width/2,v=P(u-b,s*.75,w-s*.75);e.setAttribute("data-placement",M?"top":"bottom"),e.style.insetInlineStart=`${b}px`,e.style.insetBlockStart=`${c}px`,e.style.setProperty("--dao-popover-arrow-inline",`${v}px`)}function ce(e,t){return e>0?e:Math.max(0,t)}function Et(){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(e=>e.remove())}function Me(e){document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach(t=>{t.getAttribute(I)===e&&t.remove()})}function Tt(e,t){for(let n of[I,L]){let r=e.getAttribute(n);r&&t.setAttribute(n,r)}}function yt(e,t){let n=new Set;return le(n,e),le(n,t),n}function le(e,t){let n=T(t);n&&e.add(new URL(n).origin)}function ue(e,t,n,r){return T(wt(e,t,n),{allowedOrigins:r})}function wt(e,t,n){let r=e?.trim();if(!r)return;let o=T(t),i=T(n);if(!o||!i)return r;try{let a=new URL(r),s=new URL(o).origin,d=new URL(i).origin;return a.origin!==d||a.origin===s?r:`${s}${a.pathname}${a.search}${a.hash}`}catch{return r}}function Rt(e,t){let n=t?X(t):"";return n?T(e,{allowedOrigins:new Set([n])}):T(e)}function Mt(e,t){let n=T(t),r=e.defaultView;if(!n||!r||V.has(n)||St(r.navigator))return;let o=()=>It(e,n);if(typeof r.requestIdleCallback=="function"){r.requestIdleCallback(o,{timeout:Ke});return}r.setTimeout(o,qe)}function It(e,t){if(!e.head)return;if(xt(e,t)){V.add(t);return}V.add(t);let n=e.createElement("link");n.rel="prefetch",n.as="document",n.href=t,n.setAttribute(ge,""),n.setAttribute("fetchpriority","low"),e.head.append(n)}function xt(e,t){return Array.from(e.head?.querySelectorAll(`link[${ge}]`)??[]).some(n=>n.href===t)}function St(e){let t=e.connection;return!!(t?.saveData||t?.effectiveType==="slow-2g"||t?.effectiveType==="2g")}function T(e,t){let n=e?.trim();if(!n)return;let r;try{r=new URL(n)}catch{return}if(!(r.protocol!=="http:"&&r.protocol!=="https:")&&!(t?.allowedOrigins&&!t.allowedOrigins.has(r.origin)))return r.href}function Ie(e){return e.replace(/\/+$/,"")}function X(e){try{return new URL(e,window.location.href).origin}catch{return""}}function At(e){if(!e||typeof e!="object")return!1;let t=e;return t.source===fe&&t.version===1&&t.type==="close"}function P(e,t,n){return Math.min(Math.max(e,t),Math.max(t,n))}function G(){return typeof window<"u"&&typeof document<"u"&&typeof customElements<"u"&&typeof HTMLElement<"u"&&typeof ShadowRoot<"u"&&typeof MutationObserver<"u"&&typeof HTMLElement.prototype.attachShadow=="function"}function xe(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function D(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return t}})}function Dt(){let e=window[ae];if(e)return e;let t={instances:new Map,recordRegistry:new Map,nextInstanceId:0};return window[ae]=t,t}be();window.DaoYuanTermWidget={install:he,autoInstall:Ye,uninstall:pe};export{Ye as autoInstall,he as install,pe as uninstall};
