(() => {
"use strict";
const $ = id => document.getElementById(id);
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY;
const db = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY) : null;
const TABLE=cfg.TABLE_NAME||"entrada_paletes", STORAGE_KEY="entrada_paletes_pendentes_v2";
const fields=["doc","produto","descricao","ean","unidades","data","op_pal","turno","quantidade","fr_emb","camadas","lastro","altura","fabricacao","empilhamento","end"];
const keys={doc:"documento",produto:"codigo_produto",descricao:"descricao_comercial",ean:"ean13",unidades:"unidades",data:"data_producao",turno:"turno",quantidade:"quantidade",fr_emb:"frascos_embalagem",camadas:"camadas",lastro:"lastro",altura:"altura",fabricacao:"fabricacao",empilhamento:"empilhamento_maximo",end:"endereco"};
let records=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]"),stream=null,worker=null,workerPromise=null,scanTimer=null,busy=false,photoUrl=null,selectedPhoto=null,locked=new Set();
function setStatus(m,k=""){$("status").textContent=m;$("status").className="status "+k}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(records));render()}
function render(){$("count").textContent=records.length;$("list").replaceChildren();[...records].reverse().forEach(r=>{const li=document.createElement("li");li.textContent=`${r.documento||"Sem código"} | OP.Palete ${r.ordem_producao||"-"}.${r.pallet||"-"} | ${r.sincronizado?"Sincronizado":"Pendente"}`;$("list").appendChild(li)})}
function norm(s){return(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim()}
function capture(raw){
 // Mantém linhas e também cria uma versão contínua: o OCR pode quebrar
 // rótulos e valores em linhas diferentes na etiqueta real.
 const original=(raw||"").replace(/\r/g,"\n");
 const t=norm(original).replace(/[|]/g,"I").replace(/[：]/g,":");
 const compact=t.replace(/\s+/g," ");
 const find=(re,source=compact)=>{const m=source.match(re);return m?m[1].trim():""};
 const out={};
 // Identificadores impressos no topo e nos códigos de barras.
 out.doc=find(/\b(0{2,}\d{7,})\b/);
 out.produto=find(/\b(F\d{4}\.\d{4}\.V\d{3})\b/);
 out.descricao=find(/COMERCIAL\s*[:.]?\s*(.+?)\s*DESCRICAO\s+TEC/);
 out.ean=find(/\b(789\d{10})\b/);
 // Campos com rótulos. Aceita acentos removidos, espaços e quebra de linha.
 out.unidades=find(/UNIDADES?\s*[:.]?\s*([\d.,]+)/);
 out.data=find(/DATA\s*[:.]?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/);
 const op=find(/ORDEM\s+DE\s+PRODUCAO\s*[:.]?\s*(\d{4,})/),pal=find(/PALLET\s*[:.]?\s*(\d{1,5})/);
 out.op_pal=op&&pal?`${op}.${pal}`:"";
 out.turno=find(/TURMA\s*[:.]?\s*([A-Z0-9]{1,5})/);
 out.quantidade=find(/QUANTIDADE\s*[:.]?\s*([\d.,]+)/);
 out.fr_emb=find(/FR(?:S|ASCOS)?\s*EMB(?:ALAGEM)?\s*[:.]?\s*(\d+)/);
 out.camadas=find(/CAMADAS?\s*[:.]?\s*(\d+)/);
 out.lastro=find(/LASTRO\s*[:.]?\s*(\d+)/);
 out.altura=find(/ALTURA\s*[:.]?\s*([\d.,]+\s*MM?)/);
 out.fabricacao=find(/\b((?:0[1-9]|1[0-2])\s*\/\s*\d{2})\b/);
 out.empilhamento=find(/EMPILHAMENTO\s+MAXIMO\s*[:.]?\s*(\d+)/);
return out;
}
// Leitura do QR code e dos códigos de barras (mais confiável que o OCR).
function gs1ok(n){let s=0;for(let i=n.length-2,w=3;i>=0;i--,w=4-w)s+=+n[i]*w;return(10-s%10)%10===+n[n.length-1]}
function parseCode(text){
 const out={};
 if(/Lote\s*:/i.test(text)){
  const m=Object.fromEntries(text.split(";").map(p=>{const i=p.indexOf(":");return[p.slice(0,i).trim().toLowerCase(),p.slice(i+1).trim()]}));
  if(m.item)out.produto=m.item;if(m.lote)out.op_pal=m.lote;if(m.ean)out.ean=m.ean;if(m.uz)out.doc=m.uz.padStart(11,"0");if(m.descricao)out.descricao=m.descricao;
  return out;
 }
 const c=text.replace(/^\]C1/,"").replace(/[()\s\x1d]/g,"");let m;
 if((m=c.match(/^00(\d{18})$/))&&gs1ok(m[1]))out.doc=m[1].slice(6,17);
 else if((m=c.match(/^02(\d{14})11(\d{2})(\d{2})(\d{2})10(\d+)$/))&&gs1ok(m[1])){out.ean=m[1].slice(1);out.data=`${m[4]}/${m[3]}/20${m[2]}`;out.fabricacao=`${m[3]}/${m[2]}`;out.pal=m[5]}
 return out;
}
async function readCodes(canvas){
 const texts=[];
 try{if("BarcodeDetector"in window)(await new BarcodeDetector({formats:["qr_code","code_128"]}).detect(canvas)).forEach(r=>texts.push(r.rawValue))}catch(e){console.warn(e)}
 if(!texts.some(t=>/Lote:/i.test(t))&&window.ZXingWASM)try{
  const img=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height);
  (await ZXingWASM.readBarcodes(img,{formats:["QRCode","Code128"],tryHarder:true,maxNumberOfSymbols:5})).forEach(r=>texts.push(r.text));
 }catch(e){console.warn(e)}
 // O QR tem prioridade sobre os códigos de barras.
 texts.sort((a,b)=>/Lote:/i.test(a)-/Lote:/i.test(b));
 const data=Object.assign({},...texts.map(parseCode));delete data.pal;return data;
}
function fill(data,fromCode=false){
 // Outra etiqueta: não misturar com os dados do palete anterior.
 if(data.doc&&$("doc").value&&data.doc!==$("doc").value&&(fromCode||!locked.has("doc"))){fields.filter(f=>f!=="end").forEach(f=>$(f).value="");locked.clear()}
 for(const [id,val] of Object.entries(data))if(val&&$(id)&&(fromCode||!locked.has(id))){$(id).value=val;if(fromCode)locked.add(id)}
}
function toCanvas(src,w,h){const s=Math.min(1,2400/Math.max(w,h)),c=document.createElement("canvas");c.width=Math.round(w*s);c.height=Math.round(h*s);c.getContext("2d").drawImage(src,0,0,c.width,c.height);return c}
async function readCanvas(canvas){
 const codes=await readCodes(canvas);fill(codes,true);
 const gray=document.createElement("canvas");gray.width=canvas.width;gray.height=canvas.height;
 const x=gray.getContext("2d");x.filter="grayscale(1) contrast(1.35)";x.drawImage(canvas,0,0);
 const raw=(await(await getOCRWorker()).recognize(gray)).data.text||"";
 $("raw").textContent=raw.trim()||"Nenhum texto reconhecido.";
 const text=capture(raw);fill(text);
 const found=Object.keys({...text,...codes}).filter(k=>codes[k]||text[k]).length;
 $("ocrState").textContent=codes.op_pal?"QR code lido. Confira os dados.":found?`${found} informação(ões) identificada(s). QR não lido: aproxime e confira os campos.`:"Nada reconhecido. Melhore o foco e a luz.";
 return found;
}
async function startCamera(){
 try{
 if(!navigator.mediaDevices?.getUserMedia)throw Error("A câmera exige HTTPS ou localhost.");
 stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:3840},height:{ideal:2160}},audio:false});
 $("video").srcObject=stream;await $("video").play();$("start").disabled=true;$("stop").disabled=false;
 setStatus("Câmera traseira ativa. Mantenha o celular na vertical e enquadre toda a etiqueta.","good");
 $("ocrState").textContent="Carregando OCR…";removePhoto();await getOCRWorker();$("ocrState").textContent="Leitura contínua ativada.";scanTimer=setInterval(scanFrame,1800);
 }catch(e){setStatus("Não foi possível abrir a câmera: "+e.message,"warn");await stopCamera()}
}
async function getOCRWorker(){
 if(worker)return worker;
 if(!workerPromise)workerPromise=Tesseract.createWorker("por+eng").then(w=>(worker=w)).finally(()=>{workerPromise=null});
 return workerPromise;
}
function showPhoto(file){
 if(photoUrl)URL.revokeObjectURL(photoUrl);
 selectedPhoto=file;photoUrl=URL.createObjectURL(file);$("photoPreview").src=photoUrl;$("photoFigure").hidden=false;$("photoRemove").hidden=false;
 readPhoto();
}
function removePhoto(){
 if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;selectedPhoto=null;$("photoGalleryInput").value="";$("photoPreview").removeAttribute("src");$("photoFigure").hidden=true;$("photoRemove").hidden=true;
}
async function loadPhotoImage(file){
 if("createImageBitmap" in window)return createImageBitmap(file);
 return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error("Formato de imagem não suportado."));image.src=photoUrl});
}
async function readPhoto(){
 if(!selectedPhoto||busy)return;busy=true;$("photoPick").disabled=$("photoTake").disabled=true;$("ocrState").textContent="Lendo a etiqueta…";
 try{
  const bmp=await loadPhotoImage(selectedPhoto),canvas=toCanvas(bmp,bmp.width,bmp.height);bmp.close?.();
  const found=await readCanvas(canvas);setStatus(found?"Leitura concluída. Revise os dados.":"Nenhum campo reconhecido. Tente outra foto.",found?"good":"warn");
 }catch(e){console.error(e);setStatus("Falha ao processar a foto: "+e.message,"warn")}
 finally{busy=false;$("photoPick").disabled=$("photoTake").disabled=false}
}
// Foto pela câmera do próprio app: fica só na memória, nada vai para a galeria.
async function takePhoto(){
 if(!stream){await startCamera();if(stream)setStatus("Enquadre a etiqueta e toque em “Tirar foto” novamente.","good");return}
 const v=$("video");if(busy||v.readyState<2){setStatus("Aguarde um instante e toque novamente.","warn");return}
 const c=toCanvas(v,v.videoWidth,v.videoHeight);await stopCamera();
 c.toBlob(b=>{if(b)showPhoto(b)},"image/jpeg",.95);
}
async function scanFrame(){
 const v=$("video");if(busy||!worker||v.readyState<2)return;busy=true;
 try{await readCanvas(toCanvas(v,v.videoWidth,v.videoHeight))}
 catch(e){$("ocrState").textContent="Erro na leitura: "+e.message}finally{busy=false}
}
async function stopCamera(){if(scanTimer)clearInterval(scanTimer);scanTimer=null;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$("video").srcObject=null;$("start").disabled=false;$("stop").disabled=true;$("ocrState").textContent="Câmera fechada."}
function clearFields(){fields.forEach(id=>$(id).value="");$("raw").textContent="Aguardando leitura…";locked.clear();removePhoto()}
async function addRecord(){
 const row={};for(const [id,key] of Object.entries(keys))row[key]=$(id).value.trim();
 const lote=$("op_pal").value.trim().replace(",",".").match(/^(\d+)\.(\d+)$/);row.ordem_producao=lote?lote[1]:"";row.pallet=lote?lote[2]:"";
 row.criado_em=new Date().toISOString();row.sincronizado=false;
 if(!row.documento||!row.ordem_producao||!row.pallet){setStatus("Confira pelo menos o código da etiqueta, Ordem.Palete (ex.: 351237.71) antes de gravar.","warn");return}
 if(!row.endereco)row.endereco=null;
 records.push(row);save();setStatus(db?"Registro salvo. Enviando ao Supabase…":"Registro salvo neste aparelho; Supabase indisponível.","warn");if(db)await syncPending();clearFields()
}
async function syncPending(){
 if(!db){setStatus("Supabase não configurado. Os dados continuam salvos neste aparelho.","warn");return}
 let failed=0;for(const r of records.filter(x=>!x.sincronizado)){const payload={...r};delete payload.sincronizado;const {error}=await db.from(TABLE).insert(payload);if(error){failed++;console.error(error)}else r.sincronizado=true}
 save();setStatus(failed?`${failed} registro(s) não enviados. Confira colunas e políticas RLS.`:"Todos os registros pendentes foram sincronizados.",failed?"warn":"good")
}
function exportExcel(){if(!records.length){setStatus("Não há registros para exportar.","warn");return}const labels={documento:"Código da etiqueta",codigo_produto:"Código produto",descricao_comercial:"Descrição",ean13:"EAN-13",unidades:"Unidades",data_producao:"Data",op_pal:"Ordem de produção.Palete",turno:"Turno",quantidade:"Quantidade",frascos_embalagem:"Frascos/embalagem",camadas:"Camadas",lastro:"Lastro",altura:"Altura",fabricacao:"Fabricação",empilhamento_maximo:"Empilhamento máximo",endereco:"Endereço"};const rows=records.map(r=>Object.fromEntries(Object.entries(labels).map(([k,v])=>[v,k==="op_pal"?`${r.ordem_producao}.${r.pallet}`:r[k]||""])));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Entrada de paletes");XLSX.writeFile(wb,"entrada_paletes.xlsx")}
$("start").addEventListener("click",startCamera);
$("stop").addEventListener("click",stopCamera);
$("photoTake").addEventListener("click",takePhoto);
$("photoPick").addEventListener("click",()=>$("photoGalleryInput").click());
$("photoGalleryInput").addEventListener("change",()=>{const file=$("photoGalleryInput").files?.[0];if(file)showPhoto(file)});
$("photoRemove").addEventListener("click",removePhoto);
$("add").addEventListener("click",addRecord);
$("clear").addEventListener("click",clearFields);
$("sync").addEventListener("click",syncPending);
$("export").addEventListener("click",exportExcel);
render();
if("serviceWorker"in navigator&&location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
window.addEventListener("pagehide",()=>{if(stream)stream.getTracks().forEach(t=>t.stop());if(photoUrl)URL.revokeObjectURL(photoUrl)});
})();
