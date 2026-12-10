// =========================================================================
// 1. VALORES PADRÃO PRÉ-DEFINIDOS (GARANTE QUE O PAINEL NUNCA ABRA VAZIO)
// =========================================================================
const CONFIG_PADRAO = {
  titulo: "Produtos Artesanais Direto da Fazenda",
  subtitulo: "Qualidade garantida, produção selecionada e entrega rápida.",
  promoAtiva: true,
  precoNormal: "89,90",
  precoPromo: "64,90",
  textoPromo: "Oferta da Semana: Frete grátis nas compras acima de R$ 150,00!",
  whatsapp: "5531999999999"
};

const AVALIACOES_PADRAO = [
  { nome: "Marcos Antônio", estrelas: 5, comentario: "Produto excelente, chegou bem embalado e dentro do prazo." },
  { nome: "Fernanda Lima", estrelas: 2, comentario: "O produto é bom, mas a transportadora atrasou 1 dia na entrega." }
];

let configAtualSalva = { ...CONFIG_PADRAO };
let avaliacoesSalvas = [...AVALIACOES_PADRAO];
let temAlteracoesNaoSalvas = false;

// =========================================================================
// 2. INICIALIZAÇÃO E CARREGAMENTO DOS DADOS
// =========================================================================
document.addEventListener("DOMContentLoaded", async () => {
  await carregarDadosDoBanco();
  atualizarVitrineDoSite();
  preencherFormularioConfig(configAtualSalva);

  // Monitora qualquer alteração feita nos inputs da aba de configurações
  const inputs = document.querySelectorAll("#form-config input, #form-config textarea, #form-config select");
  inputs.forEach((el) => {
    el.addEventListener("input", () => { temAlteracoesNaoSalvas = true; });
    el.addEventListener("change", () => { temAlteracoesNaoSalvas = true; });
  });
});

// Protege contra fechamento acidental da guia do navegador ou F5 sem salvar
window.addEventListener("beforeunload", (e) => {
  if (temAlteracoesNaoSalvas) {
    e.preventDefault();
    e.returnValue = "";
  }
});

async function carregarDadosDoBanco() {
  try {
    // --- QUANDO CONECTAR SEU FIREBASE FIRESTORE, DESCOMENTE AQUI: ---
    // const docSnap = await getDoc(doc(db, "configuracoes", "geral"));
    // if (docSnap.exists()) {
    //   configAtualSalva = { ...CONFIG_PADRAO, ...docSnap.data() };
    // }

    const salvoLocal = localStorage.getItem("site_config_salva");
    if (salvoLocal) {
      configAtualSalva = { ...CONFIG_PADRAO, ...JSON.parse(salvoLocal) };
    }

    const avLocal = localStorage.getItem("site_avaliacoes_salvas");
    if (avLocal) {
      avaliacoesSalvas = JSON.parse(avLocal);
    }
  } catch (erro) {
    console.error("Erro ao carregar dados:", erro);
  }
}

// =========================================================================
// 3. ATUALIZAR A VITRINE DO SITE (PREÇOS, TEXTOS, WHATSAPP E ESTRELAS)
// =========================================================================
function atualizarVitrineDoSite() {
  document.getElementById("site-titulo").innerText = configAtualSalva.titulo;
  document.getElementById("site-subtitulo").innerText = configAtualSalva.subtitulo;

  const bannerPromo = document.getElementById("site-banner-promo");
  const elPrecoAntigo = document.getElementById("site-preco-antigo");
  const elPrecoAtual = document.getElementById("site-preco-atual");

  if (configAtualSalva.promoAtiva && configAtualSalva.precoPromo) {
    bannerPromo.innerText = configAtualSalva.textoPromo;
    bannerPromo.classList.remove("oculto");
    elPrecoAntigo.innerText = `De R$ ${configAtualSalva.precoNormal}`;
    elPrecoAntigo.classList.remove("oculto");
    elPrecoAtual.innerText = `Por R$ ${configAtualSalva.precoPromo}`;
  } else {
    bannerPromo.classList.add("oculto");
    elPrecoAntigo.classList.add("oculto");
    elPrecoAtual.innerText = `R$ ${configAtualSalva.precoNormal}`;
  }

  // Link direto do WhatsApp
  const btnWhats = document.getElementById("site-btn-whats");
  const msg = encodeURIComponent("Olá! Vim pelo site e gostaria de mais informações.");
  btnWhats.href = `https://wa.me/${configAtualSalva.whatsapp}?text=${msg}`;

  // Renderizar avaliações (1 a 5 estrelas)
  const containerAv = document.getElementById("lista-avaliacoes");
  containerAv.innerHTML = avaliacoesSalvas.map((av) => {
    const estrelasCheias = "★".repeat(av.estrelas);
    const estrelasVazias = "☆".repeat(5 - av.estrelas);
    return `
      <div class="card-avaliacao">
        <div class="card-avaliacao-topo">
          <strong>${av.nome}</strong>
          <span class="estrelas">${estrelasCheias}${estrelasVazias}</span>
        </div>
        <p class="card-avaliacao-texto">${av.comentario}</p>
      </div>
    `;
  }).join("");
}

// =========================================================================
// 4. PAINEL DE CONFIGURAÇÕES: PREENCHER, SALVAR E CONTROLE DE SAÍDA
// =========================================================================
function preencherFormularioConfig(dados) {
  document.getElementById("cfg-titulo").value = dados.titulo || "";
  document.getElementById("cfg-subtitulo").value = dados.subtitulo || "";
  document.getElementById("cfg-promo-ativa").checked = Boolean(dados.promoAtiva);
  document.getElementById("cfg-preco-normal").value = dados.precoNormal || "";
  document.getElementById("cfg-preco-promo").value = dados.precoPromo || "";
  document.getElementById("cfg-texto-promo").value = dados.textoPromo || "";
  document.getElementById("cfg-whatsapp").value = dados.whatsapp || "";

  document.getElementById("cfg-av-nome").value = "";
  document.getElementById("cfg-av-estrelas").value = "5";
  document.getElementById("cfg-av-texto").value = "";
}

async function salvarConfiguracoes() {
  const btnSalvar = document.getElementById("btn-salvar-config");
  btnSalvar.innerText = "Salvando...";

  const novosDados = {
    titulo: document.getElementById("cfg-titulo").value.trim(),
    subtitulo: document.getElementById("cfg-subtitulo").value.trim(),
    promoAtiva: document.getElementById("cfg-promo-ativa").checked,
    precoNormal: document.getElementById("cfg-preco-normal").value.trim(),
    precoPromo: document.getElementById("cfg-preco-promo").value.trim(),
    textoPromo: document.getElementById("cfg-texto-promo").value.trim(),
    whatsapp: document.getElementById("cfg-whatsapp").value.replace(/\D/g, "")
  };

  const avNome = document.getElementById("cfg-av-nome").value.trim();
  const avEstrelas = Number(document.getElementById("cfg-av-estrelas").value);
  const avTexto = document.getElementById("cfg-av-texto").value.trim();

  try {
    // --- QUANDO CONECTAR SEU FIREBASE FIRESTORE, DESCOMENTE AQUI: ---
    // await setDoc(doc(db, "configuracoes", "geral"), novosDados, { merge: true });

    localStorage.setItem("site_config_salva", JSON.stringify(novosDados));
    configAtualSalva = { ...novosDados };

    if (avNome && avTexto) {
      const novaAv = { nome: avNome, estrelas: avEstrelas, comentario: avTexto, criadoEm: Date.now() };
      // await addDoc(collection(db, "avaliacoes"), novaAv);

      avaliacoesSalvas.unshift(novaAv);
      localStorage.setItem("site_avaliacoes_salvas", JSON.stringify(avaliacoesSalvas));

      document.getElementById("cfg-av-nome").value = "";
      document.getElementById("cfg-av-texto").value = "";
    }

    temAlteracoesNaoSalvas = false;
    atualizarVitrineDoSite();

    btnSalvar.innerText = "✓ Salvo!";
    btnSalvar.style.backgroundColor = "#16a34a";

    setTimeout(() => {
      btnSalvar.innerText = "Salvar Alterações";
      btnSalvar.style.backgroundColor = "";
    }, 2000);

    return true;
  } catch (erro) {
    alert("Erro ao salvar configurações: " + erro.message);
    btnSalvar.innerText = "Salvar Alterações";
    return false;
  }
}

// Navegação entre abas
function abrirTela(destino) {
  if (destino === "site" && !document.getElementById("tela-config").classList.contains("oculto")) {
    tentarSairConfiguracoes();
    return;
  }

  document.getElementById("tela-site").classList.toggle("oculto", destino !== "site");
  document.getElementById("tela-config").classList.toggle("oculto", destino !== "config");
  document.getElementById("nav-site").classList.toggle("ativo", destino === "site");
  document.getElementById("nav-config").classList.toggle("ativo", destino === "config");
}

function tentarSairConfiguracoes() {
  if (!temAlteracoesNaoSalvas) {
    fecharConfiguracoesDireto();
    return;
  }
  document.getElementById("modal-saida").classList.remove("oculto");
}

async function acaoSalvarESair() {
  fecharModalSaida();
  const ok = await salvarConfiguracoes();
  if (ok) {
    setTimeout(() => fecharConfiguracoesDireto(), 500);
  }
}

function acaoDescartarESair() {
  preencherFormularioConfig(configAtualSalva);
  temAlteracoesNaoSalvas = false;
  fecharModalSaida();
  fecharConfiguracoesDireto();
}

function fecharModalSaida() {
  document.getElementById("modal-saida").classList.add("oculto");
}

function fecharConfiguracoesDireto() {
  document.getElementById("tela-config").classList.add("oculto");
  document.getElementById("tela-site").classList.remove("oculto");
  document.getElementById("nav-config").classList.remove("ativo");
  document.getElementById("nav-site").classList.add("ativo");
}

// =========================================================================
// 5. TESTE GRÁTIS DE 7 DIAS (SEM CHAVE + VALIDAÇÃO REAL DE CPF)
// =========================================================================
async function processarTesteGratis(event) {
  event.preventDefault();

  const nome = document.getElementById("trial-nome").value.trim();
  const email = document.getElementById("trial-email").value.trim().toLowerCase();
  const cpfLimpo = document.getElementById("trial-cpf").value.replace(/\D/g, "");

  // 1. Valida se o CPF é matematicamente verdadeiro
  if (!validarCPFReal(cpfLimpo)) {
    alert("Por favor, digite um número de CPF válido.");
    return;
  }

  // 2. Trava silenciosa por aparelho
  if (localStorage.getItem("trial_aparelho_usado") === "1") {
    alert("Não foi possível liberar o acesso gratuito para este cadastro. Entre em contato com nosso suporte.");
    return;
  }

  // 3. Trava silenciosa no banco de dados (consulta a lista secreta de CPFs)
  const cpfsBancoLocal = JSON.parse(localStorage.getItem("cpfs_utilizados_db") || "[]");
  let cpfJaUsado = cpfsBancoLocal.includes(cpfLimpo);

  // --- QUANDO CONECTAR SEU FIREBASE FIRESTORE, USE ISTO: ---
  // const docCpf = await getDoc(doc(db, "cpfs_utilizados", cpfLimpo));
  // if (docCpf.exists()) cpfJaUsado = true;

  if (cpfJaUsado) {
    alert("Não foi possível liberar o acesso gratuito para este cadastro. Entre em contato com nosso suporte.");
    return;
  }

  // 4. Libera os 7 dias imediatamente sem exigir chave
  const seteDiasMs = 7 * 24 * 60 * 60 * 1000;
  const novoUsuarioTrial = {
    nome,
    email,
    plano: "trial",
    inicio: Date.now(),
    expiraEm: Date.now() + seteDiasMs
  };

  // --- SALVAR NO FIREBASE FIRESTORE: ---
  // await setDoc(doc(db, "usuarios", email), novoUsuarioTrial);
  // await setDoc(doc(db, "cpfs_utilizados", cpfLimpo), { usadoEm: Date.now() });

  localStorage.setItem("trial_aparelho_usado", "1");
  cpfsBancoLocal.push(cpfLimpo);
  localStorage.setItem("cpfs_utilizados_db", JSON.stringify(cpfsBancoLocal));

  alert(`Bem-vindo, ${nome}! Seu teste grátis de 7 dias foi liberado com sucesso.`);
  document.getElementById("form-trial").reset();
}

// =========================================================================
// 6. MÁSCARAS DE DIGITAÇÃO E CÁLCULO OFICIAL DE CPF
// =========================================================================
function mascaraCPF(campo) {
  let v = campo.value.replace(/\D/g, "");
  v = v.replace(/(\d{3})(\d)/, "$1.$2");
  v = v.replace(/(\d{3})(\d)/, "$1.$2");
  v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  campo.value = v;
}

function mascaraMoeda(campo) {
  let v = campo.value.replace(/\D/g, "");
  if (!v) { campo.value = ""; return; }
  v = (Number(v) / 100).toFixed(2).replace(".", ",");
  campo.value = v;
}

function validarCPFReal(cpf) {
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf.charAt(i)) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf.charAt(9))) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf.charAt(i)) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  return resto === parseInt(cpf.charAt(10));
}
