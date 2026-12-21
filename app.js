(() => {
"use strict";
const $ = id => document.getElementById(id);
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.startsWith("COLE_AQUI")
  && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.startsWith("COLE_AQUI");
const db = configured && window.supabase
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;
const TABLE = cfg.TABLE_NAME || "entrada_paletes";
const STORAGE_KEY = "entrada_paletes_pendentes_v1";
let records = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
let stream = null, worker = null, scanTimer = null, busy = false, lastSignature = "";

function setStatus(message, kind="") {
  $("status").textContent = message;
  $("status").className = "status " + kind;
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  render();
}
function render() {
  $("count").textContent = records.length;
  $("list").replaceChildren();
  [...records].reverse().forEach(r => {
    const li = document.createElement("li");
    li.textContent = `${r.documento} | OP ${r.ordem_producao} | Pallet ${r.pallet} | ${r.endereco} — ${r.sincronizado ? "Sincronizado" : "Pendente"}`;
    $("list").appendChild(li);
  });
}
function normalize(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toUpperCase().replace(/\s+/g," ").trim();
}
function extractFields(raw) {
  const text = normalize(raw).replace(/[|]/g,"I");
  const patterns = {
    documento: [/(?:DOCUMENTO|DOC|NOTA\s*FISCAL|NFE|NF)\s*[:#-]?\s*([A-Z0-9./-]{3,})/],
    ordem_producao: [/(?:ORDEM\s*(?:DE\s*)?PRODUCAO|ORDEM|O\.?\s*P\.?)\s*[:#-]?\s*([A-Z0-9./-]{2,})/],
    pallet: [/(?:N[ºO.]?\s*)?(?:PALLET|PALETE|PLT)\s*[:#-]?\s*([A-Z0-9./-]{1,})/],
    endereco: [/(?:ENDERECO|LOCALIZACAO|POSICAO|RUA)\s*[:#-]?\s*([A-Z0-9./-]{2,})/]
  };
  const out = {};
  for (const [key, list] of Object.entries(patterns)) {
    out[key] = "";
    for (const p of list) {
      const m = text.match(p);
      if (m && m[1]) { out[key] = m[1].trim(); break; }
    }
  }
  return out;
}
function fillFields(data) {
  for (const [key,id] of Object.entries({documento:"doc",ordem_producao:"op",pallet:"pal",endereco:"end"})) {
    if (data[key]) $(id).value = data[key];
  }
}
async function startCamera() {
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("A câmera exige HTTPS (GitHub Pages atende) ou localhost.");
    stream = await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false
    });
    $("video").srcObject = stream;
    await $("video").play();
    $("start").disabled = true; $("stop").disabled = false;
    setStatus("Câmera ativa. Centralize a etiqueta na moldura.", "good");
    $("ocrState").textContent = "Carregando reconhecimento de texto…";
    worker = await Tesseract.createWorker("por+eng");
    $("ocrState").textContent = "Leitura contínua ativada.";
    scanTimer = setInterval(scanFrame, 1600);
  } catch (e) {
    setStatus("Não foi possível abrir a câmera: " + e.message, "warn");
    await stopCamera();
  }
}
async function scanFrame() {
  if (busy || !worker || $("video").readyState < 2) return;
  busy = true;
  try {
    const v=$("video"), c=document.createElement("canvas");
    const w=v.videoWidth,h=v.videoHeight;
    c.width=Math.round(w*.86); c.height=Math.round(h*.46);
    const ctx=c.getContext("2d");
    ctx.filter="grayscale(1) contrast(1.2)";
    ctx.drawImage(v,w*.07,h*.27,c.width,c.height,0,0,c.width,c.height);
    const result=await worker.recognize(c);
    const raw=result.data.text || "";
    if(raw.trim()) {
      $("raw").textContent=raw;
      const data=extractFields(raw);
      const signature=JSON.stringify(data);
      const found=Object.values(data).filter(Boolean).length;
      $("ocrState").textContent=found
        ? `${found} campo(s) identificado(s). Confira os dados abaixo.`
        : "Texto detectado, mas os rótulos dos campos não foram reconhecidos. Confira o texto acima.";
      if(found && signature!==lastSignature) { fillFields(data); lastSignature=signature; }
    }
  } catch(e) {
    $("ocrState").textContent="Erro na leitura: "+e.message;
  } finally { busy=false; }
}
async function stopCamera() {
  if(scanTimer) clearInterval(scanTimer);
  scanTimer=null;
  if(stream) stream.getTracks().forEach(t=>t.stop());
  stream=null; $("video").srcObject=null;
  if(worker) { try { await worker.terminate(); } catch(_){} }
  worker=null; busy=false;
  $("start").disabled=false; $("stop").disabled=true;
  $("ocrState").textContent="Leitura parada.";
}
function clearFields() {
  ["doc","op","pal","end"].forEach(id=>$(id).value="");
  $("raw").textContent="Aguardando leitura…";
  lastSignature="";
}
async function addRecord() {
  const row={
    documento:$("doc").value.trim(),
    ordem_producao:$("op").value.trim(),
    pallet:$("pal").value.trim(),
    endereco:$("end").value.trim(),
    criado_em:new Date().toISOString(),
    sincronizado:false
  };
  if(Object.values({d:row.documento,o:row.ordem_producao,p:row.pallet,e:row.endereco}).some(v=>!v)) {
    setStatus("Preencha e confira os quatro campos antes de incluir.","warn"); return;
  }
  records.push(row); save();
  setStatus(db ? "Registro salvo neste aparelho. Enviando ao Supabase…" :
    "Registro salvo neste aparelho. Configure o Supabase para sincronizar com a nuvem.","warn");
  if(db) await syncPending();
  clearFields();
}
async function syncPending() {
  if(!db) {
    setStatus("Supabase não configurado. Os registros continuam salvos neste aparelho e podem ser exportados para Excel.","warn");
    return;
  }
  let failed=0;
  for(const r of records.filter(x=>!x.sincronizado)) {
    const payload={
      documento:r.documento,ordem_producao:r.ordem_producao,
      pallet:r.pallet,endereco:r.endereco,criado_em:r.criado_em
    };
    const {error}=await db.from(TABLE).insert(payload);
    if(error) { failed++; console.error("Supabase:",error); }
    else r.sincronizado=true;
  }
  save();
  setStatus(failed ? `${failed} registro(s) não foram enviados. Verifique a tabela e as políticas RLS.` :
    "Todos os registros pendentes foram sincronizados com o Supabase.",failed?"warn":"good");
}
function exportExcel() {
  if(!records.length) { setStatus("Não há registros para exportar.","warn"); return; }
  const rows=records.map(r=>({
    "Número do documento":r.documento,"Ordem de produção":r.ordem_producao,
    "Nº do pallet":r.pallet,"Endereço do palete":r.endereco,
    "Data/hora":new Date(r.criado_em).toLocaleString("pt-BR"),
    "Sincronizado":r.sincronizado?"Sim":"Não"
  }));
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Entrada de paletes");
  XLSX.writeFile(wb,"entrada_paletes.xlsx");
}
$("start").addEventListener("click",startCamera);
$("stop").addEventListener("click",stopCamera);
$("add").addEventListener("click",addRecord);
$("clear").addEventListener("click",clearFields);
$("sync").addEventListener("click",syncPending);
$("export").addEventListener("click",exportExcel);
render();
if("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
}
window.addEventListener("pagehide",()=>{if(stream)stream.getTracks().forEach(t=>t.stop());});
})();