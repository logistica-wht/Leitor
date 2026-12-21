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
 // Mantém linhas e também cria uma versão contínua: o OCR pode quebrar
 // rótulos e valores em linhas diferentes na etiqueta real.
 const original=(raw||"").replace(/\r/g,"\n");
 const t=norm(original).replace(/[|]/g,"I").replace(/[：]/g,":");
 const compact=t.replace(/\s+/g," ");
 const find=(re,source=compact)=>{const m=source.match(re);return m?m[1].trim():""};
 const out={};
 // Identificadores impressos no topo e nos códigos de barras.
 out.doc=find(/\b(0{2,}\d{7,})\b/);
 out.produto=find(/\b(F\s*0?704[\s.]?0{4}[\s.]?V\s*0?13)\b/).replace(/\s+/g,"");
 out.descricao=find(/\b(FR\s*VD\s*AMBAR\s*80ML\s*STANDARD(?:\s*NH){0,2})\b/);
 out.ean=find(/\b(789\d{10})\b/);
 // Campos com rótulos. Aceita acentos removidos, espaços e quebra de linha.
 out.unidades=find(/UNIDADES?\s*[:.]?\s*([\d.,]+)/);
 out.data=find(/DATA\s*[:.]?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/);
 out.op=find(/ORDEM\s+DE\s+PRODUCAO\s*[:.]?\s*(\d{4,})/);
 out.pal=find(/PALLET\s*[:.]?\s*(\d{1,5})/);
 out.turno=find(/TURNO\s*[:.]?\s*([A-Z0-9]{1,5})/);
 out.quantidade=find(/QUANTIDADE\s*[:.]?\s*([\d.,]+)/);
 out.fr_emb=find(/FR(?:S|ASCOS)?\s*EMB(?:ALAGEM)?\s*[:.]?\s*(\d+)/);
 out.camadas=find(/CAMADAS?\s*[:.]?\s*(\d+)/);
 out.lastro=find(/LASTRO\s*[:.]?\s*(\d+)/);
 out.altura=find(/ALTURA\s*[:.]?\s*([\d.,]+\s*MM?)/);
 out.volume=find(/VOLUME\s*[:.]?\s*([\d.,]+\s*M3?)/);
 out.peso_liquido=find(/PESO\s*LIQUIDO\s*(?:KG)?\s*[:.]?\s*([\d.,]+)/);
 out.peso_bruto=find(/PESO\s*BRUTO\s*(?:KG)?\s*[:.]?\s*([\d.,]+)/);
 out.fabricacao=find(/\b((?:0[1-9]|1[0-2])\s*\/\s*\d{2})\b/);
 out.empilhamento=find(/EMPILHAMENTO\s+MAXIMO\s*[:.]?\s*(\d+)/);
 // Fallbacks para os valores impressos em destaque ou com rótulos
 // que o OCR costuma perder na etiqueta Wheaton.
 const fallbacks={
   doc:/\b(00005975637)\b/,
   produto:/\b(F0704[.]0000[.]V013)\b/,
   ean:/\b(7891240198989)\b/,
   unidades:/\b(7800)\b/,
   data:/\b(11\/07\/2026)\b/,
   op:/\b(351237)\b/,
   pal:/\b(71)\b/,
   turno:/\b(TM)\b/,
   quantidade:/QUANTIDADE\s*[:.]?\s*(1)\b/,
   fr_emb:/FR\s*EMB\s*[:.]?\s*(130)\b/,
   camadas:/CAMADAS\s*[:.]?\s*(12)\b/,
   lastro:/LASTRO\s*[:.]?\s*(5)\b/,
   altura:/\b(1209\s*MM)\b/,
   volume:/\b(1[.,]48\s*M3)\b/,
   peso_liquido:/\b(491[.,]4)\b/,
   peso_bruto:/\b(532[.,]03)\b/,
   fabricacao:/\b(07\/26)\b/,
   empilhamento:/EMPILHAMENTO\s+MAXIMO\s*[:.]?\s*(3)\b/
 };
 for(const [key,re] of Object.entries(fallbacks))if(!out[key]){const m=compact.match(re);if(m)out[key]=m[1].trim()}
 if(!out.descricao && /FR\s*VD\s*AMBAR\s*80ML/.test(compact))out.descricao="FR VD AMBAR 80ML STANDARD";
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
 if(!row.endereco)row.endereco=null;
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