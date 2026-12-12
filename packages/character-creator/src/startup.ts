import { startupMessages } from './startup-messages';

/** Shared, dependency-free locale and diagnostic renderer serialized into both early scripts. */
function renderStartupMessage(
  win: Window,
  messages: typeof startupMessages,
  code: keyof typeof startupMessages.en,
): string {
  try {
    const preference = win.document.cookie.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('daoyuan.locale='))?.slice('daoyuan.locale='.length);
    if (preference === 'zh' || preference === 'en') {
      return messages[preference][code];
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Standalone embeds may block cookies; the browser languages decide instead.
  } catch {}
  for (const language of [...win.navigator.languages, win.navigator.language]) {
    const supported = language.toLowerCase().split('-')[0];
    if (supported === 'zh' || supported === 'en') return messages[supported][code];
  }
  return messages.en[code];
}

/** Run before the bundled creator accesses the host's external Vue and Zod globals. */
export function createCharacterCreatorStartupScript(loadImplementation: string): string {
  return `(function(){
var renderMessage=${renderStartupMessage.toString()};
var messages=${JSON.stringify(startupMessages)};
var root=document.getElementById('daoyuan-character-creator');
var runtime=globalThis.Vue;
if(!runtime||typeof runtime.createApp!=='function'||typeof runtime.shallowRef!=='function'||!/^3\\.(?:[5-9]|[1-9]\\d)(?:\\.|$)/.test(runtime.version||'')){
root.textContent=renderMessage(window,messages,'vueMissing');return;}
var zod=globalThis.z;
if(!zod||typeof zod.object!=='function'||typeof zod.uuidv4!=='function'){
root.textContent=renderMessage(window,messages,'zodMissing');return;}
try{${loadImplementation}
}catch(error){console.error('Character creator startup failed',error);root.textContent=renderMessage(window,messages,'loadFailure');}
})();`;
}

/** The configured bundle name comes from Scripts; startup failure presentation belongs to Creator. */
export function createCharacterCreatorBootstrapScript(globalName: string): string {
  return `void globalThis[${JSON.stringify(globalName)}].bootstrapCharacterCreator(window).catch(function(error){
var renderMessage=${renderStartupMessage.toString()};
var messages=${JSON.stringify(startupMessages)};
var root=document.getElementById('daoyuan-character-creator');
if(!root)return;
console.error('Character creator bootstrap failed',error);
root.replaceChildren();
var message=document.createElement('p');
message.style.cssText='padding:1.5rem;font:1rem/1.8 sans-serif';
var code='loadFailure';
try{if(error&&error.name==='ZodError')code='zodFailure';}catch(_){ }
message.textContent=renderMessage(window,messages,code);
root.appendChild(message);
});`;
}
