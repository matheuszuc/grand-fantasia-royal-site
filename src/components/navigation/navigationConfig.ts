export const navigationGroups = {
  visitor: [
    { labelKey: 'nav.home', to: '/' },
    { labelKey: 'nav.download', to: '/download' },
    { labelKey: 'nav.hallOfFame', to: '/hall-da-fama' },
  ],
  user: [
    { labelKey: 'panel.nav.panel', to: '/painel', icon: 'dashboard' },
    { labelKey: 'panel.nav.store', to: '/painel/loja', icon: 'store' },
    { labelKey: 'panel.nav.rewards', to: '/painel/recompensas', icon: 'gift' },
  ],
  admin: [
    { labelKey: 'admin.baseLink', to: '/admin', icon: 'shield' },
    { labelKey: 'admin.usersLink', to: '/admin/users', icon: 'users' },
    { labelKey: 'admin.ordersLink', to: '/admin/orders', icon: 'receipt' },
    { labelKey: 'admin.gameDeliveriesLink', to: '/admin/game-deliveries', icon: 'package' },
    { labelKey: 'admin.auditLogsLink', to: '/admin/audit-logs', icon: 'history' },
    { labelKey: 'admin.championsLink', to: '/admin/champions', icon: 'trophy' },
  ],
} as const
