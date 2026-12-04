import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Download,Home,ImageOff,X} from 'lucide-react';
import {chatLocale} from '../../../src/chat/copy';
import {chatPhotoGridCount,resolveChatPhotoSource,safeChatPhotos,type ChatPhotoView} from '../../../src/chat/photo-presentation';
import './chat-photos.css';
export type {ChatPhotoView} from '../../../src/chat/photo-presentation';

export interface ChatPhotoUploadView {id:string;src?:string;alt?:string;progress:number;onCancel:()=>void}
export interface ChatPhotosProps {
 photos:readonly ChatPhotoView[];uploads?:readonly ChatPhotoUploadView[];language?:string;owner?:boolean;
 onSaveHome?:(photo:ChatPhotoView)=>void|Promise<void>;className?:string;
}
export interface PhotosGalleryProps {
 photos:readonly ChatPhotoView[];open:boolean;initialIndex?:number;onClose:()=>void;language?:string;owner?:boolean;
 onSaveHome?:(photo:ChatPhotoView)=>void|Promise<void>;restoreFocus?:()=>void;
}
const words={
 de:{photo:'Geteiltes Foto',open:'Foto öffnen',close:'Foto schliessen',previous:'Vorheriges Foto',next:'Nächstes Foto',download:'Herunterladen',save:'In Wohnung speichern',saving:'Wird gespeichert…',saveError:'Das Foto konnte nicht gespeichert werden.',imageError:'Dieses Foto kann nicht angezeigt werden.',upload:'Foto wird hochgeladen',cancel:'Hochladen abbrechen'},
 en:{photo:'Shared photo',open:'Open photo',close:'Close photo',previous:'Previous photo',next:'Next photo',download:'Download',save:'Save to home',saving:'Saving…',saveError:'The photo could not be saved.',imageError:'This photo could not be displayed.',upload:'Uploading photo',cancel:'Cancel upload'},
 es:{photo:'Foto compartida',open:'Abrir foto',close:'Cerrar foto',previous:'Foto anterior',next:'Foto siguiente',download:'Descargar',save:'Guardar en la vivienda',saving:'Guardando…',saveError:'No se ha podido guardar la foto.',imageError:'No se ha podido mostrar esta foto.',upload:'Subiendo foto',cancel:'Cancelar subida'},
 pt:{photo:'Fotografia partilhada',open:'Abrir fotografia',close:'Fechar fotografia',previous:'Fotografia anterior',next:'Fotografia seguinte',download:'Descarregar',save:'Guardar na habitação',saving:'A guardar…',saveError:'Não foi possível guardar a fotografia.',imageError:'Não foi possível mostrar esta fotografia.',upload:'A carregar fotografia',cancel:'Cancelar carregamento'},
 it:{photo:'Foto condivisa',open:'Aprire foto',close:'Chiudere foto',previous:'Foto precedente',next:'Foto successiva',download:'Scaricare',save:'Salvare nella casa',saving:'Salvataggio…',saveError:'Non è stato possibile salvare la foto.',imageError:'Non è stato possibile mostrare questa foto.',upload:'Caricamento foto',cancel:'Annullare caricamento'},
 fr:{photo:'Photo partagée',open:'Ouvrir la photo',close:'Fermer la photo',previous:'Photo précédente',next:'Photo suivante',download:'Télécharger',save:'Enregistrer dans le logement',saving:'Enregistrement…',saveError:'La photo n’a pas pu être enregistrée.',imageError:'Cette photo n’a pas pu être affichée.',upload:'Envoi de la photo',cancel:'Annuler l’envoi'},
} as const;
const pageOrigin=()=>typeof window!=='undefined'?window.location.origin:'';

function PhotoImage({photo,thumbnail=false,language='de'}:{photo:ChatPhotoView;thumbnail?:boolean;language?:string;key?:string}){
 const copy=words[chatLocale(language)],source=thumbnail?photo.thumbnail||photo.src:photo.src,[failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[source]);
 return failed?<span className="kr-chat-photo-error" role="img" aria-label={copy.imageError}><ImageOff size={25} aria-hidden="true"/><span>{copy.imageError}</span></span>:<img src={source} alt={photo.alt||copy.photo} loading={thumbnail?'lazy':'eager'} decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;
}

/** Controlled presentation only: no upload, storage, message or email request occurs. */
export function ChatPhotos({photos,uploads=[],language='de',owner=false,onSaveHome,className=''}:ChatPhotosProps){
 const origin=pageOrigin(),safe=useMemo(()=>safeChatPhotos(photos,origin),[photos,origin]),copy=words[chatLocale(language)];
 const [selected,setSelected]=useState<number|null>(null),opener=useRef<HTMLButtonElement>(null),grid=chatPhotoGridCount(safe.length);
 if(!safe.length&&!uploads.length)return null;
 return <div className={'kr-chat-photos-wrap '+className}>
  <div className={'kr-chat-photos'+(grid.visible+uploads.length===1?' is-single':'')}>
   {safe.slice(0,grid.visible).map((photo,index)=><button key={photo.id} className="kr-chat-photo-tile" type="button" aria-label={`${copy.open}: ${photo.alt||copy.photo}`} aria-haspopup="dialog" onClick={event=>{opener.current=event.currentTarget;setSelected(index);}}><PhotoImage photo={photo} thumbnail language={language}/>{index===3&&grid.additional>0&&<span className="kr-chat-photo-more" aria-hidden="true">+{grid.additional}</span>}</button>)}
   {uploads.map(upload=>{
    const src=resolveChatPhotoSource(upload.src,origin),progress=Number.isFinite(upload.progress)?Math.min(100,Math.max(0,upload.progress)):null;
    return <div key={'upload:'+upload.id} className="kr-chat-photo-tile is-upload" role="group" aria-label={copy.upload}>{src&&<img src={src} alt={upload.alt||copy.photo} decoding="async" referrerPolicy="no-referrer"/>}<div className="kr-chat-upload-shade"><span className="kr-chat-photo-progress" role="progressbar" aria-label={copy.upload} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress??undefined}><svg viewBox="0 0 44 44" aria-hidden="true"><circle className="track" cx="22" cy="22" r="18"/><circle className="value" cx="22" cy="22" r="18" strokeDasharray={113.1} strokeDashoffset={progress===null?113.1:113.1*(1-progress/100)}/></svg>{progress!==null&&<span>{Math.round(progress)}%</span>}</span><button type="button" className="kr-chat-photo-action" aria-label={copy.cancel} title={copy.cancel} onClick={upload.onCancel}><X size={21} aria-hidden="true"/></button></div></div>;
   })}
  </div>
  <PhotosGallery photos={safe} open={selected!==null} initialIndex={selected??0} onClose={()=>setSelected(null)} language={language} owner={owner} onSaveHome={onSaveHome} restoreFocus={()=>opener.current?.focus()}/>
 </div>;
}

/** Real images only. The caller supplies authorized URLs and optional save behavior. */
export function PhotosGallery({photos,open,initialIndex=0,onClose,language='de',owner=false,onSaveHome,restoreFocus}:PhotosGalleryProps){
 const origin=pageOrigin(),safe=useMemo(()=>safeChatPhotos(photos,origin),[photos,origin]),copy=words[chatLocale(language)];
 const [index,setIndex]=useState(0),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null),restore=useRef(restoreFocus),gesture=useRef<{x:number;y:number}|null>(null);
 restore.current=restoreFocus;
 const validOpen=open&&safe.length>0,current=Math.min(Math.max(0,index),safe.length-1),photo=safe[current];
 useEffect(()=>{if(open){setIndex(Number.isSafeInteger(initialIndex)?Math.max(0,Math.min(initialIndex,safe.length-1)):0);setError('');}},[open,initialIndex,safe.length]);
 useEffect(()=>{
  const element=dialog.current;if(!element||!validOpen)return;
  const previous=document.activeElement as HTMLElement|null;
  if(!element.open)element.showModal();closeButton.current?.focus();
  return()=>{if(element.open)element.close();if(restore.current)restore.current();else if(previous?.isConnected)previous.focus();};
 },[validOpen]);
 function move(direction:number){if(safe.length>1){setIndex(value=>(value+direction+safe.length)%safe.length);setError('');}}
 async function save(){if(!owner||!onSaveHome||!photo||saving)return;setSaving(true);setError('');try{await onSaveHome(photo);}catch{setError(copy.saveError);}finally{setSaving(false);}}
 if(!safe.length)return null;
 return <dialog ref={dialog} className="kr-chat-photo-gallery" aria-label={copy.photo} onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>{if(event.key==='ArrowLeft'){event.preventDefault();move(-1);}if(event.key==='ArrowRight'){event.preventDefault();move(1);}}}>
  <header><span aria-live="polite">{current+1} / {safe.length}</span><button ref={closeButton} type="button" className="kr-chat-photo-action" aria-label={copy.close} title={copy.close} onClick={onClose}><X size={23} aria-hidden="true"/></button></header>
  <div className="kr-chat-photo-stage" onPointerDown={event=>{if(event.pointerType==='touch'&&event.isPrimary)gesture.current={x:event.clientX,y:event.clientY};}} onPointerCancel={()=>{gesture.current=null;}} onPointerUp={event=>{const start=gesture.current;gesture.current=null;if(start&&Math.abs(event.clientX-start.x)>40&&Math.abs(event.clientY-start.y)<60)move(event.clientX>start.x?-1:1);}}>
   {photo&&<PhotoImage key={photo.id} photo={photo} language={language}/>}
   {safe.length>1&&<><button type="button" className="kr-chat-photo-action gallery-previous" aria-label={copy.previous} title={copy.previous} onClick={()=>move(-1)}><ChevronLeft size={28} aria-hidden="true"/></button><button type="button" className="kr-chat-photo-action gallery-next" aria-label={copy.next} title={copy.next} onClick={()=>move(1)}><ChevronRight size={28} aria-hidden="true"/></button></>}
  </div>
  {owner&&photo&&<footer><a className="kr-chat-photo-action with-label" href={photo.src} download><Download size={18} aria-hidden="true"/><span>{copy.download}</span></a>{onSaveHome&&<button type="button" className="kr-chat-photo-action with-label" disabled={saving} onClick={()=>void save()}><Home size={18} aria-hidden="true"/><span>{saving?copy.saving:copy.save}</span></button>}{error&&<p role="alert">{error}</p>}</footer>}
 </dialog>;
}
