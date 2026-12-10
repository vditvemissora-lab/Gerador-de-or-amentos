import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ADMIN_EMAIL = "vditvemissora@gmail.com";
const DEVICE_TRIAL_FLAG_KEY = "orcamentos_device_trial_used_v1";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const PLAN_LABELS = {
  semanal: { name: "Plano Semanal", suffix: "/semana" },
  mensal: { name: "Plano Mensal", suffix: "/mês" },
  anual: { name: "Plano Anual", suffix: "/ano" },
  vitalicio: { name: "Plano Vitalício", suffix: " pagamento único" }
};

const DEFAULT_SITE_CONFIG = {
  title: "Orçamentos no balcão, controle de clientes e recibos em segundos.",
  subtitle: "Abandone o caderno e as contas na calculadora. Atenda vários clientes ao mesmo tempo pelo celular ou computador, aplique promoções com um clique e envie o pedido pronto no WhatsApp.",
  whatsapp: "5531999999999",
  promoActive: false,
  promoText: "Oferta Especial por Tempo Limitado • Garanta seu desconto antes que encerre!",
  bannerStart: "",
  bannerEnd: "",
  promoActiveSemanal: false,
  normalPriceSemanal: "19,90",
  promoPriceSemanal: "9,90",
  startSemanal: "",
  endSemanal: "",
  promoActiveMensal: false,
  normalPriceMensal: "49,90",
  promoPriceMensal: "29,90",
  startMensal: "",
  endMensal: "",
  promoActiveAnual: false,
  normalPriceAnual: "399,90",
  promoPriceAnual: "249,90",
  startAnual: "",
  endAnual: "",
  promoActiveVitalicio: false,
  normalPriceVitalicio: "799,90",
  promoPriceVitalicio: "499,90",
  startVitalicio: "",
  endVitalicio: ""
};

const firebaseConfig = {
  apiKey: "AIzaSyB9mD_j41PkVt7AiJw07jTI-gYScdTItlw",
  authDomain: "orcamentos-online-2e98e.firebaseapp.com",
  projectId: "orcamentos-online-2e98e",
  storageBucket: "orcamentos-online-2e98e.firebasestorage.app",
  messagingSenderId: "855035391412",
  appId: "1:855035391412:web:531035cf7032133ad216e1",
  measurementId: "G-RGC8RY8T9S"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ================= ESTADO GLOBAL =================
let authMode = "register";
let selectedPlan = "trial";
let currentStoreId = null;
let isAdminUser = false;
let savedSiteConfig = { ...DEFAULT_SITE_CONFIG };
let temAlteracoesNaoSalvas = false;
let pendingExitAction = null;

let allOrders = [];
let catalog = [];
let clientsDb = [];
let storeSettings = { name: "Minha Loja", doc: "", phone: "", address: "" };
let activeOrderId = null;
let attendantName = localStorage.getItem("attendant_name") || "Balcão";
let selectedAcIndex = -1;
let filteredSuggestions = [];
let currentReceiptText = "";

let unsubStoreDoc = null;
let unsubCatalog = null;
let unsubClients = null;
let unsubOrders = null;
let unsubAdminUsers = null;

// ================= UTILITÁRIOS =================
function formatBRL(value) {
  return (Number(value) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

function showLoginError(msg) {
  const errorBox = document.getElementById("loginErrorBox");
  errorBox.style.display = "block";
  errorBox.textContent = msg;
}

function cleanDigits(str) {
  return (str || "").replace(/\D/g, "");
}

function formatCpf(digits) {
  const d = cleanDigits(digits).slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function isValidCPF(cpfInput) {
  const cpf = cleanDigits(cpfInput);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(cpf.charAt(i), 10) * (10 - i);
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(cpf.charAt(9), 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(cpf.charAt(i), 10) * (11 - i);
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  return rev === parseInt(cpf.charAt(10), 10);
}

function renderStarsVisual(rating) {
  const n = Math.min(5, Math.max(1, parseInt(rating, 10) || 5));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

// ================= MOTOR DE AGENDA E CHAVE MANUAL DE PROMOÇÕES =================
function evaluatePromoState(manualFlag, startStr, endStr, nowMs = Date.now()) {
  if (manualFlag) {
    return { active: true, statusLabel: "Ativa (Chave Manual ON)", cssClass: "active-now" };
  }

  const startMs = startStr ? new Date(startStr).getTime() : null;
  const endMs = endStr ? new Date(endStr).getTime() : null;

  if (startMs && !isNaN(startMs) && endMs && !isNaN(endMs)) {
    if (nowMs >= startMs && nowMs <= endMs) {
      return { active: true, statusLabel: "Ativa (Agenda em andamento)", cssClass: "active-now" };
    }
    if (nowMs < startMs) {
      return { active: false, statusLabel: `Agendada (${new Date(startMs).toLocaleString("pt-BR")})`, cssClass: "scheduled-future" };
    }
    return { active: false, statusLabel: "Agenda encerrada", cssClass: "" };
  }

  if (startMs && !isNaN(startMs) && !endMs) {
    if (nowMs >= startMs) {
      return { active: true, statusLabel: "Ativa (Iniciada pela agenda)", cssClass: "active-now" };
    }
    return { active: false, statusLabel: `Agendada (${new Date(startMs).toLocaleString("pt-BR")})`, cssClass: "scheduled-future" };
  }

  if (!startMs && endMs && !isNaN(endMs)) {
    if (nowMs <= endMs) {
      return { active: true, statusLabel: `Ativa até ${new Date(endMs).toLocaleString("pt-BR")}`, cssClass: "active-now" };
    }
    return { active: false, statusLabel: "Agenda encerrada", cssClass: "" };
  }

  return { active: false, statusLabel: "Desativada (Preço Normal)", cssClass: "" };
}

function populateAdminConfigInputs(cfg) {
  document.getElementById("cfgTitle").value = cfg.title ?? DEFAULT_SITE_CONFIG.title;
  document.getElementById("cfgSubtitle").value = cfg.subtitle ?? DEFAULT_SITE_CONFIG.subtitle;
  document.getElementById("cfgWhatsapp").value = cfg.whatsapp ?? DEFAULT_SITE_CONFIG.whatsapp;
  document.getElementById("cfgPromoActive").checked = Boolean(cfg.promoActive);
  document.getElementById("cfgPromoText").value = cfg.promoText ?? DEFAULT_SITE_CONFIG.promoText;
  document.getElementById("cfgBannerStart").value = cfg.bannerStart ?? "";
  document.getElementById("cfgBannerEnd").value = cfg.bannerEnd ?? "";

  ["Semanal", "Mensal", "Anual", "Vitalicio"].forEach(cap => {
    document.getElementById(`cfgPromoActive${cap}`).checked = Boolean(cfg[`promoActive${cap}`]);
    document.getElementById(`cfgNormalPrice${cap}`).value = cfg[`normalPrice${cap}`] ?? DEFAULT_SITE_CONFIG[`normalPrice${cap}`];
    document.getElementById(`cfgPromoPrice${cap}`).value = cfg[`promoPrice${cap}`] ?? DEFAULT_SITE_CONFIG[`promoPrice${cap}`];
    document.getElementById(`cfgStart${cap}`).value = cfg[`start${cap}`] ?? "";
    document.getElementById(`cfgEnd${cap}`).value = cfg[`end${cap}`] ?? "";
  });

  refreshAdminScheduleBadges(cfg);
  setDirtyState(false);
}

function refreshAdminScheduleBadges(cfg) {
  const nowMs = Date.now();
  const bannerState = evaluatePromoState(Boolean(cfg.promoActive), cfg.bannerStart, cfg.bannerEnd, nowMs);
  const bannerBadge = document.getElementById("statusBannerSchedule");
  if (bannerBadge) {
    bannerBadge.textContent = bannerState.statusLabel;
    bannerBadge.className = `schedule-status-pill ${bannerState.cssClass}`;
  }
  document.getElementById("adminPromoSwitchBox")?.classList.toggle("active", bannerState.active);

  ["semanal", "mensal", "anual", "vitalicio"].forEach(planKey => {
    const cap = planKey.charAt(0).toUpperCase() + planKey.slice(1);
    const st = evaluatePromoState(Boolean(cfg[`promoActive${cap}`]), cfg[`start${cap}`], cfg[`end${cap}`], nowMs);
    const el = document.getElementById(`statusPlanSchedule-${planKey}`);
    if (el) {
      el.textContent = st.statusLabel;
      el.className = `schedule-status-pill ${st.cssClass}`;
    }
  });
}

function setDirtyState(dirty) {
  temAlteracoesNaoSalvas = dirty;
  const badge = document.getElementById("dirtyStateBadge");
  if (!badge) return;
  if (dirty) {
    badge.textContent = "● Alterações não salvas";
    badge.classList.add("unsaved");
  } else {
    badge.textContent = "✓ Tudo salvo";
    badge.classList.remove("unsaved");
  }
}

function getPlanPricing(cfg, planKey) {
  const cap = planKey.charAt(0).toUpperCase() + planKey.slice(1);
  const normal = cfg[`normalPrice${cap}`] || DEFAULT_SITE_CONFIG[`normalPrice${cap}`];
  const promo = cfg[`promoPrice${cap}`] || DEFAULT_SITE_CONFIG[`promoPrice${cap}`];
  const state = evaluatePromoState(Boolean(cfg[`promoActive${cap}`]), cfg[`start${cap}`], cfg[`end${cap}`]);
  return { normal, promo, isPlanPromoActive: state.active };
}

function applySiteConfigToLanding(cfg) {
  document.getElementById("siteHeroTitle").textContent = cfg.title || DEFAULT_SITE_CONFIG.title;
  document.getElementById("siteHeroSubtitle").textContent = cfg.subtitle || DEFAULT_SITE_CONFIG.subtitle;

  const promoBanner = document.getElementById("sitePromoBanner");
  const promoTextEl = document.getElementById("sitePromoTextDisplay");
  const bannerState = evaluatePromoState(Boolean(cfg.promoActive), cfg.bannerStart, cfg.bannerEnd);

  if (bannerState.active) {
    promoBanner.classList.add("active");
    promoTextEl.textContent = cfg.promoText || DEFAULT_SITE_CONFIG.promoText;
  } else {
    promoBanner.classList.remove("active");
  }

  ["semanal", "mensal", "anual", "vitalicio"].forEach(planKey => {
    const cardEl = document.getElementById(`planCard-${planKey}`);
    const oldEl = document.getElementById(`oldPrice-${planKey}`);
    const activeEl = document.getElementById(`activePrice-${planKey}`);
    const badgeEl = cardEl?.querySelector(".promo-badge-plan");
    const { normal, promo, isPlanPromoActive } = getPlanPricing(cfg, planKey);
    const suffix = PLAN_LABELS[planKey].suffix;

    if (!cardEl || !oldEl || !activeEl) return;

    if (isPlanPromoActive) {
      oldEl.style.display = "block";
      oldEl.textContent = `De R$ ${normal}`;
      activeEl.innerHTML = `R$ ${promo}<span style="font-size: 0.74rem; font-weight: 500;">${suffix}</span>`;
      if (badgeEl) badgeEl.style.display = "inline-block";
      cardEl.classList.add("has-promo");
    } else {
      oldEl.style.display = "none";
      activeEl.innerHTML = `R$ ${normal}<span style="font-size: 0.74rem; font-weight: 500;">${suffix}</span>`;
      if (badgeEl) badgeEl.style.display = "none";
      cardEl.classList.remove("has-promo");
    }
  });
}

async function saveAdminConfig() {
  if (!isAdminUser) return false;
  const newCfg = {
    title: document.getElementById("cfgTitle").value.trim() || DEFAULT_SITE_CONFIG.title,
    subtitle: document.getElementById("cfgSubtitle").value.trim() || DEFAULT_SITE_CONFIG.subtitle,
    whatsapp: cleanDigits(document.getElementById("cfgWhatsapp").value) || DEFAULT_SITE_CONFIG.whatsapp,
    promoActive: document.getElementById("cfgPromoActive").checked,
    promoText: document.getElementById("cfgPromoText").value.trim() || DEFAULT_SITE_CONFIG.promoText,
    bannerStart: document.getElementById("cfgBannerStart").value || "",
    bannerEnd: document.getElementById("cfgBannerEnd").value || "",

    promoActiveSemanal: document.getElementById("cfgPromoActiveSemanal").checked,
    normalPriceSemanal: document.getElementById("cfgNormalPriceSemanal").value.trim() || DEFAULT_SITE_CONFIG.normalPriceSemanal,
    promoPriceSemanal: document.getElementById("cfgPromoPriceSemanal").value.trim() || DEFAULT_SITE_CONFIG.promoPriceSemanal,
    startSemanal: document.getElementById("cfgStartSemanal").value || "",
    endSemanal: document.getElementById("cfgEndSemanal").value || "",

    promoActiveMensal: document.getElementById("cfgPromoActiveMensal").checked,
    normalPriceMensal: document.getElementById("cfgNormalPriceMensal").value.trim() || DEFAULT_SITE_CONFIG.normalPriceMensal,
    promoPriceMensal: document.getElementById("cfgPromoPriceMensal").value.trim() || DEFAULT_SITE_CONFIG.promoPriceMensal,
    startMensal: document.getElementById("cfgStartMensal").value || "",
    endMensal: document.getElementById("cfgEndMensal").value || "",

    promoActiveAnual: document.getElementById("cfgPromoActiveAnual").checked,
    normalPriceAnual: document.getElementById("cfgNormalPriceAnual").value.trim() || DEFAULT_SITE_CONFIG.normalPriceAnual,
    promoPriceAnual: document.getElementById("cfgPromoPriceAnual").value.trim() || DEFAULT_SITE_CONFIG.promoPriceAnual,
    startAnual: document.getElementById("cfgStartAnual").value || "",
    endAnual: document.getElementById("cfgEndAnual").value || "",

    promoActiveVitalicio: document.getElementById("cfgPromoActiveVitalicio").checked,
    normalPriceVitalicio: document.getElementById("cfgNormalPriceVitalicio").value.trim() || DEFAULT_SITE_CONFIG.normalPriceVitalicio,
    promoPriceVitalicio: document.getElementById("cfgPromoPriceVitalicio").value.trim() || DEFAULT_SITE_CONFIG.promoPriceVitalicio,
    startVitalicio: document.getElementById("cfgStartVitalicio").value || "",
    endVitalicio: document.getElementById("cfgEndVitalicio").value || "",

    updatedAt: Date.now()
  };

  await setDoc(doc(db, "orcamentos_config", "landing"), newCfg, { merge: true });
  savedSiteConfig = { ...newCfg };
  refreshAdminScheduleBadges(savedSiteConfig);
  setDirtyState(false);

  const btn = document.getElementById("btnSaveAdminConfig");
  const originalText = "Salvar Alterações";
  btn.textContent = "✓ Salvo!";
  btn.classList.add("saved-ok");
  setTimeout(() => {
    btn.textContent = originalText;
    btn.classList.remove("saved-ok");
  }, 2000);

  return true;
}

window.addEventListener("beforeunload", (e) => {
  if (temAlteracoesNaoSalvas) {
    e.preventDefault();
    e.returnValue = "";
  }
});

function requestSafeExit(actionCallback) {
  if (!temAlteracoesNaoSalvas) {
    actionCallback();
    return;
  }
  pendingExitAction = actionCallback;
  document.getElementById("unsavedModal").classList.add("open");
}

document.getElementById("btnModalSaveAndExit").addEventListener("click", async () => {
  await saveAdminConfig();
  document.getElementById("unsavedModal").classList.remove("open");
  if (pendingExitAction) {
    const fn = pendingExitAction;
    pendingExitAction = null;
    fn();
  }
});

document.getElementById("btnModalDiscardAndExit").addEventListener("click", () => {
  populateAdminConfigInputs(savedSiteConfig);
  document.getElementById("unsavedModal").classList.remove("open");
  if (pendingExitAction) {
    const fn = pendingExitAction;
    pendingExitAction = null;
    fn();
  }
});

document.getElementById("btnModalKeepEditing").addEventListener("click", () => {
  pendingExitAction = null;
  document.getElementById("unsavedModal").classList.remove("open");
});

document.querySelectorAll(".admin-cfg-field").forEach((el) => {
  el.addEventListener("input", () => setDirtyState(true));
  el.addEventListener("change", () => setDirtyState(true));
});

document.querySelectorAll("[data-clear-sched]").forEach(btn => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.clearSched;
    if (key === "Banner") {
      document.getElementById("cfgBannerStart").value = "";
      document.getElementById("cfgBannerEnd").value = "";
    } else {
      document.getElementById(`cfgStart${key}`).value = "";
      document.getElementById(`cfgEnd${key}`).value = "";
    }
    setDirtyState(true);
  });
});

document.getElementById("btnSaveAdminConfig").addEventListener("click", saveAdminConfig);

onSnapshot(doc(db, "orcamentos_config", "landing"), (snap) => {
  const data = snap.exists() ? { ...DEFAULT_SITE_CONFIG, ...snap.data() } : { ...DEFAULT_SITE_CONFIG };
  savedSiteConfig = { ...data };
  applySiteConfigToLanding(savedSiteConfig);
  if (!temAlteracoesNaoSalvas) {
    populateAdminConfigInputs(savedSiteConfig);
  }
});

// Atualiza automaticamente a cada 10s para ativar/encerrar promoções agendadas no horário exato
setInterval(() => {
  applySiteConfigToLanding(savedSiteConfig);
  if (isAdminUser && !temAlteracoesNaoSalvas) {
    refreshAdminScheduleBadges(savedSiteConfig);
  }
}, 10000);

// ================= AVALIAÇÕES (1 A 5 ESTRELAS) =================
onSnapshot(query(collection(db, "orcamentos_avaliacoes"), orderBy("createdAt", "desc")), (snap) => {
  const reviews = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const publicEl = document.getElementById("publicReviewsList");
  const adminEl = document.getElementById("adminReviewsList");

  if (publicEl) {
    if (reviews.length === 0) {
      publicEl.innerHTML = `
        <div class="review-card" style="grid-column: 1 / -1; text-align: center; color: var(--muted);">
          Nenhuma avaliação registrada ainda. Experimente grátis por 7 dias e deixe sua nota de 1 a 5 estrelas!
        </div>
      `;
    } else {
      publicEl.innerHTML = reviews.map(r => {
        const starsVisual = renderStarsVisual(r.stars);
        const dateStr = r.createdAt ? new Date(r.createdAt).toLocaleDateString("pt-BR") : "";
        return `
          <div class="review-card">
            <div class="review-stars">${starsVisual}</div>
            <div class="review-text">"${r.comment || ""}"</div>
            <div class="review-author">
              <strong>${r.storeName || "Lojista"}</strong>
              <span>${dateStr}</span>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  if (adminEl) {
    adminEl.innerHTML = reviews.length === 0
      ? '<div class="empty-state">Nenhuma avaliação publicada.</div>'
      : reviews.map(r => `
          <div class="item-row">
            <div>
              <div class="item-title">${r.storeName || "Lojista"} <span style="color:#f59e0b;">${renderStarsVisual(r.stars)}</span></div>
              <div class="item-meta">${r.comment || ""}</div>
            </div>
            <button type="button" class="btn-icon" data-del-review="${r.id}">✕</button>
          </div>
        `).join("");

    adminEl.querySelectorAll("[data-del-review]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!isAdminUser) return;
        if (confirm("Excluir esta avaliação?")) {
          await deleteDoc(doc(db, "orcamentos_avaliacoes", btn.dataset.delReview));
          showToast("Avaliação removida.");
        }
      });
    });
  }
});

document.getElementById("btnSubmitReview").addEventListener("click", async () => {
  if (!currentStoreId) return;
  const stars = Math.min(5, Math.max(1, parseInt(document.getElementById("reviewStars").value, 10) || 5));
  const comment = document.getElementById("reviewComment").value.trim();
  if (!comment) {
    showToast("Escreva um comentário antes de enviar.");
    return;
  }

  await addDoc(collection(db, "orcamentos_avaliacoes"), {
    storeId: currentStoreId,
    storeName: storeSettings.name || "Lojista",
    stars,
    comment,
    createdAt: Date.now()
  });

  document.getElementById("reviewComment").value = "";
  showToast("Avaliação publicada na página inicial!");
});

// ================= NAVEGAÇÃO LANDING & PLANOS =================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("loginErrorBox").style.display = "none";
  document.getElementById("btnModeRegister").classList.toggle("active", mode === "register");
  document.getElementById("btnModeLogin").classList.toggle("active", mode === "login");
  document.getElementById("registerFields").style.display = mode === "register" ? "block" : "none";

  if (mode === "register") {
    if (selectedPlan === "trial") {
      document.getElementById("btnSubmitAuth").textContent = "Experimentar Grátis por 7 Dias";
    } else {
      const planInfo = PLAN_LABELS[selectedPlan] || { name: "Plano" };
      document.getElementById("btnSubmitAuth").textContent = `Criar Conta e Assinar ${planInfo.name}`;
    }
  } else {
    document.getElementById("btnSubmitAuth").textContent = "Entrar na Loja";
  }
}

function selectPlan(plan) {
  selectedPlan = plan;
  setAuthMode("register");
  document.querySelectorAll(".plan-card").forEach(card => {
    card.classList.toggle("selected", card.dataset.plan === plan);
  });
}

function scrollToAuth(mode, plan = null) {
  setAuthMode(mode);
  if (plan) selectPlan(plan);
  document.getElementById("authSection").scrollIntoView({ behavior: "smooth" });
}

document.getElementById("btnNavLogin").addEventListener("click", () => scrollToAuth("login"));
document.getElementById("btnNavTrial").addEventListener("click", () => scrollToAuth("register", "trial"));
document.getElementById("btnHeroTrial").addEventListener("click", () => scrollToAuth("register", "trial"));
document.getElementById("btnHeroLogin").addEventListener("click", () => scrollToAuth("login"));
document.getElementById("simUseMyStoreBtn").addEventListener("click", () => scrollToAuth("register", "trial"));
document.getElementById("btnModeRegister").addEventListener("click", () => setAuthMode("register"));
document.getElementById("btnModeLogin").addEventListener("click", () => setAuthMode("login"));

document.querySelectorAll(".plan-card").forEach(card => {
  card.addEventListener("click", () => selectPlan(card.dataset.plan));
});

document.getElementById("registerCpfInput").addEventListener("input", (e) => {
  e.target.value = formatCpf(e.target.value);
});

document.getElementById("btnPromoBannerAction").addEventListener("click", () => {
  const zap = cleanDigits(savedSiteConfig.whatsapp) || DEFAULT_SITE_CONFIG.whatsapp;
  const msg = `Olá! Vi a promoção "${savedSiteConfig.promoText}" no Pedido Rápido PDV e quero saber mais.`;
  window.open(`https://wa.me/${zap}?text=${encodeURIComponent(msg)}`, "_blank");
});

document.getElementById("btnExpiredWhatsApp").addEventListener("click", () => {
  const zap = cleanDigits(savedSiteConfig.whatsapp) || DEFAULT_SITE_CONFIG.whatsapp;
  const msg = `Olá! Meu período de 7 dias no Pedido Rápido PDV encerrou (${storeSettings.name}). Gostaria de ativar minha assinatura.`;
  window.open(`https://wa.me/${zap}?text=${encodeURIComponent(msg)}`, "_blank");
});

// ================= CADASTRO (7 DIAS GRÁTIS SEM CHAVE + TRAVA SILENCIOSA) & LOGIN =================
const GENERIC_TRIAL_BLOCK_MSG = "Não foi possível liberar o acesso gratuito para este cadastro. Entre em contato com nosso suporte.";

document.getElementById("attendantNameInput").value = attendantName !== "Balcão" ? attendantName : "";

document.getElementById("btnSubmitAuth").addEventListener("click", async () => {
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const pass = document.getElementById("loginPassword").value;
  const att = document.getElementById("attendantNameInput").value.trim() || "Balcão";

  if (!email || !pass) {
    showLoginError("Preencha o e-mail e a senha.");
    return;
  }

  localStorage.setItem("attendant_name", att);
  attendantName = att;
  document.getElementById("loginErrorBox").style.display = "none";

  try {
    if (authMode === "register") {
      const storeNameInput = document.getElementById("registerStoreName").value.trim();
      const cpfDigits = cleanDigits(document.getElementById("registerCpfInput").value);

      if (!storeNameInput) {
        showLoginError("Informe o nome da sua loja ou depósito.");
        return;
      }

      if (!isValidCPF(cpfDigits)) {
        showLoginError("Informe um CPF válido para continuar.");
        return;
      }

      if (selectedPlan === "trial") {
        if (localStorage.getItem(DEVICE_TRIAL_FLAG_KEY) === "1") {
          showLoginError(GENERIC_TRIAL_BLOCK_MSG);
          return;
        }

        const cpfRef = doc(db, "orcamentos_cpfs_usados", cpfDigits);
        const cpfSnap = await getDoc(cpfRef);
        if (cpfSnap.exists()) {
          localStorage.setItem(DEVICE_TRIAL_FLAG_KEY, "1");
          showLoginError(GENERIC_TRIAL_BLOCK_MSG);
          return;
        }

        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        const uid = cred.user.uid;
        const now = Date.now();
        const expiresAt = now + SEVEN_DAYS_MS;

        localStorage.setItem(DEVICE_TRIAL_FLAG_KEY, "1");
        await setDoc(cpfRef, {
          cpf: cpfDigits,
          uid,
          createdAt: now
        });

        await setDoc(doc(db, "orcamentos_usuarios", uid), {
          uid,
          email,
          storeName: storeNameInput,
          cpf: cpfDigits,
          plan: "trial",
          active: true,
          createdAt: now,
          expiresAt,
          settings: {
            name: storeNameInput,
            doc: formatCpf(cpfDigits),
            phone: "",
            address: ""
          }
        });
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        const uid = cred.user.uid;
        const now = Date.now();
        const planMeta = PLAN_LABELS[selectedPlan] || { name: selectedPlan };
        const { normal, promo, isPlanPromoActive } = getPlanPricing(savedSiteConfig, selectedPlan);
        const chosenPrice = isPlanPromoActive ? promo : normal;

        await setDoc(doc(db, "orcamentos_usuarios", uid), {
          uid,
          email,
          storeName: storeNameInput,
          cpf: cpfDigits,
          plan: selectedPlan,
          active: false,
          createdAt: now,
          expiresAt: now,
          settings: {
            name: storeNameInput,
            doc: formatCpf(cpfDigits),
            phone: "",
            address: ""
          }
        });

        const zap = cleanDigits(savedSiteConfig.whatsapp) || DEFAULT_SITE_CONFIG.whatsapp;
        const msg = `Olá! Acabei de cadastrar a loja *${storeNameInput}* (${email}) no *${planMeta.name}* (R$ ${chosenPrice}) do Pedido Rápido PDV e gostaria de ativar meu acesso.`;
        window.open(`https://wa.me/${zap}?text=${encodeURIComponent(msg)}`, "_blank");
      }
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
    }
  } catch (err) {
    if (err.code === "auth/email-already-in-use") {
      showLoginError("Este e-mail já está cadastrado. Clique em 'Já tenho conta' para entrar.");
    } else if (err.code === "auth/weak-password") {
      showLoginError("A senha precisa ter pelo menos 6 caracteres.");
    } else if (err.code === "auth/invalid-credential" || err.code === "auth/user-not-found" || err.code === "auth/wrong-password") {
      showLoginError("E-mail ou senha incorretos.");
    } else {
      showLoginError("Erro ao autenticar: " + err.message);
    }
  }
});

function performSignOut() {
  cleanupListeners();
  currentStoreId = null;
  signOut(auth);
}

document.getElementById("btnLogout").addEventListener("click", () => {
  requestSafeExit(performSignOut);
});

document.getElementById("btnExpiredLogout").addEventListener("click", performSignOut);

function cleanupListeners() {
  if (unsubStoreDoc) unsubStoreDoc();
  if (unsubCatalog) unsubCatalog();
  if (unsubClients) unsubClients();
  if (unsubOrders) unsubOrders();
  if (unsubAdminUsers) unsubAdminUsers();
}

onAuthStateChanged(auth, (user) => {
  if (user) {
    currentStoreId = user.uid;
    isAdminUser = (user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase();
    activeOrderId = localStorage.getItem(`active_order_${currentStoreId}`) || null;

    document.getElementById("loginScreen").style.display = "none";
    document.getElementById("expiredScreen").style.display = "none";
    document.getElementById("appScreen").style.display = "block";
    document.getElementById("currentAttendantDisplay").textContent = attendantName;
    document.getElementById("tabBtnAdmin").style.display = isAdminUser ? "inline-block" : "none";

    startStoreListeners(currentStoreId);
    if (isAdminUser) {
      populateAdminConfigInputs(savedSiteConfig);
      startAdminUsersListener();
    }
  } else {
    cleanupListeners();
    setDirtyState(false);
    document.getElementById("loginScreen").style.display = "block";
    document.getElementById("expiredScreen").style.display = "none";
    document.getElementById("appScreen").style.display = "none";
  }
});

// ================= LISTENERS DA LOJA (orcamentos_usuarios) =================
function startStoreListeners(storeId) {
  cleanupListeners();

  unsubStoreDoc = onSnapshot(doc(db, "orcamentos_usuarios", storeId), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    if (data.settings) {
      storeSettings = { ...storeSettings, ...data.settings };
    } else if (data.storeName) {
      storeSettings.name = data.storeName;
    }

    document.getElementById("headerStoreName").textContent = storeSettings.name || "Minha Loja";
    document.getElementById("setStoreName").value = storeSettings.name || "";
    document.getElementById("setStoreDoc").value = storeSettings.doc || "";
    document.getElementById("setStorePhone").value = storeSettings.phone || "";
    document.getElementById("setStoreAddress").value = storeSettings.address || "";

    if (isAdminUser) {
      document.getElementById("licenseStatusBadge").textContent = "Admin";
      return;
    }

    const now = Date.now();
    const isLifetime = data.plan === "vitalicio";
    const expired = !isLifetime && data.expiresAt && now > data.expiresAt;
    const blocked = data.active === false;

    if (snap.exists() && (blocked || expired)) {
      document.getElementById("appScreen").style.display = "none";
      document.getElementById("expiredScreen").style.display = "block";
      document.getElementById("expiredReasonText").textContent = expired
        ? `Seu período de acesso encerrou em ${new Date(data.expiresAt).toLocaleDateString("pt-BR")}. Ative sua assinatura pelo WhatsApp para continuar com todos os seus dados salvos.`
        : "Sua assinatura está aguardando ativação. Fale conosco pelo WhatsApp para liberar o acesso.";
    } else {
      document.getElementById("expiredScreen").style.display = "none";
      document.getElementById("appScreen").style.display = "block";
      const badge = document.getElementById("licenseStatusBadge");
      if (isLifetime) {
        badge.textContent = "Vitalício Ativo";
      } else if (data.expiresAt) {
        const daysLeft = Math.max(1, Math.ceil((data.expiresAt - now) / (1000 * 60 * 60 * 24)));
        badge.textContent = data.plan === "trial"
          ? `Teste Grátis (${daysLeft}d restantes)`
          : `Ativa (${daysLeft}d restantes)`;
      } else {
        badge.textContent = "Ativa";
      }
    }
  });

  unsubCatalog = onSnapshot(query(collection(db, "orcamentos_usuarios", storeId, "catalogo"), orderBy("name")), (snap) => {
    catalog = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderCatalog();
  });

  unsubClients = onSnapshot(query(collection(db, "orcamentos_usuarios", storeId, "clientes"), orderBy("name")), (snap) => {
    clientsDb = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderClientsDatabase();
  });

  unsubOrders = onSnapshot(query(collection(db, "orcamentos_usuarios", storeId, "pedidos"), orderBy("createdAt", "desc")), async (snap) => {
    allOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const openOrders = allOrders.filter(o => o.status === "open");

    if (openOrders.length === 0) {
      await createNewOrder(true);
      return;
    }

    if (!activeOrderId || !openOrders.some(o => o.id === activeOrderId)) {
      activeOrderId = openOrders[0].id;
      localStorage.setItem(`active_order_${storeId}`, activeOrderId);
    }

    renderClientsBar();
    renderActiveOrder();
    renderClosedOrders();
  });
}

function startAdminUsersListener() {
  unsubAdminUsers = onSnapshot(query(collection(db, "orcamentos_usuarios"), orderBy("createdAt", "desc")), (snap) => {
    const users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const listEl = document.getElementById("adminUsersList");
    if (!listEl) return;

    if (users.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Nenhuma loja cadastrada ainda.</div>';
      return;
    }

    listEl.innerHTML = users.map(u => {
      const isLifetime = u.plan === "vitalicio";
      const isExpired = !isLifetime && u.expiresAt && Date.now() > u.expiresAt;
      const validStr = isLifetime ? "Vitalício" : (u.expiresAt ? new Date(u.expiresAt).toLocaleDateString("pt-BR") : "-");
      const statusHtml = u.active === false
        ? '<span style="background:#fee2e2; color:#b91c1c; padding:2px 6px; border-radius:6px; font-size:0.72rem; font-weight:700;">BLOQUEADA / INATIVA</span>'
        : isExpired
          ? '<span style="background:#fef3c7; color:#b45309; padding:2px 6px; border-radius:6px; font-size:0.72rem; font-weight:700;">VENCIDA</span>'
          : '<span style="background:#dcfce7; color:#15803d; padding:2px 6px; border-radius:6px; font-size:0.72rem; font-weight:700;">ATIVA</span>';

      return `
        <div class="item-row" style="flex-wrap:wrap;">
          <div style="flex:1; min-width:220px;">
            <div class="item-title">${u.storeName || "Sem nome"} ${statusHtml}</div>
            <div class="item-meta">${u.email} • Plano: <strong>${u.plan || "-"}</strong> • Validade: <strong>${validStr}</strong></div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn-secondary" style="background:#dcfce7; color:#15803d;" data-add-days="${u.id}">+30 dias</button>
            <button type="button" class="btn-secondary" style="background:#dbeafe; color:#1d4ed8;" data-set-vitalicio="${u.id}">Vitalício</button>
            <button type="button" class="btn-secondary" data-toggle-user="${u.id}" data-active="${u.active !== false}">${u.active === false ? "Ativar" : "Bloquear"}</button>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-add-days]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const u = users.find(item => item.id === btn.dataset.addDays);
        if (!u) return;
        const base = (u.expiresAt && u.expiresAt > Date.now()) ? u.expiresAt : Date.now();
        await updateDoc(doc(db, "orcamentos_usuarios", u.id), {
          active: true,
          plan: u.plan === "trial" ? "mensal" : (u.plan || "mensal"),
          expiresAt: base + 30 * 24 * 60 * 60 * 1000
        });
        showToast("+30 dias adicionados!");
      });
    });

    listEl.querySelectorAll("[data-set-vitalicio]").forEach(btn => {
      btn.addEventListener("click", async () => {
        await updateDoc(doc(db, "orcamentos_usuarios", btn.dataset.setVitalicio), {
          active: true,
          plan: "vitalicio"
        });
        showToast("Plano Vitalício ativado!");
      });
    });

    listEl.querySelectorAll("[data-toggle-user]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const currentlyActive = btn.dataset.active === "true";
        await updateDoc(doc(db, "orcamentos_usuarios", btn.dataset.toggleUser), {
          active: !currentlyActive
        });
        showToast(!currentlyActive ? "Loja ativada!" : "Loja bloqueada!");
      });
    });
  });
}

// ================= TROCA DE ABAS (PROTEGIDA CONTRA SAÍDA SEM SALVAR) =================
function switchTab(tab) {
  const executeSwitch = () => {
    ["order", "closed", "catalog", "clients", "settings", "admin"].forEach(t => {
      const content = document.getElementById("tab" + t.charAt(0).toUpperCase() + t.slice(1));
      const btn = document.getElementById("tabBtn" + t.charAt(0).toUpperCase() + t.slice(1));
      if (content) content.classList.toggle("active", t === tab);
      if (btn) btn.classList.toggle("active", t === tab);
    });
    if (tab === "admin" && !temAlteracoesNaoSalvas) {
      populateAdminConfigInputs(savedSiteConfig);
    }
  };

  const isLeavingAdmin = document.getElementById("tabAdmin")?.classList.contains("active") && tab !== "admin";
  if (isLeavingAdmin) {
    requestSafeExit(executeSwitch);
  } else {
    executeSwitch();
  }
}

document.querySelectorAll(".tabs .tab-btn[data-tab]").forEach(btn => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

// ================= PDV: ATENDIMENTO, CLIENTES, CATÁLOGO E RECIBO =================
function getCurrentOrder() {
  return allOrders.find(o => o.id === activeOrderId) || null;
}

async function createNewOrder(silent = false) {
  if (!currentStoreId) return;
  const openCount = allOrders.filter(o => o.status === "open").length;
  const code = Math.floor(1000 + Math.random() * 9000);
  const docRef = await addDoc(collection(db, "orcamentos_usuarios", currentStoreId, "pedidos"), {
    code,
    clientName: `Cliente ${openCount + 1}`,
    clientCpf: "",
    clientPhone: "",
    clientAddress: "",
    status: "open",
    sentWhatsApp: false,
    attendant: attendantName,
    paymentMethod: "A definir",
    amountPaid: 0,
    items: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  });
  activeOrderId = docRef.id;
  localStorage.setItem(`active_order_${currentStoreId}`, activeOrderId);
  if (!silent) showToast("Novo atendimento aberto!");
}

function renderClientsBar() {
  const openOrders = allOrders.filter(o => o.status === "open");
  document.getElementById("openCount").textContent = openOrders.length;

  const bar = document.getElementById("clientsBar");
  bar.innerHTML = openOrders.map(o => `
    <div class="client-pill ${o.id === activeOrderId ? "active" : ""}" data-order-id="${o.id}">
      <span>${o.clientName || "Sem nome"}</span>
      <span style="opacity: 0.75; font-size: 0.78rem;">(${(o.items || []).length})</span>
    </div>
  `).join("") + `<button type="button" class="client-pill-new" id="btnNewClientOrder">+ Novo Cliente</button>`;

  bar.querySelectorAll("[data-order-id]").forEach(pill => {
    pill.addEventListener("click", () => {
      activeOrderId = pill.dataset.orderId;
      localStorage.setItem(`active_order_${currentStoreId}`, activeOrderId);
      renderClientsBar();
      renderActiveOrder();
    });
  });

  document.getElementById("btnNewClientOrder")?.addEventListener("click", () => createNewOrder(false));
}

let clientSaveTimer = null;
document.getElementById("clientName").addEventListener("input", (e) => {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;
  clearTimeout(clientSaveTimer);
  clientSaveTimer = setTimeout(() => {
    updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
      clientName: e.target.value,
      attendant: attendantName,
      updatedAt: Date.now()
    });
  }, 400);
});

function updateCpfStatusUI(cpfRaw, matchedClient = null) {
  const label = document.getElementById("cpfStatusLabel");
  if (!label) return;
  const digits = cleanDigits(cpfRaw);
  if (digits.length === 0) {
    label.textContent = "";
    label.className = "cpf-status";
  } else if (digits.length < 11) {
    label.textContent = "Digite os 11 dígitos...";
    label.className = "cpf-status";
  } else if (!isValidCPF(digits)) {
    label.textContent = "✕ CPF inválido";
    label.className = "cpf-status cpf-invalid";
  } else if (matchedClient) {
    label.textContent = "✓ CPF válido • Cadastro encontrado!";
    label.className = "cpf-status cpf-valid";
  } else {
    label.textContent = "✓ CPF válido (novo cliente)";
    label.className = "cpf-status cpf-valid";
  }
}

let clientContactTimer = null;
function scheduleClientContactSave() {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;
  clearTimeout(clientContactTimer);
  clientContactTimer = setTimeout(() => {
    updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
      clientCpf: document.getElementById("clientCpf").value.trim(),
      clientPhone: document.getElementById("clientPhone").value.trim(),
      clientAddress: document.getElementById("clientAddress").value.trim(),
      attendant: attendantName,
      updatedAt: Date.now()
    });
  }, 450);
}

document.getElementById("clientCpf").addEventListener("input", async (e) => {
  e.target.value = formatCpf(e.target.value);
  const digits = cleanDigits(e.target.value);
  const order = getCurrentOrder();

  if (digits.length === 11 && isValidCPF(digits)) {
    const found = clientsDb.find(c => c.cpf === digits);
    updateCpfStatusUI(digits, found);
    if (found) {
      document.getElementById("clientName").value = found.name || "";
      document.getElementById("clientPhone").value = found.phone || "";
      document.getElementById("clientAddress").value = found.address || "";
      showToast(`Cliente localizado: ${found.name}`);
      if (order && currentStoreId) {
        await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
          clientCpf: formatCpf(digits),
          clientName: found.name || order.clientName,
          clientPhone: found.phone || "",
          clientAddress: found.address || "",
          updatedAt: Date.now()
        });
      }
      return;
    }
  } else {
    updateCpfStatusUI(digits, null);
  }
  scheduleClientContactSave();
});

document.getElementById("clientPhone").addEventListener("input", scheduleClientContactSave);
document.getElementById("clientAddress").addEventListener("input", scheduleClientContactSave);

async function saveCurrentClientToBase(silent = false) {
  if (!currentStoreId) return;
  const cpfDigits = cleanDigits(document.getElementById("clientCpf").value);
  const name = document.getElementById("clientName").value.trim();
  const phone = document.getElementById("clientPhone").value.trim();
  const address = document.getElementById("clientAddress").value.trim();

  if (!cpfDigits || !isValidCPF(cpfDigits)) {
    if (!silent) showToast("Informe um CPF válido para salvar a ficha.");
    return;
  }
  if (!name) {
    if (!silent) showToast("Informe o nome do cliente.");
    return;
  }

  await setDoc(doc(db, "orcamentos_usuarios", currentStoreId, "clientes", cpfDigits), {
    cpf: cpfDigits,
    cpfFormatted: formatCpf(cpfDigits),
    name,
    phone,
    address,
    updatedAt: Date.now()
  }, { merge: true });

  if (!silent) showToast("Ficha do cliente salva!");
}

document.getElementById("btnSaveClientFicha").addEventListener("click", () => saveCurrentClientToBase(false));

document.getElementById("btnDuplicateOrder").addEventListener("click", async () => {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;
  const code = Math.floor(1000 + Math.random() * 9000);
  const docRef = await addDoc(collection(db, "orcamentos_usuarios", currentStoreId, "pedidos"), {
    code,
    clientName: `${order.clientName} (Cópia)`,
    clientCpf: order.clientCpf || "",
    clientPhone: order.clientPhone || "",
    clientAddress: order.clientAddress || "",
    status: "open",
    sentWhatsApp: false,
    attendant: attendantName,
    paymentMethod: order.paymentMethod || "A definir",
    amountPaid: 0,
    items: [...(order.items || [])],
    createdAt: Date.now(),
    updatedAt: Date.now()
  });
  activeOrderId = docRef.id;
  showToast("Atendimento duplicado!");
});

document.getElementById("btnDeleteOrder").addEventListener("click", async () => {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;
  if (confirm(`Excluir o atendimento de "${order.clientName}"?`)) {
    await deleteDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id));
    showToast("Atendimento excluído.");
  }
});

function calcItemTotals(item) {
  const gross = item.qty * item.price;
  let discount = 0;
  if (item.promoActive && item.discountValue > 0) {
    if (item.discountType === "promoPrice") {
      discount = Math.min(Math.max(0, item.price - item.discountValue) * item.qty, gross);
    } else if (item.discountType === "percent") {
      discount = gross * (Math.min(item.discountValue, 100) / 100);
    } else {
      discount = Math.min(item.discountValue * item.qty, gross);
    }
  }
  return { gross, discount, net: gross - discount };
}

function calcOrderTotals(order) {
  let totalGross = 0;
  let totalDiscount = 0;
  (order.items || []).forEach(item => {
    const { gross, discount } = calcItemTotals(item);
    totalGross += gross;
    totalDiscount += discount;
  });
  return { totalGross, totalDiscount, finalTotal: totalGross - totalDiscount };
}

function renderActiveOrder() {
  const order = getCurrentOrder();
  if (!order) return;

  const clientInput = document.getElementById("clientName");
  if (document.activeElement !== clientInput) clientInput.value = order.clientName || "";

  const cpfInput = document.getElementById("clientCpf");
  if (document.activeElement !== cpfInput) {
    cpfInput.value = order.clientCpf || "";
    const found = clientsDb.find(c => c.cpf === cleanDigits(order.clientCpf));
    updateCpfStatusUI(order.clientCpf || "", found);
  }

  const phoneInput = document.getElementById("clientPhone");
  if (document.activeElement !== phoneInput) phoneInput.value = order.clientPhone || "";

  const addrInput = document.getElementById("clientAddress");
  if (document.activeElement !== addrInput) addrInput.value = order.clientAddress || "";

  document.getElementById("paymentMethod").value = order.paymentMethod || "A definir";
  const paidInput = document.getElementById("amountPaid");
  if (document.activeElement !== paidInput) {
    paidInput.value = order.amountPaid > 0 ? order.amountPaid : "";
  }

  const listEl = document.getElementById("itemsList");
  const items = order.items || [];

  if (items.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum item adicionado para este cliente ainda.</div>';
  } else {
    listEl.innerHTML = items.map((item, idx) => {
      const { gross, discount, net } = calcItemTotals(item);
      let promoBadge = "";
      if (item.discountValue > 0) {
        const label = item.discountType === "promoPrice"
          ? `Promo ${formatBRL(item.discountValue)}/un`
          : item.discountType === "percent"
            ? `${item.discountValue}% OFF`
            : `-${formatBRL(item.discountValue)}/un`;

        promoBadge = item.promoActive
          ? `<span class="badge-promo" data-toggle-item="${idx}">${label} (ON)</span>`
          : `<span class="badge-promo-off" data-toggle-item="${idx}">${label} (OFF)</span>`;
      }

      return `
        <div class="item-row">
          <div>
            <div class="item-title">
              <span>${item.name}</span>
              ${promoBadge}
            </div>
            <div class="item-meta">${item.qty}x ${formatBRL(item.price)}</div>
          </div>
          <div class="item-right">
            <div>
              ${discount > 0 ? `<span class="item-old-price">${formatBRL(gross)}</span>` : ""}
              <span class="item-price">${formatBRL(net)}</span>
            </div>
            <button type="button" class="btn-icon" data-remove-item="${idx}">✕</button>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-toggle-item]").forEach(b => {
      b.addEventListener("click", async () => {
        const idx = parseInt(b.dataset.toggleItem, 10);
        const updatedItems = [...order.items];
        updatedItems[idx].promoActive = !updatedItems[idx].promoActive;
        await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
          items: updatedItems,
          updatedAt: Date.now()
        });
      });
    });

    listEl.querySelectorAll("[data-remove-item]").forEach(b => {
      b.addEventListener("click", async () => {
        const idx = parseInt(b.dataset.removeItem, 10);
        const updatedItems = order.items.filter((_, i) => i !== idx);
        await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
          items: updatedItems,
          updatedAt: Date.now()
        });
      });
    });
  }

  const { totalGross, totalDiscount, finalTotal } = calcOrderTotals(order);
  document.getElementById("grossTotal").textContent = formatBRL(totalGross);
  document.getElementById("finalTotal").textContent = formatBRL(finalTotal);

  const discountRow = document.getElementById("discountRow");
  if (totalDiscount > 0) {
    discountRow.style.display = "flex";
    document.getElementById("discountTotal").textContent = `- ${formatBRL(totalDiscount)}`;
  } else {
    discountRow.style.display = "none";
  }
}

const prodNameInput = document.getElementById("prodName");
const prodQtyInput = document.getElementById("prodQty");
const prodPriceInput = document.getElementById("prodPrice");
const promoToggle = document.getElementById("promoToggle");
const discountTypeSelect = document.getElementById("discountType");
const discountValueInput = document.getElementById("discountValue");
const acList = document.getElementById("autocompleteList");

function togglePromoUI(shouldFocus = true) {
  const isChecked = promoToggle.checked;
  document.getElementById("promoBox").classList.toggle("active", isChecked);
  const promoInputs = document.getElementById("promoInputs");
  promoInputs.style.opacity = isChecked ? "1" : "0.45";
  promoInputs.style.pointerEvents = isChecked ? "auto" : "none";
  if (isChecked && shouldFocus && !discountValueInput.value) {
    discountValueInput.focus();
  }
}

promoToggle.addEventListener("change", () => togglePromoUI(true));

function applyCatalogProduct(p) {
  prodNameInput.value = p.name;
  prodPriceInput.value = p.price;
  if (p.promoPrice !== null && p.promoPrice < p.price) {
    discountTypeSelect.value = "promoPrice";
    discountValueInput.value = p.promoPrice;
  } else {
    discountTypeSelect.value = "percent";
    discountValueInput.value = "";
  }
  promoToggle.checked = false;
  togglePromoUI(false);
  acList.classList.remove("open");
  prodQtyInput.focus();
  prodQtyInput.select();
}

function renderAutocomplete() {
  acList.innerHTML = filteredSuggestions.map((p, idx) => `
    <div class="autocomplete-item ${idx === selectedAcIndex ? "selected" : ""}" data-ac-idx="${idx}">
      <span style="font-weight:600;">${p.name}</span>
      <div style="text-align:right; font-size:0.82rem;">
        <span>${formatBRL(p.price)}</span>
        ${p.promoPrice !== null ? `<span style="color:#b45309; font-weight:700; display:block;">Promo: ${formatBRL(p.promoPrice)}</span>` : ""}
      </div>
    </div>
  `).join("");
  acList.classList.add("open");

  acList.querySelectorAll("[data-ac-idx]").forEach(el => {
    el.addEventListener("click", () => {
      const p = filteredSuggestions[parseInt(el.dataset.acIdx, 10)];
      if (p) applyCatalogProduct(p);
    });
  });
}

prodNameInput.addEventListener("input", () => {
  const q = prodNameInput.value.toLowerCase().trim();
  selectedAcIndex = -1;
  if (!q || catalog.length === 0) {
    acList.classList.remove("open");
    return;
  }
  filteredSuggestions = catalog.filter(p => p.name.toLowerCase().includes(q));
  if (filteredSuggestions.length === 0) {
    acList.classList.remove("open");
    return;
  }
  renderAutocomplete();
});

async function addItem() {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;

  const name = prodNameInput.value.trim();
  const qty = parseFloat(prodQtyInput.value);
  const price = parseFloat(prodPriceInput.value);
  const promoActive = promoToggle.checked;
  const discountType = discountTypeSelect.value;
  const discountValue = parseFloat(discountValueInput.value) || 0;

  if (!name || isNaN(qty) || qty <= 0 || isNaN(price) || price < 0) {
    showToast("Preencha produto, quantidade e valor.");
    return;
  }

  const updatedItems = [...(order.items || []), {
    name, qty, price, promoActive, discountType, discountValue
  }];

  await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
    items: updatedItems,
    attendant: attendantName,
    updatedAt: Date.now()
  });

  prodNameInput.value = "";
  prodQtyInput.value = "1";
  prodPriceInput.value = "";
  discountValueInput.value = "";
  promoToggle.checked = false;
  togglePromoUI(false);
  prodNameInput.focus();
}

document.getElementById("btnAddItem").addEventListener("click", addItem);

prodNameInput.addEventListener("keydown", (e) => {
  if (acList.classList.contains("open")) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedAcIndex = (selectedAcIndex + 1) % filteredSuggestions.length;
      renderAutocomplete();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedAcIndex = (selectedAcIndex - 1 + filteredSuggestions.length) % filteredSuggestions.length;
      renderAutocomplete();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = selectedAcIndex >= 0 ? filteredSuggestions[selectedAcIndex] : filteredSuggestions[0];
      if (chosen) applyCatalogProduct(chosen);
    } else if (e.key === "Escape") {
      acList.classList.remove("open");
    }
  } else if (e.key === "Enter") {
    e.preventDefault();
    addItem();
  }
});

[prodQtyInput, prodPriceInput, discountValueInput].forEach(el => {
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addItem();
    }
  });
});

async function saveOrderMeta() {
  const order = getCurrentOrder();
  if (!order || !currentStoreId) return;
  await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
    paymentMethod: document.getElementById("paymentMethod").value,
    amountPaid: parseFloat(document.getElementById("amountPaid").value) || 0,
    attendant: attendantName,
    updatedAt: Date.now()
  });
}

document.getElementById("paymentMethod").addEventListener("change", saveOrderMeta);
document.getElementById("amountPaid").addEventListener("input", saveOrderMeta);

function generateWhatsAppText(order) {
  const { totalGross, totalDiscount, finalTotal } = calcOrderTotals(order);
  const lines = [];
  lines.push(`*${(storeSettings.name || "ORÇAMENTO").toUpperCase()}*`);
  lines.push(`Pedido #${order.code} • Cliente: ${order.clientName}`);
  if (order.clientCpf) lines.push(`CPF: ${order.clientCpf}`);
  if (order.clientAddress) lines.push(`Entrega/End: ${order.clientAddress}`);
  lines.push("------------------------------");

  (order.items || []).forEach(item => {
    const { discount, net } = calcItemTotals(item);
    let line = `• ${item.qty}x ${item.name} — ${formatBRL(net)}`;
    if (discount > 0) line += ` _(Promo)_`;
    lines.push(line);
  });

  lines.push("------------------------------");
  if (totalDiscount > 0) {
    lines.push(`Subtotal: ${formatBRL(totalGross)}`);
    lines.push(`Descontos: -${formatBRL(totalDiscount)}`);
  }
  lines.push(`*TOTAL FINAL: ${formatBRL(finalTotal)}*`);
  if (order.paymentMethod && order.paymentMethod !== "A definir") {
    lines.push(`Pagamento: ${order.paymentMethod}`);
  }
  return lines.join("\n");
}

async function closeOrder(sendNow) {
  const order = getCurrentOrder();
  if (!order || !currentStoreId || (order.items || []).length === 0) {
    showToast("Adicione pelo menos um produto antes de fechar.");
    return;
  }

  await saveCurrentClientToBase(true);
  await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
    status: "closed",
    sentWhatsApp: sendNow,
    closedAt: Date.now(),
    attendant: attendantName
  });

  showToast(sendNow ? "Fechado e abrindo WhatsApp!" : "Orçamento fechado e salvo!");

  if (sendNow) {
    const text = generateWhatsAppText(order);
    const phoneDigits = cleanDigits(order.clientPhone);
    const waTarget = phoneDigits.length >= 10
      ? (phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`)
      : "";
    window.open(`https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`, "_blank");
  }
}

document.getElementById("btnCloseOnly").addEventListener("click", () => closeOrder(false));
document.getElementById("btnCloseAndZap").addEventListener("click", () => closeOrder(true));

// ================= RECIBO / CUPOM =================
function openReceiptModal(order) {
  if (!order) order = getCurrentOrder();
  if (!order || (order.items || []).length === 0) {
    showToast("Adicione itens para gerar o recibo.");
    return;
  }

  const { totalGross, totalDiscount, finalTotal } = calcOrderTotals(order);
  const nowStr = new Date().toLocaleString("pt-BR");
  const paid = Number(order.amountPaid) || 0;
  const change = paid > finalTotal ? paid - finalTotal : 0;

  let rowsHtml = "";
  const textLines = [];

  textLines.push((storeSettings.name || "COMPROVANTE DE PEDIDO").toUpperCase());
  if (storeSettings.doc) textLines.push(`CNPJ/CPF: ${storeSettings.doc}`);
  if (storeSettings.phone) textLines.push(`Tel: ${storeSettings.phone}`);
  if (storeSettings.address) textLines.push(storeSettings.address);
  textLines.push("========================================");
  textLines.push(`CUPOM DE PEDIDO #${order.code} (SEM VALOR FISCAL)`);
  textLines.push(`Data: ${nowStr}`);
  textLines.push(`Cliente: ${order.clientName || "Consumidor"}`);
  if (order.clientCpf) textLines.push(`CPF Cliente: ${order.clientCpf}`);
  if (order.clientPhone) textLines.push(`Tel Cliente: ${order.clientPhone}`);
  if (order.clientAddress) textLines.push(`End Cliente: ${order.clientAddress}`);
  textLines.push(`Atendente: ${order.attendant || attendantName}`);
  textLines.push("----------------------------------------");

  (order.items || []).forEach((item, i) => {
    const { discount, net } = calcItemTotals(item);
    const num = String(i + 1).padStart(2, "0");
    rowsHtml += `
      <tr>
        <td>${num}</td>
        <td>
          <strong>${item.name}</strong><br/>
          ${item.qty} x ${formatBRL(item.price)}
          ${discount > 0 ? `<br/><em>(Desc. Promo: -${formatBRL(discount)})</em>` : ""}
        </td>
        <td class="receipt-right"><strong>${formatBRL(net)}</strong></td>
      </tr>
    `;
    textLines.push(`${num} ${item.name}`);
    textLines.push(`   ${item.qty} x ${formatBRL(item.price)} = ${formatBRL(net)}${discount > 0 ? ` (Desc: -${formatBRL(discount)})` : ""}`);
  });

  textLines.push("----------------------------------------");
  if (totalDiscount > 0) {
    textLines.push(`Subtotal Bruto: ${formatBRL(totalGross)}`);
    textLines.push(`Total Economizado: -${formatBRL(totalDiscount)}`);
  }
  textLines.push(`TOTAL A PAGAR: ${formatBRL(finalTotal)}`);
  textLines.push(`Forma Pagto: ${order.paymentMethod || "A definir"}`);
  if (paid > 0) {
    textLines.push(`Valor Recebido: ${formatBRL(paid)}`);
    textLines.push(`Troco: ${formatBRL(change)}`);
  }
  textLines.push("========================================");
  textLines.push("Obrigado pela preferencia!");

  currentReceiptText = textLines.join("\n");

  document.getElementById("receiptPaper").innerHTML = `
    <div class="receipt-center">
      <strong style="font-size: 1rem;">${(storeSettings.name || "MINHA LOJA").toUpperCase()}</strong><br/>
      ${storeSettings.doc ? `CNPJ/CPF: ${storeSettings.doc}<br/>` : ""}
      ${storeSettings.phone ? `Tel: ${storeSettings.phone}<br/>` : ""}
      ${storeSettings.address ? `${storeSettings.address}<br/>` : ""}
    </div>
    <div class="receipt-divider"></div>
    <div class="receipt-center">
      <strong>COMPROVANTE DE PEDIDO #${order.code}</strong><br/>
      <span style="font-size: 0.75rem;">DOCUMENTO AUXILIAR - SEM VALOR FISCAL</span>
    </div>
    <div class="receipt-divider"></div>
    <div>
      Data: ${nowStr}<br/>
      Cliente: <strong>${order.clientName || "Consumidor"}</strong><br/>
      ${order.clientCpf ? `CPF: ${order.clientCpf}<br/>` : ""}
      ${order.clientPhone ? `Tel: ${order.clientPhone}<br/>` : ""}
      ${order.clientAddress ? `End: ${order.clientAddress}<br/>` : ""}
      Atendente: ${order.attendant || attendantName}
    </div>
    <div class="receipt-divider"></div>
    <table class="receipt-table">
      <thead>
        <tr>
          <th>#</th>
          <th>DESCRIÇÃO / QTD x UNIT</th>
          <th class="receipt-right">TOTAL</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="receipt-divider"></div>
    <div style="display:flex; justify-content:space-between;">
      <span>Subtotal Bruto:</span>
      <span>${formatBRL(totalGross)}</span>
    </div>
    ${totalDiscount > 0 ? `
      <div style="display:flex; justify-content:space-between;">
        <span>Descontos Promo:</span>
        <span>-${formatBRL(totalDiscount)}</span>
      </div>
    ` : ""}
    <div style="display:flex; justify-content:space-between; font-size: 1rem; font-weight: 700; margin-top: 4px;">
      <span>TOTAL A PAGAR:</span>
      <span>${formatBRL(finalTotal)}</span>
    </div>
    <div class="receipt-divider"></div>
    <div>
      Forma de Pagamento: <strong>${order.paymentMethod || "A definir"}</strong><br/>
      ${paid > 0 ? `Valor Recebido: ${formatBRL(paid)}<br/>Troco: <strong>${formatBRL(change)}</strong><br/>` : ""}
    </div>
    <div class="receipt-divider"></div>
    <div class="receipt-center" style="margin-top: 14px;">
      _______________________________<br/>
      Assinatura do Cliente / Conferência<br/><br/>
      <em>Obrigado pela preferência!</em>
    </div>
  `;

  document.getElementById("receiptModal").classList.add("open");
}

document.getElementById("btnOpenReceipt").addEventListener("click", () => openReceiptModal(getCurrentOrder()));
document.getElementById("btnCloseReceipt").addEventListener("click", () => document.getElementById("receiptModal").classList.remove("open"));
document.getElementById("btnCopyReceipt").addEventListener("click", () => {
  navigator.clipboard.writeText(currentReceiptText).then(() => showToast("Recibo copiado!"));
});

// ================= FECHADOS, CATÁLOGO, CLIENTES E DADOS DA LOJA =================
function renderClosedOrders() {
  const closed = allOrders.filter(o => o.status === "closed");
  document.getElementById("closedCount").textContent = closed.length;

  const search = (document.getElementById("closedSearch").value || "").toLowerCase().trim();
  const filtered = closed.filter(o =>
    (o.clientName || "").toLowerCase().includes(search) ||
    (o.clientCpf || "").includes(search)
  );

  const listEl = document.getElementById("closedList");
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum orçamento fechado encontrado.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(o => {
    const { finalTotal } = calcOrderTotals(o);
    const dateStr = o.closedAt ? new Date(o.closedAt).toLocaleString("pt-BR") : "";
    const statusTag = o.sentWhatsApp
      ? '<span style="background:#dcfce7; color:#15803d; padding:2px 6px; border-radius:6px; font-size:0.72rem; font-weight:700;">Enviado WhatsApp</span>'
      : '<span style="background:#fef3c7; color:#b45309; padding:2px 6px; border-radius:6px; font-size:0.72rem; font-weight:700;">Salvo</span>';

    return `
      <div class="item-row" style="flex-wrap: wrap;">
        <div style="flex: 1; min-width: 210px;">
          <div class="item-title"><span>#${o.code} - ${o.clientName}</span> ${statusTag}</div>
          <div class="item-meta">${dateStr} • Atendente: ${o.attendant || "-"} • Total: <strong>${formatBRL(finalTotal)}</strong></div>
        </div>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <button type="button" class="btn-secondary" data-closed-receipt="${o.id}">Recibo</button>
          <button type="button" class="btn-whatsapp" style="padding: 7px 10px; font-size: 0.82rem;" data-closed-zap="${o.id}">WhatsApp</button>
          <button type="button" class="btn-secondary" data-closed-reopen="${o.id}">Reabrir</button>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll("[data-closed-receipt]").forEach(b => {
    b.addEventListener("click", () => {
      const o = allOrders.find(item => item.id === b.dataset.closedReceipt);
      if (o) openReceiptModal(o);
    });
  });

  listEl.querySelectorAll("[data-closed-zap]").forEach(b => {
    b.addEventListener("click", async () => {
      const o = allOrders.find(item => item.id === b.dataset.closedZap);
      if (!o || !currentStoreId) return;
      await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", o.id), { sentWhatsApp: true });
      const text = generateWhatsAppText(o);
      const phoneDigits = cleanDigits(o.clientPhone);
      const waTarget = phoneDigits.length >= 10
        ? (phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`)
        : "";
      window.open(`https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`, "_blank");
    });
  });

  listEl.querySelectorAll("[data-closed-reopen]").forEach(b => {
    b.addEventListener("click", async () => {
      if (!currentStoreId) return;
      await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", b.dataset.closedReopen), { status: "open" });
      activeOrderId = b.dataset.closedReopen;
      switchTab("order");
      showToast("Orçamento reaberto!");
    });
  });
}

document.getElementById("closedSearch").addEventListener("input", renderClosedOrders);

document.getElementById("btnAddCatalogProd").addEventListener("click", async () => {
  if (!currentStoreId) return;
  const name = document.getElementById("catName").value.trim();
  const price = parseFloat(document.getElementById("catPrice").value);
  const promoRaw = document.getElementById("catPromoPrice").value;
  const promoPrice = promoRaw !== "" ? parseFloat(promoRaw) : null;

  if (!name || isNaN(price) || price < 0) {
    showToast("Informe o nome e o preço normal.");
    return;
  }

  const existing = catalog.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "catalogo", existing.id), { name, price, promoPrice });
    showToast("Produto atualizado!");
  } else {
    await addDoc(collection(db, "orcamentos_usuarios", currentStoreId, "catalogo"), { name, price, promoPrice });
    showToast("Produto salvo no catálogo!");
  }

  document.getElementById("catName").value = "";
  document.getElementById("catPrice").value = "";
  document.getElementById("catPromoPrice").value = "";
});

function renderCatalog() {
  document.getElementById("catalogCount").textContent = catalog.length;
  const filter = (document.getElementById("catalogSearch").value || "").toLowerCase().trim();
  const filtered = catalog.filter(p => p.name.toLowerCase().includes(filter));

  const listEl = document.getElementById("catalogList");
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum produto cadastrado no catálogo ainda.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(p => `
    <div class="item-row">
      <div>
        <div class="item-title">${p.name}</div>
        <div class="item-meta">
          Normal: <strong>${formatBRL(p.price)}</strong>
          ${p.promoPrice !== null ? ` • Promoção: <strong style="color:#b45309">${formatBRL(p.promoPrice)}</strong>` : ""}
        </div>
      </div>
      <div class="item-right">
        <button type="button" class="btn-secondary" data-use-cat="${p.id}">Usar</button>
        <button type="button" class="btn-icon" data-del-cat="${p.id}">✕</button>
      </div>
    </div>
  `).join("");

  listEl.querySelectorAll("[data-use-cat]").forEach(b => {
    b.addEventListener("click", () => {
      const p = catalog.find(item => item.id === b.dataset.useCat);
      if (!p) return;
      switchTab("order");
      applyCatalogProduct(p);
    });
  });

  listEl.querySelectorAll("[data-del-cat]").forEach(b => {
    b.addEventListener("click", async () => {
      if (!currentStoreId) return;
      if (confirm("Remover este produto do catálogo?")) {
        await deleteDoc(doc(db, "orcamentos_usuarios", currentStoreId, "catalogo", b.dataset.delCat));
        showToast("Produto removido.");
      }
    });
  });
}

document.getElementById("catalogSearch").addEventListener("input", renderCatalog);

document.getElementById("crmCpf").addEventListener("input", (e) => {
  e.target.value = formatCpf(e.target.value);
});

document.getElementById("btnSaveClientTab").addEventListener("click", async () => {
  if (!currentStoreId) return;
  const cpfDigits = cleanDigits(document.getElementById("crmCpf").value);
  const name = document.getElementById("crmName").value.trim();
  const phone = document.getElementById("crmPhone").value.trim();
  const address = document.getElementById("crmAddress").value.trim();

  if (!isValidCPF(cpfDigits)) {
    showToast("CPF inválido! Verifique os 11 dígitos.");
    return;
  }
  if (!name) {
    showToast("Informe o nome completo do cliente.");
    return;
  }

  await setDoc(doc(db, "orcamentos_usuarios", currentStoreId, "clientes", cpfDigits), {
    cpf: cpfDigits,
    cpfFormatted: formatCpf(cpfDigits),
    name,
    phone,
    address,
    updatedAt: Date.now()
  }, { merge: true });

  document.getElementById("crmCpf").value = "";
  document.getElementById("crmName").value = "";
  document.getElementById("crmPhone").value = "";
  document.getElementById("crmAddress").value = "";
  showToast("Cliente cadastrado com sucesso!");
});

function renderClientsDatabase() {
  document.getElementById("clientsCount").textContent = clientsDb.length;
  const q = (document.getElementById("crmSearch").value || "").toLowerCase().trim();
  const filtered = clientsDb.filter(c =>
    (c.name || "").toLowerCase().includes(q) ||
    (c.cpf || "").includes(cleanDigits(q)) ||
    (c.phone || "").toLowerCase().includes(q)
  );

  const listEl = document.getElementById("crmList");
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum cliente cadastrado ainda.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(c => `
    <div class="item-row" style="flex-wrap: wrap;">
      <div style="flex: 1; min-width: 220px;">
        <div class="item-title">${c.name} <span style="font-size:0.78rem; color:var(--muted);">(${c.cpfFormatted || formatCpf(c.cpf)})</span></div>
        <div class="item-meta">Tel: <strong>${c.phone || "Não informado"}</strong> • End: ${c.address || "Não informado"}</div>
      </div>
      <div class="item-right">
        <button type="button" class="btn-secondary" data-use-crm="${c.cpf}">Usar no Pedido</button>
        <button type="button" class="btn-icon" data-del-crm="${c.cpf}">✕</button>
      </div>
    </div>
  `).join("");

  listEl.querySelectorAll("[data-use-crm]").forEach(b => {
    b.addEventListener("click", async () => {
      const c = clientsDb.find(item => item.cpf === b.dataset.useCrm);
      const order = getCurrentOrder();
      if (!c || !order || !currentStoreId) return;
      await updateDoc(doc(db, "orcamentos_usuarios", currentStoreId, "pedidos", order.id), {
        clientCpf: c.cpfFormatted || formatCpf(c.cpf),
        clientName: c.name,
        clientPhone: c.phone || "",
        clientAddress: c.address || "",
        updatedAt: Date.now()
      });
      switchTab("order");
      showToast(`Cliente ${c.name} vinculado!`);
    });
  });

  listEl.querySelectorAll("[data-del-crm]").forEach(b => {
    b.addEventListener("click", async () => {
      if (!currentStoreId) return;
      if (confirm("Remover este cliente?")) {
        await deleteDoc(doc(db, "orcamentos_usuarios", currentStoreId, "clientes", b.dataset.delCrm));
        showToast("Cliente removido.");
      }
    });
  });
}

document.getElementById("crmSearch").addEventListener("input", renderClientsDatabase);

document.getElementById("btnSaveStoreSettings").addEventListener("click", async () => {
  if (!currentStoreId) return;
  const newSettings = {
    name: document.getElementById("setStoreName").value.trim() || "Minha Loja",
    doc: document.getElementById("setStoreDoc").value.trim(),
    phone: document.getElementById("setStorePhone").value.trim(),
    address: document.getElementById("setStoreAddress").value.trim()
  };
  await setDoc(doc(db, "orcamentos_usuarios", currentStoreId), {
    storeName: newSettings.name,
    settings: newSettings
  }, { merge: true });
  showToast("Dados da loja salvos!");
});

// ================= SIMULADOR INTERATIVO DO PDV =================
let simProducts = [
  { name: "Cimento CP II 50kg", price: 36.90, promo: 33.90 },
  { name: "Areia Média Lavada (m³)", price: 110.00, promo: null },
  { name: "Tijolo 8 Furos (Milheiro)", price: 850.00, promo: 790.00 },
  { name: "Argamassa AC-II 20kg", price: 24.50, promo: 21.90 }
];
let simCart = [];
let simManualMode = false;
let simToken = 0;

function setCursorShape(shape) {
  document.getElementById("cursorArrow").style.display = shape === "arrow" ? "block" : "none";
  document.getElementById("cursorHand").style.display = shape === "hand" ? "block" : "none";
  document.getElementById("cursorText").style.display = shape === "text" ? "block" : "none";
}

function simWait(ms, token) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (token !== simToken || simManualMode) reject(new Error("stopped"));
      else resolve();
    }, ms);
  });
}

async function movePointerTo(targetId, shape = "arrow", clickIt = true, token) {
  if (token !== simToken || simManualMode) throw new Error("stopped");
  const viewport = document.getElementById("simViewport");
  const pointer = document.getElementById("simPointer");
  const target = document.getElementById(targetId);
  if (!viewport || !pointer || !target) return;

  const vRect = viewport.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  const x = Math.max(8, Math.min(vRect.width - 26, tRect.left - vRect.left + tRect.width * 0.42));
  const y = Math.max(8, Math.min(vRect.height - 26, tRect.top - vRect.top + tRect.height * 0.55));

  pointer.style.opacity = "1";
  pointer.style.left = `${x}px`;
  pointer.style.top = `${y}px`;
  await simWait(440, token);

  setCursorShape(shape);
  if (clickIt) {
    pointer.classList.add("clicking");
    await simWait(240, token);
    pointer.classList.remove("clicking");
  }
}

async function typeRealistically(inputId, newText, clearFirstWithSelect = false, charDelay = 75, token) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.classList.add("typing-active");

  if (clearFirstWithSelect && el.value.length > 0) {
    el.value = "[" + el.value + "]";
    await simWait(220, token);
    el.value = "|";
    await simWait(140, token);
  }

  let current = "";
  for (let i = 0; i < newText.length; i++) {
    if (token !== simToken || simManualMode) throw new Error("stopped");
    current += newText[i];
    el.value = current + "|";
    el.dispatchEvent(new Event("input"));
    await simWait(charDelay, token);
  }

  await simWait(140, token);
  el.value = current;
  el.classList.remove("typing-active");
}

function simSelectTab(tab) {
  ["order", "catalog", "receipt", "zap"].forEach(name => {
    const btn = document.getElementById("simTab" + name.charAt(0).toUpperCase() + name.slice(1));
    const pane = document.getElementById("simPane" + name.charAt(0).toUpperCase() + name.slice(1));
    if (btn) btn.classList.toggle("active", name === tab);
    if (pane) pane.style.display = name === tab ? "block" : "none";
  });
  if (tab === "receipt") renderSimReceiptBox();
  if (tab === "zap") renderSimZapBox();
}

function simSyncPromoSwitch() {
  const checked = document.getElementById("simPromoSwitch").checked;
  document.getElementById("simPromoBox").classList.toggle("active", checked);
  const inputsDiv = document.getElementById("simPromoInputs");
  inputsDiv.style.opacity = checked ? "1" : "0.45";
  inputsDiv.style.pointerEvents = checked ? "auto" : "none";
}

function simChooseCatalogItem(name) {
  const p = simProducts.find(item => item.name === name);
  if (!p) return;
  document.getElementById("simInputProd").value = p.name;
  document.getElementById("simInputPrice").value = p.price.toFixed(2);
  document.getElementById("simAcList").classList.remove("open");

  const sw = document.getElementById("simPromoSwitch");
  sw.checked = false;
  document.getElementById("simDiscountVal").value = p.promo ? p.promo.toFixed(2) : "";
  simSyncPromoSwitch();
}

function simCommitAddItem() {
  const name = document.getElementById("simInputProd").value.replace(/\|/g, "").trim();
  const qty = parseFloat(document.getElementById("simInputQty").value.replace(/\|/g, "").replace(",", ".")) || 1;
  const price = parseFloat(document.getElementById("simInputPrice").value.replace(/\|/g, "").replace(",", ".")) || 0;
  const promoOn = document.getElementById("simPromoSwitch").checked;
  const promoPrice = parseFloat(document.getElementById("simDiscountVal").value.replace(",", ".")) || 0;

  if (!name || price <= 0) return;

  const unitNet = (promoOn && promoPrice > 0 && promoPrice < price) ? promoPrice : price;
  simCart.push({ name, qty, price, unitNet, promoOn: promoOn && promoPrice > 0 && promoPrice < price });

  document.getElementById("simInputProd").value = "";
  document.getElementById("simInputQty").value = "1";
  document.getElementById("simInputPrice").value = "";
  document.getElementById("simDiscountVal").value = "";
  document.getElementById("simPromoSwitch").checked = false;
  simSyncPromoSwitch();
  renderSimCart();
}

function renderSimCart() {
  const container = document.getElementById("simItemsContainer");
  document.getElementById("simPill1Count").textContent = `(${simCart.length})`;

  if (simCart.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:10px 0; font-size:0.78rem;">Nenhum item adicionado para este cliente ainda.</div>';
    document.getElementById("simGrossVal").textContent = "R$ 0,00";
    document.getElementById("simDiscRow").style.display = "none";
    document.getElementById("simFinalVal").textContent = "R$ 0,00";
    return;
  }

  let grossTotal = 0;
  let netTotal = 0;

  container.innerHTML = simCart.map((it, idx) => {
    const g = it.qty * it.price;
    const n = it.qty * it.unitNet;
    grossTotal += g;
    netTotal += n;

    return `
      <div class="item-row">
        <div>
          <div class="item-title">
            <span>${it.name}</span>
            ${it.promoOn ? `<span class="badge-promo">Promo ${formatBRL(it.unitNet)}/un (ON)</span>` : ""}
          </div>
          <div class="item-meta">${it.qty}x ${formatBRL(it.price)}</div>
        </div>
        <div class="item-right">
          <div>
            ${g > n ? `<span class="item-old-price">${formatBRL(g)}</span>` : ""}
            <span class="item-price">${formatBRL(n)}</span>
          </div>
          <button type="button" class="btn-icon" data-sim-del="${idx}">✕</button>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll("[data-sim-del]").forEach(b => {
    b.addEventListener("click", () => {
      simCart.splice(parseInt(b.dataset.simDel, 10), 1);
      renderSimCart();
    });
  });

  const disc = grossTotal - netTotal;
  document.getElementById("simGrossVal").textContent = formatBRL(grossTotal);
  document.getElementById("simFinalVal").textContent = formatBRL(netTotal);

  if (disc > 0) {
    document.getElementById("simDiscRow").style.display = "flex";
    document.getElementById("simDiscVal").textContent = `- ${formatBRL(disc)}`;
  } else {
    document.getElementById("simDiscRow").style.display = "none";
  }
}

function renderSimCatalogBox() {
  document.getElementById("simCatBadge").textContent = simProducts.length;
  const list = document.getElementById("simCatListContainer");
  list.innerHTML = simProducts.map(p => `
    <div class="item-row">
      <div>
        <div class="item-title">${p.name}</div>
        <div class="item-meta">Normal: <strong>${formatBRL(p.price)}</strong> ${p.promo ? `• Promoção: <strong style="color:#b45309;">${formatBRL(p.promo)}</strong>` : ""}</div>
      </div>
      <button type="button" class="btn-secondary" style="padding:4px 9px; font-size:0.74rem;" data-sim-use="${p.name}">Usar</button>
    </div>
  `).join("");

  list.querySelectorAll("[data-sim-use]").forEach(b => {
    b.addEventListener("click", () => {
      simSelectTab("order");
      simChooseCatalogItem(b.dataset.simUse);
    });
  });
}

function renderSimReceiptBox() {
  const itemsToShow = simCart.length ? simCart : [{ name: "Cimento CP II 50kg", qty: 10, price: 36.90, unitNet: 33.90, promoOn: true }];
  let gross = 0, net = 0;
  const rows = itemsToShow.map((it, idx) => {
    const g = it.qty * it.price;
    const n = it.qty * it.unitNet;
    gross += g;
    net += n;
    return `
      <tr>
        <td>0${idx + 1}</td>
        <td><strong>${it.name}</strong><br/>${it.qty} x ${formatBRL(it.price)} ${g > n ? `<em>(Promo: -${formatBRL(g - n)})</em>` : ""}</td>
        <td class="receipt-right"><strong>${formatBRL(n)}</strong></td>
      </tr>
    `;
  }).join("");

  document.getElementById("simReceiptBox").innerHTML = `
    <div class="receipt-center"><strong>DEPÓSITO SÃO JOSÉ</strong><br/>CNPJ: 12.345.678/0001-90 • Tel: (31) 99999-0000</div>
    <div class="receipt-divider"></div>
    <div class="receipt-center"><strong>COMPROVANTE DE PEDIDO #4083</strong><br/><span style="font-size:0.65rem;">DOCUMENTO AUXILIAR - SEM VALOR FISCAL</span></div>
    <div class="receipt-divider"></div>
    <div>Cliente: <strong>João Pedro (Obra Centro)</strong> • Atendente: Balcão 1</div>
    <div class="receipt-divider"></div>
    <table class="receipt-table">
      <thead><tr><th>#</th><th>DESCRIÇÃO / QTD x UNIT</th><th class="receipt-right">TOTAL</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="receipt-divider"></div>
    <div style="display:flex; justify-content:space-between;"><span>Subtotal Bruto:</span><span>${formatBRL(gross)}</span></div>
    ${gross > net ? `<div style="display:flex; justify-content:space-between;"><span>Descontos Promo:</span><span>-${formatBRL(gross - net)}</span></div>` : ""}
    <div style="display:flex; justify-content:space-between; font-weight:700; font-size:0.84rem; margin-top:3px;"><span>TOTAL A PAGAR:</span><span>${formatBRL(net)}</span></div>
    <div class="receipt-divider"></div>
    <div class="receipt-center" style="margin-top:8px;">_________________________<br/>Assinatura / Conferência</div>
  `;
}

function renderSimZapBox() {
  const itemsToShow = simCart.length ? simCart : [{ name: "Cimento CP II 50kg", qty: 10, price: 36.90, unitNet: 33.90, promoOn: true }];
  let net = 0;
  const lines = itemsToShow.map(it => {
    const sub = it.qty * it.unitNet;
    net += sub;
    return `• ${it.qty}x ${it.name} — ${formatBRL(sub)} ${it.promoOn ? "<em>(Promo)</em>" : ""}`;
  }).join("<br/>");

  document.getElementById("simZapBox").innerHTML = `
    <strong>*DEPÓSITO SÃO JOSÉ*</strong><br/>
    Pedido #4083 • Cliente: João Pedro (Obra Centro)<br/>
    ------------------------------<br/>
    ${lines}<br/>
    ------------------------------<br/>
    <strong>*TOTAL FINAL: ${formatBRL(net)}*</strong>
  `;
}

function activateUserControl() {
  if (simManualMode) return;
  simManualMode = true;
  simToken++;
  document.getElementById("simPointer").style.opacity = "0";
  document.getElementById("simAcList").classList.remove("open");
  document.querySelectorAll(".typing-active").forEach(el => {
    el.value = el.value.replace(/\|/g, "").replace(/^\[|\]$/g, "");
    el.classList.remove("typing-active");
  });
  const badge = document.getElementById("simModeBadge");
  badge.textContent = "MODO MANUAL";
  badge.classList.add("manual");
  const btn = document.getElementById("btnToggleSimControl");
  btn.textContent = "Retomar demonstração";
  btn.classList.add("active-manual");
  document.getElementById("simNarratorLabel").textContent = "Você está no controle! Digite produtos, altere quantidades ou teste o cupom.";
  document.getElementById("simStepCounter").textContent = "Livre";
}

document.getElementById("simViewport").addEventListener("click", activateUserControl);
document.getElementById("btnToggleSimControl").addEventListener("click", () => {
  if (!simManualMode) {
    activateUserControl();
  } else {
    simManualMode = false;
    const badge = document.getElementById("simModeBadge");
    badge.textContent = "AO VIVO";
    badge.classList.remove("manual");
    const btn = document.getElementById("btnToggleSimControl");
    btn.textContent = "Testar eu mesmo";
    btn.classList.remove("active-manual");
    startRealisticDemo();
  }
});

document.getElementById("simTabOrder").addEventListener("click", () => simSelectTab("order"));
document.getElementById("simTabCatalog").addEventListener("click", () => simSelectTab("catalog"));
document.getElementById("simTabReceipt").addEventListener("click", () => simSelectTab("receipt"));
document.getElementById("simTabZap").addEventListener("click", () => simSelectTab("zap"));
document.getElementById("simNewClientBtn").addEventListener("click", () => simSelectTab("catalog"));
document.getElementById("simBtnGoReceipt").addEventListener("click", () => simSelectTab("receipt"));
document.getElementById("simBtnGoZap").addEventListener("click", () => simSelectTab("zap"));
document.getElementById("simBackFromReceipt").addEventListener("click", () => simSelectTab("order"));
document.getElementById("simZapFromReceipt").addEventListener("click", () => simSelectTab("zap"));
document.getElementById("simBackFromZap").addEventListener("click", () => simSelectTab("order"));
document.getElementById("simPromoSwitch").addEventListener("change", simSyncPromoSwitch);
document.getElementById("simBtnAdd").addEventListener("click", simCommitAddItem);

document.getElementById("simInputProd").addEventListener("input", (e) => {
  const cleanTerm = (e.target.value || "").replace(/\|/g, "").toLowerCase().trim();
  const list = document.getElementById("simAcList");
  if (!cleanTerm) {
    list.classList.remove("open");
    return;
  }
  const matches = simProducts.filter(p => p.name.toLowerCase().includes(cleanTerm));
  if (matches.length === 0) {
    list.classList.remove("open");
    return;
  }
  list.innerHTML = matches.map((p, idx) => `
    <div class="autocomplete-item ${idx === 0 ? "selected" : ""}" id="simAcOpt-${idx}" data-sim-pick="${p.name}">
      <span style="font-weight:600;">${p.name}</span>
      <div style="text-align:right; font-size:0.74rem;">
        <span>${formatBRL(p.price)}</span>
        ${p.promo ? `<span style="color:#b45309; font-weight:700; display:block;">Promo: ${formatBRL(p.promo)}</span>` : ""}
      </div>
    </div>
  `).join("");
  list.classList.add("open");

  list.querySelectorAll("[data-sim-pick]").forEach(el => {
    el.addEventListener("click", () => simChooseCatalogItem(el.dataset.simPick));
  });
});

document.getElementById("simBtnSaveProduct").addEventListener("click", () => {
  const name = document.getElementById("simCatInputName").value.replace(/\|/g, "").trim();
  const price = parseFloat(document.getElementById("simCatInputPrice").value.replace(/\|/g, "").replace(",", ".")) || 0;
  const promoRaw = document.getElementById("simCatInputPromo").value.replace(/\|/g, "").replace(",", ".");
  const promo = promoRaw !== "" ? parseFloat(promoRaw) : null;
  if (!name || price <= 0) return;

  simProducts.unshift({ name, price, promo });
  document.getElementById("simCatInputName").value = "";
  document.getElementById("simCatInputPrice").value = "";
  document.getElementById("simCatInputPromo").value = "";
  renderSimCatalogBox();
});

async function startRealisticDemo() {
  const token = ++simToken;
  while (token === simToken && !simManualMode) {
    try {
      simCart = [];
      renderSimCatalogBox();
      renderSimCart();
      simSelectTab("order");
      document.getElementById("simInputProd").value = "";
      document.getElementById("simInputQty").value = "1";
      document.getElementById("simInputPrice").value = "";
      document.getElementById("simPromoSwitch").checked = false;
      simSyncPromoSwitch();

      document.getElementById("simNarratorLabel").textContent = "1. Digitando produto no balcão (busca automática no catálogo)...";
      document.getElementById("simStepCounter").textContent = "1/5";
      await movePointerTo("simInputProd", "text", true, token);
      await typeRealistically("simInputProd", "cim", false, 120, token);
      await simWait(600, token);

      await movePointerTo("simAcOpt-0", "hand", true, token);
      simChooseCatalogItem("Cimento CP II 50kg");

      document.getElementById("simNarratorLabel").textContent = "2. Selecionando quantidade, ativando promoção e lançando...";
      document.getElementById("simStepCounter").textContent = "2/5";
      await movePointerTo("simInputQty", "text", true, token);
      await typeRealistically("simInputQty", "10", true, 130, token);

      await movePointerTo("simPromoBox", "hand", true, token);
      document.getElementById("simPromoSwitch").checked = true;
      simSyncPromoSwitch();
      await simWait(550, token);

      await movePointerTo("simBtnAdd", "hand", true, token);
      simCommitAddItem();
      await simWait(600, token);

      document.getElementById("simNarratorLabel").textContent = "3. Adicionando segundo item ao mesmo cliente...";
      document.getElementById("simStepCounter").textContent = "3/5";
      await movePointerTo("simInputProd", "text", true, token);
      await typeRealistically("simInputProd", "areia", false, 95, token);
      await simWait(500, token);
      await movePointerTo("simAcOpt-0", "hand", true, token);
      simChooseCatalogItem("Areia Média Lavada (m³)");

      await movePointerTo("simInputQty", "text", true, token);
      await typeRealistically("simInputQty", "2", true, 130, token);

      await movePointerTo("simBtnAdd", "hand", true, token);
      simCommitAddItem();
      await simWait(850, token);

      document.getElementById("simNarratorLabel").textContent = "4. Gerando Comprovante / Cupom para impressão ou conferência...";
      document.getElementById("simStepCounter").textContent = "4/5";
      await movePointerTo("simBtnGoReceipt", "hand", true, token);
      simSelectTab("receipt");
      await simWait(2300, token);

      document.getElementById("simNarratorLabel").textContent = "5. Enviando orçamento formatado direto no WhatsApp do cliente...";
      document.getElementById("simStepCounter").textContent = "5/5";
      await movePointerTo("simTabZap", "hand", true, token);
      simSelectTab("zap");
      await simWait(2400, token);
    } catch (_) {
      break;
    }
  }
}

startRealisticDemo();
