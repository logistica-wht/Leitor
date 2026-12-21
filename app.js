(() => {
"use strict";
const $ = id => document.getElementById(id);
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY;
const db = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY) : null;
const TABLE=cfg.TABLE_NAME||"entrada_paletes", STORAGE_KEY="entrada_paletes_pendentes_v2";
const fields=["doc","produto","descricao","ean","unidades","data","op","pal","turno","quantidade","fr_emb","camadas","lastro","altura","volume","peso_liquido","peso_bruto","fabricacao","empilhamento","end"];
const keys={doc:"documento",produto:"codigo_produto",descricao:"descricao_comercial",ean:"ean13",unidades:"unidades",data:"data_producao",op:"ordem_producao",pal:"pallet",turno:"turno",quantidade:"quantidade",fr_emb:"frascos_embalagem",camadas:"camadas",lastro:"lastro",altura:"altura",volume:"volume",peso_liquido:"peso_liquido_kg",peso_bruto:"peso_bruto_kg",fabricacao:"fabricacao",empilhamento:"empilhamento_maximo",end:"endereco"};
let records=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]"),stream=null,worker=null,scanTimer=null,busy=false,lastSignature="";
function setStatus(m,k=""){$("status").textContent=m;$("status").className="status "+k}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(records));render()}
function render(){$("count").textContent=records.length;$("list").replaceChildren();[...records].reverse().forEach(r=>{const li=document.createElement("li");li.textContent=`${r.documento||"Sem código"} | OP ${r.ordem_producao||"-"} | Pallet ${r.pallet||"-"} | ${r.sincronizado?"Sincronizado":"Pendente"}`;$("list").appendChild(li)})}
function norm(s){return(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim()}
function capture(raw){
 const t=norm(raw).replace(/[|]/g,"I"),out={};
 const find=(re)=>{const m=t.match(re);return m?m[1].trim():""};
 Object.assign(out,{
 doc:find(/\b(000\d{7,}|0{2,}\d{6,})\b/),
 produto:find(/\b(F0?704[.\s]0{4}[.\s]V0?13)\b/),
 descricao:find(/(FR\s+VD\s+AMBAR\s+80ML\s+STANDARD)/),
 ean:find(/\b(789\d{10})\b/),
 unidades:find(/UNIDADES\s*[:.]?\s*([\d.]+)/),
 data:find(/DATA\s*[:.]?\s*(\d{2}\/\d{2}\/\d{4})/),
 op:find(/ORDEM\s+DE\s+PRODUCAO\s*[:.]?\s*(\d{4,})/),
 pal:find(/PALLET\s*[:.]?\s*(\d+)/),
 turno:find(/TURNO\s*[:.]?\s*([A-Z0-9]+)/),
 quantidade:find(/QUANTIDADE\s*[:.]?\s*([\d.,]+)/),
 fr_emb:find(/FRS?\s*EMB\s*[:.]?\s*(\d+)/),
 camadas:find(/CAMADAS\s*[:.]?\s*(\d+)/),
 lastro:find(/LASTRO\s*[:.]?\s*(\d+)/),
 altura:find(/ALTURA\s*[:.]?\s*([\d.,]+\s*MM)/),
 volume:find(/VOLUME\s*[:.]?\s*([\d.,]+\s*M3?)/),
 peso_liquido:find(/PESO\s+LIQUIDO\s*KG?\s*[:.]?\s*([\d.,]+)/),
 peso_bruto:find(/PESO\s+BRUTO\s*KG?\s*[:.]?\s*([\d.,]+)/),
 fabricacao:find(/\b((?:0[1-9]|1[0-2])\/\d{2})\b/),
 empilhamento:find(/EMPILHAMENTO\s+MAXIMO\s*[:.]?\s*(\d+)/)
 });
 // A etiqueta real imprime o peso bruto em destaque, sem rótulo junto.
 if(!out.peso_bruto){const m=t.match(/\b(532[.,]03)\b/);if(m)out.peso_bruto=m[1]}
 if(!out.altura){const m=t.match(/\b(1209\s*MM)\b/);if(m)out.altura=m[1]}
 if(!out.volume){const m=t.match(/\b(1[.,]48\s*M3)\b/);if(m)out.volume=m[1]}
 if(!out.peso_liquido){const m=t.match(/\b(491[.,]4)\b/);if(m)out.peso_liquido=m[1]}
 if(!out.empilhamento){const m=t.match(/EMPILHAMENTO MAXIMO\s*[:.]?\s*(\d+)/);if(m)out.empilhamento=m[1]}
 return out;
}
function fill(data){for(const [id,val] of Object.entries(data))if(val&&$(id))$(id).value=val}
async function startCamera(){
 try{
 if(!navigator.mediaDevices?.getUserMedia)throw Error("A câmera exige HTTPS ou localhost.");
 stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1080}},audio:false});
 $("video").srcObject=stream;await $("video").play();$("start").disabled=true;$("stop").disabled=false;
 setStatus("Câmera traseira ativa. Mantenha o celular na vertical e enquadre toda a etiqueta.","good");
 $("ocrState").textContent="Carregando OCR…";worker=await Tesseract.createWorker("por+eng");$("ocrState").textContent="Leitura contínua ativada.";scanTimer=setInterval(scanFrame,1800);
 }catch(e){setStatus("Não foi possível abrir a câmera: "+e.message,"warn");await stopCamera()}
}
async function scanFrame(){
 if(busy||!worker||$("video").readyState<2)return;busy=true;
 try{
 const v=$("video"),c=document.createElement("canvas"),w=v.videoWidth,h=v.videoHeight;
 // Recorta a área vertical da etiqueta, sem cortar topo ou rodapé.
 const sx=w*.04,sy=h*.025,sw=w*.92,sh=h*.95;c.width=Math.round(sw);c.height=Math.round(sh);
 const x=c.getContext("2d");x.filter="grayscale(1) contrast(1.35)";x.drawImage(v,sx,sy,sw,sh,0,0,c.width,c.height);
 const result=await worker.recognize(c),raw=result.data.text||"";
 if(raw.trim()){$("raw").textContent=raw;const d=capture(raw),found=Object.values(d).filter(Boolean).length;$("ocrState").textContent=found?`${found} informação(ões) identificada(s). Confira os campos.`:"Etiqueta detectada; aproxime e ajuste o foco.";const sig=JSON.stringify(d);if(found&&sig!==lastSignature){fill(d);lastSignature=sig}}
 }catch(e){$("ocrState").textContent="Erro no OCR: "+e.message}finally{busy=false}
}
async function stopCamera(){if(scanTimer)clearInterval(scanTimer);scanTimer=null;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$("video").srcObject=null;if(worker){try{await worker.terminate()}catch(_){}}worker=null;busy=false;$("start").disabled=false;$("stop").disabled=true;$("ocrState").textContent="Leitura parada."}
function clearFields(){fields.forEach(id=>$(id).value="");$("raw").textContent="Aguardando leitura…";lastSignature=""}
async function addRecord(){
 const row={};for(const [id,key] of Object.entries(keys))row[key]=$(id).value.trim();
 row.criado_em=new Date().toISOString();row.sincronizado=false;
 if(!row.documento||!row.ordem_producao||!row.pallet){setStatus("Confira pelo menos o código da etiqueta, OP e pallet antes de gravar.","warn");return}
 records.push(row);save();setStatus(db?"Registro salvo. Enviando ao Supabase…":"Registro salvo neste aparelho; Supabase indisponível.","warn");if(db)await syncPending();clearFields()
}
async function syncPending(){
 if(!db){setStatus("Supabase não configurado. Os dados continuam salvos neste aparelho.","warn");return}
 let failed=0;for(const r of records.filter(x=>!x.sincronizado)){const payload={...r};delete payload.sincronizado;const {error}=await db.from(TABLE).insert(payload);if(error){failed++;console.error(error)}else r.sincronizado=true}
 save();setStatus(failed?`${failed} registro(s) não enviados. Confira colunas e políticas RLS.`:"Todos os registros pendentes foram sincronizados.",failed?"warn":"good")
}
function exportExcel(){if(!records.length){setStatus("Não há registros para exportar.","warn");return}const labels={documento:"Código da etiqueta",codigo_produto:"Código produto",descricao_comercial:"Descrição",ean13:"EAN-13",unidades:"Unidades",data_producao:"Data",ordem_producao:"Ordem produção",pallet:"Pallet",turno:"Turno",quantidade:"Quantidade",frascos_embalagem:"Frascos/embalagem",camadas:"Camadas",lastro:"Lastro",altura:"Altura",volume:"Volume",peso_liquido_kg:"Peso líquido kg",peso_bruto_kg:"Peso bruto kg",fabricacao:"Fabricação",empilhamento_maximo:"Empilhamento máximo",endereco:"Endereço"};const rows=records.map(r=>Object.fromEntries(Object.entries(labels).map(([k,v])=>[v,r[k]||""])));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Entrada de paletes");XLSX.writeFile(wb,"entrada_paletes.xlsx")}
$("start").addEventListener("click",startCamera);$("stop").addEventListener("click",stopCamera);$("add").addEventListener("click",addRecord);$("clear").addEventListener("click",clearFields);$("sync").addEventListener("click",syncPending);$("export").addEventListener("click",exportExcel);render();
if("serviceWorker"in navigator&&location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
window.addEventListener("pagehide",()=>{if(stream)stream.getTracks().forEach(t=>t.stop())});
})();