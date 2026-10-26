/** Run before the bundled creator accesses the host's external Vue and Zod globals. */
export function createCharacterCreatorStartupScript(loadImplementation: string): string {
  return `(function(){
var root=document.getElementById('daoyuan-character-creator');
var runtime=globalThis.Vue;
if(!runtime||typeof runtime.createApp!=='function'||typeof runtime.shallowRef!=='function'||!/^3\\.(?:[5-9]|[1-9]\\d)(?:\\.|$)/.test(runtime.version||'')){
root.textContent='The character creator requires Vue 3.5 or newer from Tavern Helper. Update Tavern Helper and verify that its bundled libraries have loaded.';return;}
var zod=globalThis.z;
if(!zod||typeof zod.object!=='function'||typeof zod.uuidv4!=='function'){
root.textContent='The character creator requires Zod v4 from Tavern Helper. Update Tavern Helper and verify that its bundled libraries have loaded.';return;}
try{${loadImplementation}
}catch(error){root.textContent='The creator could not load. Check your Tavern Helper version and reopen it. No opening was submitted to this chat.';}
})();`;
}

/** The configured bundle name comes from Scripts; startup failure presentation belongs to Creator. */
export function createCharacterCreatorBootstrapScript(globalName: string): string {
  return `void globalThis[${JSON.stringify(globalName)}].bootstrapCharacterCreator(window).catch(function(error){
var root=document.getElementById('daoyuan-character-creator');
if(!root)return;
root.replaceChildren();
var message=document.createElement('p');
message.style.cssText='padding:1.5rem;font:1rem/1.8 sans-serif';
message.textContent=error&&error.name==='ZodError'
  ?'Tavern Helper provided an incomplete API. Update it, verify the character card version, and reopen the creator.'
  :error instanceof Error?error.message:'Could not connect to Tavern Helper. Update it and reopen the creator.';
root.appendChild(message);
});`;
}
