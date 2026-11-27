export type Translations = {
  lang: { label: string; short: string }
  nav: {
    home: string; download: string; hallOfFame: string; login: string; register: string
    dashboard: string; discord: string
  }
  downloadPage: {
    kicker: string; title: string; description: string; linkLabel: string
    provider: string; note: string; support: string; stepsLabel: string; steps: string[]
  }
  hallOfFame: {
    kicker: string; title: string
    searchLabel: string; searchPlaceholder: string
    loading: string; empty: string
    colPosition: string; colClass: string; colPlayer: string
    colPoints: string; mvpLabel: string; colWins: string; colLosses: string
    tabGeneral: string; tabMonthly: string; monthlyUnavailable: string
    royalTitle: string; royalSubtitle: string; ascensionTitle: string; ascensionSubtitle: string; vacantPosition: string
    recordsTitle: string; recordsSubtitle: string; recordsNone: string
    recordCategories: { kill: string; damage: string; altar_damage: string; cure: string; score: string }
  }
  underConstruction: { title: string; description: string; backHome: string }
  auth: {
    email: string; emailPlaceholder: string; password: string
    newPassword: string; confirmPassword: string; confirmNewPassword: string
    passwordPlaceholder: string; newPasswordPlaceholder: string
    confirmNewPasswordPlaceholder: string
    recaptchaRequired: string; recaptchaLoadFailed: string; recaptchaRetry: string
    passwordRequirements: string; passwordRuleMin: string; passwordRuleLetter: string
    passwordRuleNumber: string; passwordRuleNotIdentifier: string; passwordInvalidSymbol: string
  }
  login: {
    title: string; subtitle: string; forgotPassword: string
    submit: string; submitting: string; noAccount: string; signUp: string
    resendEmail: string; resending: string
    resendIn: string; resendSuccess: string
    verifyCodeInstruction: string; verifyCodeLabel: string; verifyCodeButton: string
    verifyCodeSubmitting: string; verifyCodeSuccess: string; verifyCodeError: string
  }
  register: {
    title: string; subtitle: string; usernameLabel: string; usernamePlaceholder: string
    usernameLowercaseNotice: string
    confirmPasswordLabel: string; confirmPasswordPlaceholder: string
    terms1: string; termsLink: string; terms2: string; privacyLink: string
    submit: string; submitting: string; hasAccount: string; signIn: string
    errors: {
      generic: string; emailAlreadyExists: string; gameLoginPending: string
      gameLoginLinked: string; pendingVerification: string; invalidData: string
      recaptcha: string; emailDeliveryFailed: string; verificationRequired: string
      unknown: string; invalidOrExpiredToken: string; rateLimit: string
      emailAlreadyVerified: string; recaptchaExecutionFailed: string
      recaptchaUnavailable: string; recaptchaExpired: string
      passwordMatchesIdentifier: string; passwordFormatInvalid: string
      passwordConfirmationMismatch: string; invalidEmail: string
    }
    verification: { resendCode: string; pendingTitle: string; pendingDescription: string }
  }
  recaptchaChallenge: {
    title: string; instruction: string; codeLabel: string; codePlaceholder: string
    verifyButton: string; verifying: string; invalidCode: string; expired: string
    restart: string; restarting: string; expiresIn: string
  }
  verifyEmail: {
    title: string; subtitle: string; codeLabel: string; codePlaceholder: string
    submit: string; submitting: string; resend: string; resending: string
    resendIn: string; backToLogin: string; loading: string; codeSent: string
    emailSuccess: string; tokenInvalid: string; noEmail: string
    noEmailCode: string; codeInvalid: string
    resumeHint: string; resumeRegistration: string
  }
  forgotPassword: {
    title: string; subtitle: string; submit: string; submitting: string
    rememberPassword: string; backToLogin: string
  }
  resetPassword: {
    title: string; subtitle: string; passwordLabel: string; passwordPlaceholder: string
    confirmLabel: string; confirmPlaceholder: string; submit: string
    submitting: string; backToLogin: string; invalidToken: string
    passwordInvalid: string; genericError: string
    expired: string; alreadyUsed: string; success: string; goToLogin: string
    redirecting: string; requestNewLink: string
  }
  panel: {
    validating: string; playerArea: string; userPanel: string; logout: string
    loggingOut: string; menuLabel: string
    nav: {
      panel: string; store: string; charges: string; rewards: string; dailyLogin: string
      battlePass: string; integrations: string; news: string; wiki: string; support: string; alchemy: string
    }
    homeLink: string; loading: string; loadError: string
    dashboardKicker: string; dashboardTitle: string; dashboardSubtitle: string
    sessionAuthenticated: string; blocked: string; active: string
    pending: string; verified: string; emailPending: string
    dashboard: {
      title: string; subtitle: string; account: string; accountActive: string
      accountPending: string; accountRestricted: string; accountGood: string
      accountVerifyEmail: string; accountLimited: string; verification: string
      scale: string; points: string; cycleCurrent: string; characters: string
      yourCharacters: string; noCharacters: string; shortcuts: string
      quickAccess: string; viewScale: string; viewScaleDescription: string
      storeDescription: string; dailyLoginDescription: string
      battlePassDescription: string; retry: string; loadingLabel: string
      preferences: string
    }
  }
  integrations: {
    title: string; subtitle: string; description: string; discord: string
    status: string; connected: string; notConnected: string
    connect: string; reconnect: string; disconnect: string; disconnecting: string
    unlockDailyLogin: string; connectedSuccess: string; disconnectedSuccess: string
    connectError: string; discordAlreadyLinked: string; disconnectConfirm: string; loading: string
  }
  charges: {
    title: string; subtitle: string; loading: string; loadError: string; empty: string; retry: string
    order: string; package: string; royalCoin: string; amount: string; createdAt: string; expiresAt: string
    status: string; action: string; previous: string; next: string; page: string; of: string
    opening: string; openPix: string; pixCharge: string
    statuses: Record<string, string>
  }
  store: {
    kicker: string; title: string; subtitle: string; loading: string; loadError: string
    noPackages: string; retry: string; createError: string
    emailNotVerified: string; resendVerification: string
    orderCreated: string; orderPaid: string; orderWaiting: string; orderCreatedNote: string; reusedExistingCharge: string
    packageLabel: string; royalCoinLabel: string; valueLabel: string; statusLabel: string; bonusLabel: string
    pixCopiaECola: string; copyPix: string; pixCopied: string
    simulatePayment: string; simulating: string; simulateError: string
    confirm: string; closeOrder: string; pixWaiting: string; paidDescription: string; pixClosed: string
    buy: string; buying: string
    orderSummaryLabel: string; pixQrAlt: string
    purchaseConfirmationTitle: string; purchaseConfirmationDescription: string; cancel: string
    continue: string; generatingPix: string
    couponLabel: string; couponPlaceholder: string; couponApply: string; couponApplying: string; couponRemove: string; couponOriginalPrice: string; couponDiscount: string; couponFinalPrice: string; couponApplied: string; couponInvalid: string; couponExpired: string; couponInactive: string; couponAlreadyUsed: string; couponInUse: string; couponNotApplicable: string; couponRateLimited: string; couponError: string
  }
  rewards: {
    loadError: string; loading: string
    scaleKicker: string; scaleTitle: string; scaleDescription: string
    youtubeNote: string; youtubeLinkLabel: string
    noScaleData: string; claimSuccess: string; claimError: string
    retryButton: string; scaleCycleNote: string
    progressTitle: string; progressSummary: string; progressNote: string
    nextRank: string; missing: string
    statusLocked: string; statusEligible: string; statusClaimed: string
    statusDeliveryPending: string; statusDelivered: string
    goal: string; itemsInBox: string; itemInBox: string
    rewardBox: string; viewRewards: string; claimBox: string; claiming: string
    rewardsOf: string; metaLabel: string; boxPreview: string
    missingToUnlock: string; itemsInsideBox: string
    quantityLabel: string; closeButton: string; registeringClaim: string
    closeModalLabel: string; scaleGridLabel: string
    publicSubtitle: string; loginNotice: string; pointsAccumulated: string
    missingNextRank: string; rankLabel: string; scaleLabel: string; requiredPoints: string
    viewBoxItems: string; claim: string; claimingShort: string
    defaultOption: string; chooseReward: string; possibleRewards: string
    viewAll: string; confirmReward: string; definitiveChoice: string
    cannotChangeChoice: string; boxContents: string; itemNotFound: string
    selectedOption: string; rewardOption: string; boxItemId: string
    previousOption: string; nextOption: string
    emptyBoxContents: string; cancel: string; confirmChoice: string
    items: Record<string, string>
  }
  dailyLogin: {
    kicker: string; title: string; layoutSubtitle: string; subtitle: string
    progressLabel: string; daysLabel: string
    currentRewardKicker: string; dayLabel: string; claimFeatured: string
    claim: string; claiming: string; quantity: string; gridLabel: string
    claimSuccess: string; claimError: string; loading: string; loadError: string
    retry: string; discordRequired: string; connectDiscord: string
    states: { claimed: string; available: string; locked: string }
    errors: {
      gameAccountNotLinked: string; discordNotLinked: string; seasonNotFound: string
      alreadyClaimed: string; rewardLocked: string; seasonClosed: string
    }
    rewards: Record<string, string>
  }
  wikiRoyal: {
    backToWiki: string
  }
  battlePass: {
    kicker: string; title: string; layoutSubtitle: string; subtitle: string
    currentLevel: string; levelXp: string; levelLabel: string
    premiumTitle: string; premiumProductTitle: string; premiumText: string; activatePremium: string
    premiumDemoMessage: string; premiumActive: string; premiumPending: string
    premiumPriceLabel: string; buyPremium: string; premiumResumePayment: string; premiumPendingPayment: string
    premiumPaymentHeld: string; premiumPaymentCheckUnavailable: string; premiumProcessing: string
    premiumUnavailable: string; premiumProviderUnavailable: string; catalogIncomplete: string; maintenance: string; tabsLabel: string
    freeTab: string; premiumTab: string; claim: string; claimSuccess: string
    claimError: string; loading: string; retry: string
    connectDiscordTitle: string; connectDiscordText: string; connectDiscord: string
    discordRequired: string; discordDisconnected: string; reconnectDiscord: string
    xpDiscordRequired: string; claimDiscordRequired: string
    start: string; starting: string; startedSuccess: string; startError: string
    alreadyStarted: string; notStarted: string; startDescription: string
    startRequiresDiscord: string; notStartedAction: string
    premiumRequired: string; gameAccountRequired: string; locked: string
    infoTitle: string; infoItems: string[]
    states: {
      claimed: string; available: string; locked: string; 'premium-required': string
    }
    rewards: Record<string, string>
  }
  admin: {
    [key: string]: string
    menuLabel: string; brandShort: string; brandTitle: string
    baseLink: string; usersLink: string; ordersLink: string
    gameDeliveriesLink: string; auditLogsLink: string
    playerPanelLink: string; signOut: string; signingOut: string
    administrationLabel: string; panelTitle: string
    validating: string; accessDenied: string
    baseKicker: string; baseTitle: string; baseSubtitle: string
    sessionKicker: string; sessionTitle: string
    statusLabel: string; authorized: string; roleLabel: string
    usersKicker: string; usersTitle: string; usersSubtitle: string
    usersLoading: string; usersEmpty: string
    idLabel: string; nameLabel: string; emailLabel: string
    emailVerifiedLabel: string; roleUserLabel: string; statusUserLabel: string
    createdAtLabel: string; lastLoginLabel: string; yesLabel: string; noLabel: string
    ordersKicker: string; ordersTitle: string; ordersSubtitle: string
    ordersLoading: string; ordersEmpty: string
    orderNumberLabel: string; packageLabel: string; amountLabel: string
    orderStatusLabel: string; paidAtLabel: string
    deliveriesKicker: string; deliveriesTitle: string; deliveriesSubtitle: string
    deliveriesLoading: string; deliveriesEmpty: string
    typeLabel: string; deliveryStatusLabel: string; attemptsLabel: string
    deliveredAtLabel: string; lastErrorLabel: string
    auditKicker: string; auditTitle: string; auditSubtitle: string
    auditLoading: string; auditEmpty: string
    eventTypeLabel: string; actorLabel: string; successLabel: string
    reasonLabel: string; userLabel: string; orderLabel: string
    noDataLabel: string; loadError: string
    championsLink: string
    championsKicker: string; championsTitle: string; championsSubtitle: string
    championsLoading: string; championsEmpty: string
    championMonthLabel: string; championYearLabel: string; championViewButton: string
    championPositionLabel: string; championPlayerLabel: string; championClassLabel: string
    championPointsLabel: string; championWinsLabel: string; championLossesLabel: string
    championMvpsLabel: string; championPeriodLabel: string
  }
  home: {
    featuredClass: string; createAccount: string; signIn: string; download: string
    panelFallback: string; panelPrefix: string; prevClass: string; nextClass: string
    heroEyebrow: string; heroTitle: string; heroSubtitle: string; heroActionsLabel: string
    heroPanelLabel: string; heroPanelKicker: string; heroPanelTitle: string; heroPanelText: string
    continueLabel: string; rewardsCta: string; rewardsGuestCta: string; adminCta: string
    introEyebrow: string; introTitle: string; introText: string
    introFeatures: Array<{ title: string; text: string }>
    newsEyebrow: string; newsTitle: string; newsSubtitle: string; newsPlaceholderAction: string
    newsItems: Array<{ category: string; date: string; title: string; summary: string }>
    newsReadDiscord: string; newsJoinDiscord: string; newsDiscordMembershipNotice: string; newsLoading: string; newsEmpty: string; newsLoadError: string
    newsPrevious: string; newsNext: string; newsPage: string; announcementLabel: string; eventLabel: string; newsFilterAll: string
    videosEyebrow: string; videosTitle: string; videosSubtitle: string; videoPrevious: string; videoNext: string
    videosEmpty: string; videosLoading: string; videosLoadError: string
    downloadEyebrow: string; downloadTitle: string; downloadText: string; downloadCta: string; discordCta: string
    classesEyebrow: string; classesTitle: string; classesSubtitle: string; classSelectorLabel: string; classSelectorItemLabel: string
    rewardsEyebrow: string; rewardsTitle: string; rewardsText: string; rewardsTrackLabel: string
    rewardSteps: Array<{ eyebrow: string; title: string; text: string }>
    rankingEyebrow: string; rankingTitle: string; rankingText: string; rankingPodiumLabel: string; rankingCta: string
    rankingCards: Array<{ eyebrow: string; title: string; text: string }>
    communityEyebrow: string; communityTitle: string; communityText: string
  }
  alchemy: Record<'navLabel' | 'title' | 'subtitle' | 'intro' | 'searchLabel' | 'searchPlaceholder' | 'searchHint' | 'searchEmpty' | 'searchError' | 'searching' | 'pickHint' | 'selectedItem' | 'cancelSelection' | 'round' | 'slot' | 'emptySlot' | 'quantity' | 'quantityInvalid' | 'changeItem' | 'clearSlot' | 'clearRound' | 'clearAll' | 'clearAllConfirm' | 'progress' | 'missing' | 'saveTxt' | 'saving' | 'saved' | 'saveCancelled' | 'draftSaved' | 'draftUnavailable' | 'dragHint' | 'txtTitle' | 'txtDate' | 'txtRound' | 'txtSlot', string>
  validation: {
    emailRequired: string; emailInvalid: string; passwordRequired: string
    passwordStrength: string; passwordConfirmation: string; username: string
  }
  terms: { title: string }
  privacy: { title: string }
  languageSwitcher: { label: string }
  season: { christmas: Record<'heroSubtitle' | 'ribbon' | 'countdown' | 'countdownOne' | 'today' | 'holidays', string> }
}
const ptBR: Translations = {
  lang: { label: 'Português (Brasil)', short: 'PT' },

  nav: {
    home: 'Home',
    download: 'Download',
    hallOfFame: 'Hall da Fama',
    login: 'Login',
    register: 'Registro',
    dashboard: 'Painel',
    discord: 'Discord',
  },

  downloadPage: {
    kicker: 'Cliente do servidor',
    title: 'Baixar Grand Fantasia Royal',
    description: 'Escolha um dos servidores abaixo para baixar o jogo.',
    linkLabel: 'Link',
    provider: 'Google Drive',
    note: 'Se um dos links estiver indisponível ou lento, utilize outro link.',
    support: 'Suporte no Discord',
    stepsLabel: 'Instruções de instalação',
    steps: [
      'Escolha um dos espelhos oficiais e baixe o cliente do Grand Fantasia Royal.',
      'Após baixar, extraia os arquivos em uma pasta de sua preferência.',
      'Execute o launcher/cliente conforme as instruções do servidor.',
    ],
  },

  hallOfFame: {
    kicker: 'Ranking PvP',
    title: 'Hall da Fama',
    searchLabel: 'Buscar personagem',
    searchPlaceholder: 'Nome do personagem',
    loading: 'Carregando ranking...',
    empty: 'Nenhum jogador encontrado.',
    colPosition: '#',
    colClass: 'Classe',
    colPlayer: 'Personagem',
    colPoints: 'Pontos',
    mvpLabel: 'MVP',
    colWins: 'Vitórias',
    colLosses: 'Derrotas',
    tabGeneral: 'Ranking Geral',
    tabMonthly: 'Ranking do Mês',
    monthlyUnavailable: 'O ranking mensal estará disponível após o dia 4 de cada mês.',
    royalTitle: 'Ranking Royal',
    royalSubtitle: 'A elite da arena nesta temporada.',
    ascensionTitle: 'Ascensão',
    ascensionSubtitle: 'Guerreiros próximos de conquistar o Ranking Royal.',
    vacantPosition: 'Posição aguardando desafiante',
    recordsTitle: 'Recordes',
    recordsSubtitle: 'Marcas de todos os tempos numa única partida. Ficam até alguém superar.',
    recordsNone: 'Sem recorde ainda',
    recordCategories: { kill: 'Recorde de kills', damage: 'Maior dano em player', altar_damage: 'Maior dano no cristal', cure: 'Maior cura', score: 'Maior pontuação' },
  },
  underConstruction: {
    title: 'Em Construção',
    description: 'Esta funcionalidade está desativada durante o período de beta e será liberada em breve.',
    backHome: 'Voltar para Home',
  },

  auth: {
    email: 'E-mail',
    emailPlaceholder: 'seuemail@exemplo.com',
    password: 'Senha',
    newPassword: 'Nova senha',
    confirmPassword: 'Confirmar senha',
    confirmNewPassword: 'Confirmar nova senha',
    passwordPlaceholder: 'Sua senha',
    newPasswordPlaceholder: 'Nova senha',
    confirmNewPasswordPlaceholder: 'Repita a nova senha',
    recaptchaRequired: 'Confirme o reCAPTCHA antes de continuar.',
    recaptchaLoadFailed: 'Não foi possível verificar, recarregue a página e tente novamente.',
    recaptchaRetry: 'Tentar novamente',
    passwordRequirements: 'Requisitos da senha',
    passwordRuleMin: 'Entre 8 e 20 caracteres',
    passwordRuleLetter: 'Pelo menos uma letra (a-z ou A-Z)',
    passwordRuleNumber: 'Pelo menos um número (0-9)',
    passwordRuleNotIdentifier: 'Diferente do login e do e-mail',
    passwordInvalidSymbol: 'Os únicos símbolos aceitos são @ e !',
  },

  login: {
    title: 'Login Royal',
    subtitle: 'Entre com seu e-mail e senha para acessar sua conta.',
    forgotPassword: 'Esqueci a senha',
    submit: 'Login',
    submitting: 'Entrando...',
    noAccount: 'Não tem uma conta?',
    signUp: 'Cadastre-se',
    resendEmail: 'Reenviar e-mail',
    resending: 'Reenviando...',
    resendIn: 'Reenviar em',
    resendSuccess: 'Código reenviado. Verifique seu e-mail.',
    verifyCodeInstruction: 'Digite o código enviado para seu e-mail.',
    verifyCodeLabel: 'Código de verificação',
    verifyCodeButton: 'Verificar código',
    verifyCodeSubmitting: 'Verificando...',
    verifyCodeSuccess: 'Código verificado com sucesso. Agora você já pode fazer login.',
    verifyCodeError: 'Código inválido, expirado ou já utilizado.',
  },

  register: {
    title: 'Registro Royal',
    subtitle: 'Crie sua GF Royal Account para começar sua jornada.',
    usernameLabel: 'Nome de usuário',
    usernamePlaceholder: 'royalplayer',
    usernameLowercaseNotice: 'Convertemos para minúsculas: o login do jogo diferencia maiúsculas de minúsculas.',
    confirmPasswordLabel: 'Confirmar senha',
    confirmPasswordPlaceholder: 'Repita a senha',
    terms1: 'Li e aceito os',
    termsLink: 'Termos de Uso',
    terms2: 'e a',
    privacyLink: 'Política de Privacidade',
    submit: 'Registrar',
    submitting: 'Criando conta...',
    hasAccount: 'Já tem uma conta?',
    signIn: 'Entrar',
    errors: {
      generic: 'Não foi possível criar a conta com os dados informados.',
      emailAlreadyExists: 'Não foi possível criar a conta com os dados informados.',
      gameLoginPending: 'Este login do jogo está reservado por um cadastro pendente.',
      gameLoginLinked: 'Este login do jogo já está vinculado a uma conta.',
      pendingVerification: 'Sua conta já foi criada e está aguardando verificação de e-mail.',
      invalidData: 'Revise os dados informados e tente novamente.',
      recaptcha: 'Não foi possível concluir a verificação de segurança.',
      recaptchaExecutionFailed: 'Não foi possível iniciar a verificação de segurança. Tente novamente.',
      recaptchaUnavailable: 'O serviço de segurança está temporariamente indisponível.',
      recaptchaExpired: 'A verificação de segurança expirou. Tente novamente.',
      passwordMatchesIdentifier: 'A senha não pode ser igual ao seu login ou e-mail.',
      passwordFormatInvalid: 'A senha não atende aos requisitos.',
      passwordConfirmationMismatch: 'A confirmação de senha deve ser igual à senha.',
      invalidEmail: 'Este endereço de e-mail não é permitido.',
      emailDeliveryFailed: 'Não foi possível enviar o e-mail de verificação. Tente reenviar o código.',
      verificationRequired: 'Verifique seu e-mail para continuar.',
      unknown: 'Não foi possível concluir o cadastro. Tente novamente.',
      invalidOrExpiredToken: 'Código inválido ou expirado.',
      rateLimit: 'Muitas tentativas. Aguarde antes de tentar novamente.',
      emailAlreadyVerified: 'Este e-mail já foi verificado.',
    },
    verification: {
      resendCode: 'Reenviar código',
      pendingTitle: 'Verificação pendente',
      pendingDescription: 'Sua conta já foi criada e está aguardando verificação de e-mail.',
    },
  },

  recaptchaChallenge: {
    title: 'Verificação adicional',
    instruction: 'Detectamos algo incomum e enviamos um código de 6 dígitos para:',
    codeLabel: 'Código de verificação',
    codePlaceholder: '000000',
    verifyButton: 'Verificar código',
    verifying: 'Verificando...',
    invalidCode: 'Código inválido. Confira e tente novamente.',
    expired: 'O código expirou. Recomece para receber um novo.',
    restart: 'Recomeçar',
    restarting: 'Recomeçando...',
    expiresIn: 'Expira em',
  },

  verifyEmail: {
    title: 'Verifique seu e-mail',
    subtitle: 'Digite o código enviado para seu e-mail.',
    codeLabel: 'Código de confirmação',
    codePlaceholder: '000000',
    submit: 'Confirmar e-mail',
    submitting: 'Confirmando...',
    resend: 'Reenviar e-mail',
    resending: 'Reenviando...',
    resendIn: 'Reenviar em',
    backToLogin: 'Voltar ao login',
    loading: 'Validando token de verificação...',
    codeSent: 'Enviamos um código de confirmação para seu e-mail. Confirme para liberar sua conta.',
    emailSuccess: 'E-mail verificado com sucesso.',
    tokenInvalid: 'Token inválido ou expirado.',
    noEmail: 'Informe o e-mail para reenviar a verificação.',
    noEmailCode: 'Informe o e-mail para confirmar o código.',
    codeInvalid: 'Informe o código de confirmação recebido por e-mail.',
    resumeHint: "Não foi possível concluir a verificação? Se seu cadastro foi iniciado há algum tempo, a reserva da conta pode ter expirado. Volte ao cadastro e informe novamente o mesmo e-mail, login e senha para retomar o processo.",
    resumeRegistration: "Retomar cadastro",
  },

  forgotPassword: {
    title: 'Recuperar senha',
    subtitle: 'Informe seu e-mail para receber instruções de recuperação.',
    submit: 'Enviar instruções',
    submitting: 'Enviando...',
    rememberPassword: 'Lembrou a senha?',
    backToLogin: 'Voltar ao login',
  },

  resetPassword: {
    title: 'Redefinir senha',
    subtitle: 'Crie uma nova senha segura para sua conta.',
    passwordLabel: 'Nova senha',
    passwordPlaceholder: 'Nova senha',
    confirmLabel: 'Confirmar nova senha',
    confirmPlaceholder: 'Repita a nova senha',
    submit: 'Redefinir senha',
    submitting: 'Redefinindo...',
    backToLogin: 'Voltar ao login',
    invalidToken: 'Link de redefinição inválido. Solicite um novo link.',
    passwordInvalid: 'A senha não atende aos requisitos de segurança.',
    genericError: 'Não foi possível redefinir sua senha. Tente novamente.',
    expired: 'Este link expirou. Solicite um novo link de redefinição.',
    alreadyUsed: 'Este link já foi utilizado. Sua senha já foi alterada; faça login ou solicite um novo link.',
    success: 'Senha alterada com sucesso. Use a nova senha no site e no jogo.',
    goToLogin: 'Ir para o login',
    redirecting: 'Você será levado ao login em alguns segundos.',
    requestNewLink: 'Solicitar novo link',
  },

  panel: {
    validating: 'Validando sessao...',
    playerArea: 'Area do jogador',
    userPanel: 'Painel do Usuario',
    logout: 'Sair',
    loggingOut: 'Saindo...',
    menuLabel: 'Menu da area logada',
    nav: {
      panel: 'Visao geral',
      store: 'Loja de Royal Coin',
      charges: 'Cobranças',
      rewards: 'Escala de Recompensas',
      dailyLogin: 'Login Diario',
      battlePass: 'Passe de Batalha',
      alchemy: 'Alquimia',
      integrations: 'Integracoes',
      news: 'Noticias',
      wiki: 'Wiki Royal',
      support: 'Suporte',
    },
    homeLink: 'Voltar ao inicio',
    loading: 'Carregando painel...',
    loadError: 'Nao foi possivel carregar os dados do painel.',
    dashboardKicker: 'GF Royal Account',
    dashboardTitle: 'Painel do jogador',
    dashboardSubtitle: 'Acompanhe os dados reais da sua conta, o status de verificacao do e-mail e atalhos informativos da area do jogador.',
    sessionAuthenticated: 'Sessao autenticada',
    blocked: 'Bloqueado',
    active: 'Ativo',
    pending: 'Pendente',
    verified: 'Verificado',
    emailPending: 'E-mail pendente',
    dashboard: {
      title: 'Visao Geral',
      subtitle: 'Seu progresso e recompensas em um so lugar',
      account: 'Conta',
      accountActive: 'Ativa',
      accountPending: 'Pendente',
      accountRestricted: 'Restrita',
      accountGood: 'Conta em bom estado',
      accountVerifyEmail: 'Verifique seu e-mail para liberar todos os recursos',
      accountLimited: 'Algumas funcoes podem estar indisponiveis',
      verification: 'Verificacao',
      scale: 'Escala',
      points: 'pontos',
      cycleCurrent: 'Ciclo atual',
      characters: 'Personagens',
      yourCharacters: 'Seus personagens',
      noCharacters: 'Conecte sua conta do jogo para ver seus personagens',
      shortcuts: 'Atalhos',
      quickAccess: 'Acesso rapido',
      viewScale: 'Ver Escala',
      viewScaleDescription: 'Veja seus ranks e resgates',
      storeDescription: 'Compre Royal Coin via Pix',
      dailyLoginDescription: 'Resgate a proxima visita do mes',
      battlePassDescription: 'Avance pelos 25 niveis da temporada',
      retry: 'Tentar novamente',
      loadingLabel: 'Carregando painel',
      preferences: 'Preferencias do painel',
    },
  },
  integrations: {
    title: 'Integracoes',
    subtitle: 'Gerencie as contas conectadas ao seu perfil Royal.',
    description: 'Use conexoes oficiais para liberar recursos vinculados a comunidade.',
    discord: 'Discord',
    status: 'Status',
    connected: 'Conta conectada',
    notConnected: 'Nao conectado',
    connect: 'Conectar Discord',
    reconnect: 'Reconectar',
    disconnect: 'Desconectar',
    disconnecting: 'Desconectando...',
    unlockDailyLogin: 'Conecte sua conta Discord para liberar o Login Diario.',
    connectedSuccess: 'Conta Discord conectada com sucesso.',
    disconnectedSuccess: 'Conta Discord desconectada.',
    connectError: 'Erro ao conectar Discord.',
    discordAlreadyLinked: 'Este Discord ja esta conectado a outra conta do site.',
    disconnectConfirm: 'Deseja desconectar sua conta Discord?',
    loading: 'Carregando integracoes...',
  },
  charges: {
    title: 'Cobranças', subtitle: 'Acompanhe seus pedidos e reabra uma cobrança Pix ativa.',
    loading: 'Carregando cobranças...', loadError: 'Não foi possível carregar as cobranças.', empty: 'Nenhuma cobrança encontrada.', retry: 'Tentar novamente',
    order: 'Pedido', package: 'Pacote', royalCoin: 'Royal Coin', amount: 'Valor', createdAt: 'Data', expiresAt: 'Vencimento',
    status: 'Status', action: 'Ação', previous: 'Anterior', next: 'Próxima', page: 'Página', of: 'de',
    opening: 'Consultando...', openPix: 'Abrir Pix', pixCharge: 'Cobrança Pix',
    statuses: { approved_held: 'Pagamento retido', pending_payment: 'Pendente', paid: 'Pago', fulfilled: 'Pago', expired: 'Expirado', cancelled: 'Cancelado', refunded: 'Reembolsado', chargeback: 'Chargeback', failed: 'Falhou' },
  },
  store: {
    kicker: 'Loja de Royal Coin',
    title: 'Pacotes para evoluir',
    subtitle: 'Escolha um pacote de Royal Coin. O pedido e criado com seguranca e o pagamento e feito somente via Pix.',
    loading: 'Carregando pacotes...',
    loadError: 'Nao foi possivel carregar os pacotes de Royal Coin. Tente novamente.',
    noPackages: 'Nenhum pacote disponivel no momento.',
    retry: 'Tentar novamente',
    createError: 'Nao foi possivel criar o pedido Pix. Tente novamente.',
    emailNotVerified: 'Verifique seu e-mail antes de comprar Royal Coin.',
    resendVerification: 'Reenviar verificacao',
    orderCreated: 'Pedido criado',
    reusedExistingCharge: 'Você já possui uma cobrança Pix ativa para este pacote. Reabrimos a cobrança existente.',
    orderPaid: 'Pago',
    orderWaiting: 'Aguardando pagamento Pix',
    orderCreatedNote: 'criado com sucesso.',
    packageLabel: 'Pacote',
    royalCoinLabel: 'Royal Coin',
    bonusLabel: 'Bonus',
    valueLabel: 'Valor',
    statusLabel: 'Status',
    pixCopiaECola: 'Pix copia e cola',
    copyPix: 'Copiar codigo Pix',
    pixCopied: 'Codigo Pix copiado.',
    simulatePayment: 'Simular pagamento aprovado',
    simulating: 'Simulando...',
    simulateError: 'Nao foi possivel simular o pagamento agora.',
    confirm: 'Entendi',
    closeOrder: 'Fechar confirmacao do pedido',
    pixWaiting: 'O Royal Coin sera creditado somente apos confirmacao real do pagamento Pix.',
    paidDescription: 'Pagamento confirmado. O saldo Royal Coin sera atualizado pelo servidor.',
    pixClosed: 'O código Pix desta cobrança está indisponível.',
    buy: 'Comprar Royal Coin',
    buying: 'Criando pedido...',
    orderSummaryLabel: 'Resumo do pedido',
    pixQrAlt: 'QR Code Pix do pedido',
    purchaseConfirmationTitle: 'Confirmar compra',
    purchaseConfirmationDescription: 'Confira o pacote escolhido antes de gerar o pagamento via Pix.',
    cancel: 'Cancelar',
    continue: 'Continuar',
    generatingPix: 'Gerando Pix...',
    couponLabel: 'Cupom',
    couponPlaceholder: 'Código do cupom',
    couponApply: 'Aplicar',
    couponApplying: 'Validando...',
    couponRemove: 'Remover cupom',
    couponOriginalPrice: 'Preço original',
    couponDiscount: 'Desconto',
    couponFinalPrice: 'Valor final',
    couponApplied: 'Cupom aplicado',
    couponInvalid: 'Cupom inválido.',
    couponExpired: 'Cupom expirado ou fora do período de validade.',
    couponInactive: 'Este cupom está inativo.',
    couponAlreadyUsed: 'Você já utilizou este cupom.',
    couponInUse: 'Este cupom está reservado em outro pedido pendente. Pague esse Pix ou aguarde ele expirar.',
    couponNotApplicable: 'Este cupom não é aplicável a este pacote.',
    couponRateLimited: 'Muitas tentativas de cupom. Tente novamente mais tarde.',
    couponError: 'Não foi possível validar o cupom agora.',
  },
  rewards: {
    loadError: 'Não foi possível carregar a escala de recompensas. Tente novamente.',
    loading: 'Carregando escala...',
    scaleKicker: 'Escala de recompensas',
    scaleTitle: 'Escala de recompensas',
    scaleDescription: 'A escala usa o Royal Coin obtido em compras do site. O Royal Coin gasto dentro do jogo não reduz este progresso.',
    youtubeNote: 'Para ver os visuais dos itens, confira no',
    youtubeLinkLabel: 'YouTube',
    noScaleData: 'Nenhum dado de escala disponível no momento.',
    claimSuccess: 'Resgate registrado. A entrega da caixa será processada para a conta vinculada.',
    claimError: 'Não foi possível registrar o resgate. Tente novamente.',
    retryButton: 'Tentar novamente',
    scaleCycleNote: 'Quando o Rank 6 for concluído, o sistema inicia um novo ciclo mantendo o Royal Coin excedente em compras para a próxima escala.',
    progressTitle: 'Progresso da escala',
    progressSummary: '{current} / {max} Royal Coin em compras',
    progressNote: 'Baseado nas compras de Royal Coin registradas no site. Ao atingir a meta de cada rank, uma caixa de recompensas fica liberada para resgate.',
    nextRank: 'Próximo rank',
    missing: 'Faltam {amount} Royal Coin',
    statusLocked: 'Bloqueado',
    statusEligible: 'Liberado',
    statusClaimed: 'Resgatado',
    statusDeliveryPending: 'Entrega pendente',
    statusDelivered: 'Entregue',
    goal: 'Meta: {amount} Royal Coin',
    itemsInBox: '{count} itens na caixa',
    itemInBox: '{count} item na caixa',
    rewardBox: 'Caixa de recompensas',
    viewRewards: 'Ver recompensas',
    claimBox: 'Resgatar caixa',
    claiming: 'Registrando...',
    rewardsOf: 'Recompensas do {rank}',
    metaLabel: 'Meta',
    boxPreview: 'Caixa visual',
    missingToUnlock: 'Faltam {amount} Royal Coin para liberar este rank.',
    itemsInsideBox: 'Itens dentro da caixa',
    quantityLabel: 'Quantidade: {qty}',
    closeButton: 'Fechar',
    registeringClaim: 'Registrando resgate...',
    closeModalLabel: 'Fechar detalhes do rank',
    scaleGridLabel: 'Ranks da escala de recompensas',
    publicSubtitle: 'Acumule Royal Coin em compras e resgate recompensas a cada rank.',
    loginNotice: 'Faca login para ver seu progresso e resgatar recompensas.',
    pointsAccumulated: '{current} / {max} pontos acumulados',
    missingNextRank: 'Faltam {amount} pontos para o proximo rank',
    rankLabel: 'Rank {rank}',
    scaleLabel: 'Escala {rank}',
    requiredPoints: '{amount} pontos necessarios',
    viewBoxItems: 'Ver itens da caixa ->',
    claim: 'Resgatar',
    claimingShort: 'Resgatando...',
    defaultOption: 'Recompensa padrao',
    chooseReward: 'Escolha sua recompensa',
    possibleRewards: 'Recompensas',
    viewAll: 'Ver todos',
    confirmReward: 'Confirmar recompensa',
    definitiveChoice: 'Escolha definitiva',
    cannotChangeChoice: 'Nao sera possivel alterar depois.',
    boxContents: 'Conteudo da caixa',
    itemNotFound: 'Item nao encontrado',
    selectedOption: 'Opcao selecionada',
    rewardOption: 'Opcao {option}',
    previousOption: 'Opcao anterior',
    nextOption: 'Proxima opcao',
    boxItemId: 'Caixa #{id}',
    emptyBoxContents: 'Os itens desta caixa serao revelados em breve.',
    cancel: 'Cancelar',
    confirmChoice: 'Confirmar escolha',
    items: {},
  },

  dailyLogin: {
    kicker: 'Temporada Mensal',
    title: 'Login Diario',
      layoutSubtitle: 'Recompensas mensais por visitas autenticadas em dias diferentes.',
      subtitle: 'Visite o site em dias diferentes para liberar a proxima recompensa.',
    progressLabel: 'Progresso mensal',
    daysLabel: 'dias',
    currentRewardKicker: 'Disponivel agora',
    dayLabel: 'Dia',
    claimFeatured: 'Resgatar recompensa',
    claim: 'Resgatar',
    claiming: 'Resgatando',
    quantity: 'Quantidade: {qty}',
    gridLabel: 'Grade de recompensas do Login Diario',
    claimSuccess: 'Recompensa do Dia {day} resgatada com sucesso.',
    claimError: 'Erro ao resgatar a recompensa. Tente novamente.',
    loading: 'Carregando Login Diario...',
    loadError: 'Erro ao carregar o Login Diario.',
    retry: 'Tentar novamente',
    discordRequired: 'Para resgatar as recompensas diarias voce precisa conectar sua conta Discord.',
    connectDiscord: 'Conectar Discord',
    states: { claimed: 'Coletado', available: 'Disponivel', locked: 'Bloqueado' },
    errors: {
      gameAccountNotLinked: 'Conta do jogo nao vinculada.',
      discordNotLinked: 'Discord nao conectado.',
      seasonNotFound: 'Temporada nao encontrada.',
      alreadyClaimed: 'Recompensa ja resgatada.',
      rewardLocked: 'Recompensa bloqueada.',
      seasonClosed: 'Temporada encerrada.',
    },
    rewards: {
      arcaneCrystal: 'Cristal Arcano',
      blueCrystal: 'Cristal Azul',
      goldCrystal: 'Cristal Dourado',
      royalCoins: 'Royal Coin',
      supplyChest: 'Bau de Suprimentos',
      upgradeStone: 'Pedra de Aprimoramento',
    },
  },

  battlePass: {
    kicker: 'Temporada Mensal',
    title: 'Passe de Batalha',
    layoutSubtitle: 'Avance por 25 niveis com recompensas gratuitas e premium.',
    subtitle: 'Complete missoes dentro do jogo, conquiste XP e avance pelos 25 niveis da temporada.',
    currentLevel: 'Nivel atual',
    levelXp: 'Proximo nivel',
    levelLabel: 'Nivel',
    premiumTitle: 'Desbloqueie a Trilha Premium',
    premiumProductTitle: 'Passe de Batalha Premium',
    premiumText: 'Ative o Premium para liberar recompensas dos niveis ja alcancados de forma retroativa.',
    activatePremium: 'Ativar Passe Premium',
    premiumDemoMessage: 'Passe Premium ativado apenas nesta demonstracao visual.',
    premiumActive: 'Passe Premium ativo nesta temporada',
    premiumPending: 'Ative para desbloquear as recompensas Premium desta temporada.',
    premiumPriceLabel: 'Valor do Passe Premium',
    buyPremium: 'Comprar Premium',
    premiumResumePayment: 'Continuar pagamento Pix',
    premiumPendingPayment: 'Voce tem um Pix pendente para o Passe Premium. Continue o pagamento com o mesmo QR Code.',
    premiumPaymentHeld: 'Seu pagamento do Passe Premium esta em analise. Aguarde a liberacao antes de comprar novamente.',
    premiumPaymentCheckUnavailable: 'Nao foi possivel confirmar o status do seu Pix pendente. Tente novamente em instantes.',
    premiumProcessing: 'Sua compra do Passe Premium ainda esta em processamento. Aguarde alguns instantes.',
    premiumUnavailable: 'Compra Premium ainda nao esta configurada.',
    premiumProviderUnavailable: 'Nao foi possivel processar o pagamento no momento. Tente novamente mais tarde.',
    catalogIncomplete: 'Catalogo do Passe de Batalha incompleto.',
    maintenance: 'O Passe de Batalha esta em manutencao. Volte em breve.',
    tabsLabel: 'Trilhas do Passe de Batalha',
    freeTab: 'Gratuito',
    premiumTab: 'Premium',
    claim: 'Resgatar',
    claimSuccess: 'Recompensa do nivel {level} enviada para entrega.',
    claimError: 'Erro ao resgatar recompensa.',
    loading: 'Carregando Passe...',
    retry: 'Tentar novamente',
    connectDiscordTitle: 'Conecte seu Discord',
    connectDiscordText: 'Conecte sua conta Discord para iniciar o Passe de Batalha, ganhar XP e resgatar recompensas.',
    connectDiscord: 'Conectar Discord',
    discordRequired: 'Discord obrigatorio.',
    discordDisconnected: 'Discord desconectado.',
    reconnectDiscord: 'Reconectar Discord',
    xpDiscordRequired: 'Voce precisa conectar o Discord para ganhar XP.',
    claimDiscordRequired: 'Voce precisa conectar o Discord para resgatar.',
    start: 'Iniciar Passe de Batalha',
    starting: 'Iniciando...',
    startedSuccess: 'Passe iniciado.',
    startError: 'Erro ao iniciar o Passe.',
    alreadyStarted: 'Passe ja iniciado.',
    notStarted: 'Passe ainda nao iniciado.',
    startDescription: 'Inicie a temporada para liberar progresso, XP e resgates.',
    startRequiresDiscord: 'Voce pode ver as recompensas antes de iniciar. Conecte seu Discord para iniciar, ganhar XP e resgatar.',
    notStartedAction: 'Passe nao iniciado',
    premiumRequired: 'Premium necessario.',
    gameAccountRequired: 'Conta do jogo necessaria.',
    locked: 'Bloqueado',
    infoTitle: 'Como ganhar XP',
    infoItems: [
      'Complete quests elegiveis dentro do jogo.',
      'Alcance ate 100 XP por dia.',
      'Cada nivel exige 100 XP.',
      'O Passe possui 25 niveis.',
      'O progresso reinicia na proxima temporada.',
    ],
    states: {
      claimed: 'Coletado',
      available: 'Disponivel',
      locked: 'Bloqueado',
      'premium-required': 'Ative Premium',
    },
    rewards: {
      arcaneCrystal: 'Cristal Arcano',
      blueCrystal: 'Cristal Azul',
      goldCrystal: 'Cristal Dourado',
      premiumRelic: 'Reliquia Premium',
      royalChest: 'Bau Royal',
      royalCoins: 'Royal Coin',
      supplyChest: 'Bau de Suprimentos',
      upgradeStone: 'Pedra de Aprimoramento',
    },
  },
  wikiRoyal: {
    backToWiki: 'Voltar à Wiki Royal',
  },
  admin: {
    menuLabel: 'Menu administrativo do site',
    brandShort: 'SU',
    brandTitle: 'Admin',
    baseLink: 'Base Admin',
    usersLink: 'Usuários',
    ordersLink: 'Pedidos',
    gameDeliveriesLink: 'Entregas GF',
    auditLogsLink: 'Auditoria',
    playerPanelLink: 'Painel do jogador',
    signOut: 'Sair',
    signingOut: 'Saindo...',
    administrationLabel: 'Administração do site',
    panelTitle: 'Painel Admin',
    validating: 'Validando acesso admin...',
    accessDenied: 'Acesso negado.',
    baseKicker: 'GF Royal',
    baseTitle: 'Base Admin',
    baseSubtitle: 'Área inicial para administração segura dos fluxos do site.',
    sessionKicker: 'Sessão admin',
    sessionTitle: 'Acesso confirmado',
    statusLabel: 'Status',
    authorized: 'Autorizado',
    roleLabel: 'Role',
    usersKicker: 'Administração',
    usersTitle: 'Usuários',
    usersSubtitle: 'Lista de contas cadastradas no site.',
    usersLoading: 'Carregando usuários...',
    usersEmpty: 'Nenhum usuário encontrado.',
    idLabel: 'ID',
    nameLabel: 'Nome',
    emailLabel: 'E-mail',
    emailVerifiedLabel: 'E-mail verificado',
    roleUserLabel: 'Role',
    statusUserLabel: 'Status',
    createdAtLabel: 'Criado em',
    lastLoginLabel: 'Último login',
    yesLabel: 'Sim',
    noLabel: 'Não',
    ordersKicker: 'Administração',
    ordersTitle: 'Pedidos',
    ordersSubtitle: 'Pedidos recentes de Royal Coin.',
    ordersLoading: 'Carregando pedidos...',
    ordersEmpty: 'Nenhum pedido encontrado.',
    orderNumberLabel: 'Nº do pedido',
    packageLabel: 'Pacote',
    amountLabel: 'Valor',
    orderStatusLabel: 'Status',
    paidAtLabel: 'Pago em',
    deliveriesKicker: 'Administração',
    deliveriesTitle: 'Entregas GF',
    deliveriesSubtitle: 'Entregas de itens para o jogo.',
    deliveriesLoading: 'Carregando entregas...',
    deliveriesEmpty: 'Nenhuma entrega encontrada.',
    typeLabel: 'Tipo',
    deliveryStatusLabel: 'Status',
    attemptsLabel: 'Tentativas',
    deliveredAtLabel: 'Entregue em',
    lastErrorLabel: 'Último erro',
    auditKicker: 'Administração',
    auditTitle: 'Auditoria',
    auditSubtitle: 'Logs de auditoria de pagamentos.',
    auditLoading: 'Carregando auditoria...',
    auditEmpty: 'Nenhum log encontrado.',
    eventTypeLabel: 'Tipo de evento',
    actorLabel: 'Ator',
    successLabel: 'Sucesso',
    reasonLabel: 'Motivo',
    userLabel: 'Usuário',
    orderLabel: 'Pedido',
    noDataLabel: '—',
    loadError: 'Erro ao carregar dados.',
    championsLink: 'Campeões',
    championsKicker: 'Administração',
    championsTitle: 'Campeões do mês',
    championsSubtitle: 'Top 10 campeões congelados de cada ciclo mensal do ranking.',
    championsLoading: 'Carregando campeões...',
    championsEmpty: 'Nenhum campeão registrado para este mês.',
    championMonthLabel: 'Mês',
    championYearLabel: 'Ano',
    championViewButton: 'Consultar',
    championPositionLabel: '#',
    championPlayerLabel: 'Personagem',
    championClassLabel: 'Classe',
    championPointsLabel: 'Pontos',
    championWinsLabel: 'Vitórias',
    championLossesLabel: 'Derrotas',
    championMvpsLabel: 'MVPs',
    championPeriodLabel: 'Período',
    dashboardEyebrow: 'Operacao do site',
    dashboardTitle: 'Visao Geral',
    dashboardSubtitle: 'Indicadores reais e atividade recente do GF Royal.',
    dashboardEmpty: 'Nenhum indicador disponivel.',
    loading: 'Carregando dados...', retry: 'Tentar novamente', metricsLabel: 'Indicadores administrativos',
    totalUsersMetric: 'Total de usuarios', activeUsersMetric: 'Usuarios ativos', verifiedUsersMetric: 'E-mails verificados', discordUsersMetric: 'Discord conectado',
    paidOrdersMetric: 'Pedidos pagos no mes', pendingOrdersMetric: 'Pedidos pendentes', monthlyRevenueMetric: 'Receita do mes', monthlyRoyalCoinMetric: 'Royal Coin vendido no mes',
    pendingDeliveriesMetric: 'Entregas pendentes', failedDeliveriesMetric: 'Entregas com falha', dailyClaimsMetric: 'Resgates diarios no mes',
    operationalAlertsTitle: 'Alertas operacionais', failedDeliveriesAlert: 'Existem entregas que exigem revisao', missingSnapshotAlert: 'Nenhum snapshot do Hall da Fama foi encontrado', reviewLabel: 'Revisar',
    recentOrdersTitle: 'Pedidos recentes', recentDeliveriesTitle: 'Entregas recentes', recentAuditTitle: 'Eventos recentes de auditoria', snapshotStatusTitle: 'Snapshot do Hall da Fama',
    viewAll: 'Ver todos', viewHallOfFame: 'Ver Hall da Fama', noSnapshotAvailable: 'Nenhum snapshot disponivel.',
    allLabel: 'Todos', clearFilters: 'Limpar', applyFilters: 'Aplicar filtros', searchLabel: 'Busca',
    userSearchPlaceholder: 'Nome, e-mail ou gameLogin', orderSearchPlaceholder: 'Pedido, TXID, identificador Woovi, nome ou e-mail',
    discordLinkedLabel: 'Discord conectado', gameLinkedLabel: 'Conta do jogo vinculada', gameLoginLabel: 'gameLogin',
    nextPage: 'Proxima pagina', previousPage: 'Pagina anterior', pageOf: 'Pagina {page} de {total}', closeLabel: 'Fechar',
    providerLabel: 'Provedor', dateFromLabel: 'Data inicial', dateToLabel: 'Data final', externalIdLabel: 'ID externo',
    originLabel: 'Origem', itemIdLabel: 'Item ID', quantityLabel: 'Quantidade', dailyLoginOrigin: 'Login Diario', battlePassOrigin: 'Passe de Batalha', rewardScaleOrigin: 'Escala de Recompensas',
    battlePassLevelLabel: 'Nivel do Passe', battlePassTrackLabel: 'Trilha do Passe', battlePassFreeTrack: 'Gratuita', battlePassPremiumTrack: 'Premium',
    targetLabel: 'Alvo', ipLabel: 'IP', detailsLabel: 'Detalhes seguros', previousMonthLabel: 'Mes anterior', purchaseOrigin: 'Compra de Royal Coin',
  },

  home: {
    featuredClass: 'Classe em destaque',
    createAccount: 'Criar conta',
    signIn: 'Entrar',
    download: 'Download',
    panelFallback: 'Ir para o painel',
    panelPrefix: 'Painel de',
    prevClass: 'Classe anterior',
    nextClass: 'Proxima classe',
    heroEyebrow: 'Nova Era · GF Royal',
    heroTitle: 'CAP 70',
    heroSubtitle: 'O limite subiu. Novas dungeons, uma nova raid e os equipamentos do nível 70 esperam por você em Saphael.',
    heroActionsLabel: 'Acoes principais da Home',
    heroPanelLabel: 'Destaque visual do GF Royal',
    heroPanelKicker: 'Já disponível',
    heroPanelTitle: 'Magia, cristais e reinos em conflito',
    heroPanelText: 'Espaco reservado para a arte oficial. A composicao ja esta preparada para receber key art, personagens ou uma cena do mundo.',
    continueLabel: 'Continuar pela Home',
    rewardsCta: 'Ver recompensas',
    rewardsGuestCta: 'Entrar para ver recompensas',
    adminCta: 'Painel admin',
    introEyebrow: 'O que chegou no CAP 70',
    introTitle: 'Ascenda além do limite',
    introText: '',
    introFeatures: [
      { title: 'Nova Raid', text: 'Reúna seu grupo e enfrente o novo desafio de raid do CAP 70, com recompensas à altura.' },
      { title: 'Novas Dungeons', text: 'Dungeons inéditas pensadas para a nova faixa de nível, com monstros e chefes próprios.' },
      { title: 'Equipamentos do 70', text: 'Novos equipamentos de nível 70 para levar seu personagem ao próximo patamar.' },
    ],
    newsEyebrow: 'Noticias e eventos',
    newsTitle: 'Atualizacoes em destaque',
    newsSubtitle: 'Anuncios e eventos oficiais publicados pela equipe no Discord.',
    newsPlaceholderAction: 'Conteudo provisorio',
    newsItems: [
      { category: 'Comunicado', date: 'Em breve', title: 'Espaco para anuncio oficial', summary: 'Card reservado para noticias reais do servidor quando a comunicacao oficial for definida.' },
      { category: 'Evento', date: 'Em breve', title: 'Espaco para evento futuro', summary: 'Estrutura visual pronta para divulgar eventos sem inventar recompensas ou datas.' },
      { category: 'Guia', date: 'Em breve', title: 'Espaco para guia de jogadores', summary: 'Area preparada para orientar novos jogadores sobre download, conta e primeiros passos.' },
    ],
    newsReadDiscord: 'Ler mais no Discord',
    newsJoinDiscord: 'Entrar no Discord',
    newsDiscordMembershipNotice: 'É preciso estar no servidor para abrir a mensagem.',
    newsLoading: 'Carregando noticias...',
    newsEmpty: 'Nenhuma noticia publicada neste idioma ainda.',
    newsLoadError: 'Nao foi possivel carregar as noticias.',
    newsPrevious: 'Pagina anterior',
    newsNext: 'Proxima pagina',
    newsPage: 'Pagina',
    announcementLabel: 'Anuncio',
    eventLabel: 'Evento',
    newsFilterAll: 'Todos',
    videosEyebrow: 'Comunidade em video',
    videosTitle: 'Videos do GF Royal',
    videosSubtitle: 'Assista aos videos e divulgacoes publicados pela equipe.',
    videoPrevious: 'Video anterior',
    videoNext: 'Proximo video',
    videosEmpty: 'Nenhum video publicado ainda.',
    videosLoading: 'Carregando videos...',
    videosLoadError: 'Nao foi possivel carregar os videos.',
    downloadEyebrow: 'Comece agora',
    downloadTitle: 'Baixe o cliente e entre no mundo Royal',
    downloadText: 'A rota de download existente continua sendo a fonte oficial para acessar o cliente e os espelhos configurados.',
    downloadCta: 'Ir para download',
    discordCta: 'Entrar no Discord',
    classesEyebrow: 'Experiencia de jogo',
    classesTitle: 'Escolha seu estilo de combate',
    classesSubtitle: 'As classes atuais foram reaproveitadas para apresentar possibilidades de jogo sem alterar regras ou dados do servidor.',
    classSelectorLabel: 'Selecionar classe em destaque',
    classSelectorItemLabel: 'Mostrar classe',
    rewardsEyebrow: 'Escala de recompensas',
    rewardsTitle: 'Progresso visual, recompensas no painel',
    rewardsText: 'A Home apresenta a ideia da escala sem consultar dados privados, sem simular progresso real e sem chamar APIs autenticadas.',
    rewardsTrackLabel: 'Etapas conceituais da escala de recompensas',
    rewardSteps: [
      { eyebrow: 'Etapa 1', title: 'Acumule progresso', text: 'Compras elegiveis alimentam a escala dentro do sistema existente.' },
      { eyebrow: 'Etapa 2', title: 'Libere caixas', text: 'Os ranks e caixas continuam sendo controlados pelo painel autenticado.' },
      { eyebrow: 'Etapa 3', title: 'Resgate com seguranca', text: 'O resgate permanece no fluxo protegido do usuario.' },
    ],
    rankingEyebrow: 'Hall da Fama',
    rankingTitle: 'A vitrine dos melhores jogadores',
    rankingText: 'Uma chamada institucional para o ranking completo, sem duplicar a implementacao da rota Hall da Fama.',
    rankingPodiumLabel: 'Previa visual do top 3',
    rankingCta: 'Ver Hall da Fama',
    rankingCards: [
      { eyebrow: 'Ouro', title: 'Top 1', text: 'Destaque visual reservado para o lider.' },
      { eyebrow: 'Prata', title: 'Top 2', text: 'Espaco para a disputa de elite.' },
      { eyebrow: 'Bronze', title: 'Top 3', text: 'Fechando o podio da comunidade.' },
    ],
    communityEyebrow: 'Comunidade',
    communityTitle: 'Jogue acompanhado',
    communityText: 'Acompanhe avisos, suporte e conversas da comunidade pelo canal ja configurado do projeto.',
  },
  alchemy: {
    navLabel: 'Alquimia',
    title: 'Alquimia Mágica',
    subtitle: 'Monte sua proposta de alquimia e baixe o arquivo .txt.',
    intro: 'Preencha as 5 rodadas com 8 itens cada. A proposta fica só no seu navegador; nada é enviado ao servidor.',
    searchLabel: 'Buscar item',
    searchPlaceholder: 'Nome ou ID do item',
    searchHint: 'Digite pelo menos 2 caracteres.',
    searchEmpty: 'Nenhum item encontrado.',
    searchError: 'Não foi possível buscar itens agora.',
    searching: 'Buscando...',
    pickHint: 'Arraste o item para um slot ou toque no item e depois no slot.',
    selectedItem: 'Item selecionado: {name}. Toque em um slot para colocar.',
    cancelSelection: 'Cancelar seleção',
    round: 'Rodada {n}',
    slot: 'Slot {n}',
    emptySlot: 'Vazio',
    quantity: 'Quantidade',
    quantityInvalid: 'Use um número inteiro de 1 a 9999.',
    changeItem: 'Trocar item',
    clearSlot: 'Limpar slot',
    clearRound: 'Limpar rodada',
    clearAll: 'Limpar tudo',
    clearAllConfirm: 'Apagar todos os 40 slots? Esta ação não pode ser desfeita.',
    progress: '{filled}/{total}',
    missing: 'Faltam {n} itens',
    saveTxt: 'Salvar .txt',
    saving: 'Salvando...',
    saved: 'Arquivo salvo.',
    saveCancelled: 'Salvamento cancelado.',
    draftSaved: 'Rascunho salvo neste navegador.',
    draftUnavailable: 'Não foi possível salvar o rascunho neste navegador.',
    dragHint: 'Arraste para um slot',
    txtTitle: 'GF Royal - Alquimia Mágica',
    txtDate: 'Data',
    txtRound: 'Rodada',
    txtSlot: 'Slot',
  },
  validation: {
    emailRequired: 'E-mail obrigatório.',
    emailInvalid: 'Digite um e-mail válido.',
    passwordRequired: 'Senha obrigatória.',
    passwordStrength: 'A senha deve ter entre 8 e 20 caracteres, com pelo menos uma letra e um número. Símbolo é opcional (apenas @ ou !).',
    passwordConfirmation: 'A confirmação de senha deve ser igual à senha.',
    username: 'Nome de usuário deve ter de 3 a 20 caracteres e conter apenas letras sem acento e números.',
  },

  terms: { title: 'Termos de Uso' },
  privacy: { title: 'Política de Privacidade' },

  languageSwitcher: { label: 'Idioma' },
  season: { christmas: { heroSubtitle: 'O Natal chegou a Saphael. Reúna seus amigos, entre no reino e celebre a temporada mais mágica do GF Royal.', ribbon: 'Natal Royal', countdown: 'Faltam {days} dias para o Natal', countdownOne: 'Falta 1 dia para o Natal', today: 'Feliz Natal, aventureiro!', holidays: 'Boas festas e feliz Ano Novo!' } },
}

export default ptBR
