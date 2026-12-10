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

// Avalia se a promoção está ativa agora (por chave manual OU dentro da janela agendada no calendário)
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

// Botões de "Limpar Agenda / Datas" no Admin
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

// Verifica a agenda automaticamente a cada 10 segundos para ativar/encerrar promoções no horário exato
setInterval(() => {
  applySiteConfigToLanding(savedSiteConfig);
  if (isAdminUser && !temAlteracoesNaoSalvas) {
    refreshAdminScheduleBadges(savedSiteConfig);
  }
}, 10000);
