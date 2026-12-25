// Optional native install and share enhancement, with universal manual instructions.
// No offline service worker: live meteorology and access checks must not be bypassed.
const el=id=>document.getElementById(id);
let promptEvent=null;
const dialog=el('install-dialog');
const installButton=el('native-install');
const status=el('share-status');
const urlField=el('share-url');
const url=new URL("./",window.location.href).href;
urlField.value=url;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  promptEvent=event;
  installButton.hidden=false;
});
window.addEventListener('appinstalled',()=>{promptEvent=null;installButton.hidden=true;status.textContent='Application installée.'});
el('install-open').addEventListener('click',()=>{
  status.textContent='';
  installButton.hidden=!promptEvent;
  if(!dialog.open)dialog.showModal();
});
installButton.addEventListener('click',async()=>{
  if(!promptEvent)return;
  const event=promptEvent; promptEvent=null; installButton.hidden=true;
  try{await event.prompt();const result=await event.userChoice;if(result?.outcome==='accepted')status.textContent='Installation acceptée.';else status.textContent='Tu peux aussi suivre les étapes ci-dessus.'}
  catch{status.textContent='Utilise le menu de ton navigateur pour ajouter l’application.'}
});
async function copy(){
  try{await navigator.clipboard.writeText(url);status.textContent='Lien copié.'}
  catch{urlField.focus();urlField.select();status.textContent='Sélectionne et copie cette adresse.'}
}
el('share-copy').addEventListener('click',copy);
el('share-native').addEventListener('click',async()=>{
  if(typeof navigator.share!=='function')return copy();
  try{await navigator.share({title:'Sport Chaleur NC',text:'Prévisions de chaleur pour le sport en Nouvelle-Calédonie',url});status.textContent='Partage terminé.'}
  catch(error){if(error?.name!=='AbortError')await copy()}
});
