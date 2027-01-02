import type { AppLang } from '../theme/ThemeProvider';

export interface CopySet {
  brandName: string;
  brandSubtitle: string;
  workspace: string;
  toolsAndSync: string;
  nav: {
    overview: string;
    entry: string;
    parties: string;
    operations: string;
    dashboard: string;
    lab3d: string;
    vault: string;
    mobileHome: string;
    mobileParties: string;
    mobileReports: string;
    mobileMore: string;
  };
  header: {
    privacy: string;
    hidden: string;
    find: string;
    flux: string;
    local: string;
    cloud: string;
    linked: string;
    synced: string;
    syncing: string;
  };
  overview: {
    kicker: string;
    titleLead: string;
    titleAccent: string;
    setupTour: string;
    share: string;
    newEntry: string;
    netPosition: string;
    inclInterest: string;
    balanced: string;
    outOfBalance: string;
    liquidFunds: string;
    liquidNote: string;
    receivables: string;
    receivablesNote: string;
    payables: string;
    payablesNote: string;
    liquidityPond: string;
    liquidityNote: string;
    openReports: string;
    needsAttention: string;
    needsAttentionNote: string;
    overdueLabel: string;
    pendingTransfers: string;
    unreconciled: string;
    futureMemos: string;
    recentActivity: string;
    viewLedger: string;
    emptyVouchers: string;
    askFlux: string;
  };
  profile: {
    title: string;
    subtitleLocal: string;
    displayName: string;
    avatarIcon: string;
    themeMode: string;
    accentColour: string;
    language: string;
    privacyBlur: string;
    privacyDesc: string;
    quickTour: string;
    cloudBackup: string;
    on: string;
    off: string;
  };
  flux: {
    title: string;
    subtitle: string;
    placeholder: string;
    ask: string;
    verifiedTag: string;
    suggestionTag: string;
    approvalTag: string;
    offlineNote: string;
    prompts: {
      attention: string;
      cash: string;
      interest: string;
      debtors: string;
      balance: string;
    };
  };
  reminders: {
    bellLabel: string;
    title: string;
    subtitle: string;
    bannerKicker: string;
    emptyActive: string;
    dueNow: string;
    upcoming: string;
    reviewAndPay: string;
    recordReceipt: string;
    accrueOnly: string;
    snooze1d: string;
    dismiss: string;
    restoreHidden: string;
    settingsTitle: string;
    enableAlerts: string;
    leadTime: string;
    browserAlerts: string;
    browserEnable: string;
    browserEnabled: string;
    browserDenied: string;
    browserUnsupported: string;
    browserNote: string;
    generateCycle: string;
    generateEmpty: string;
    cashAfter: string;
    nextCycle: string;
    offLedgerNote: string;
    openMemos: string;
    viewAll: string;
    billingDate: string;
    on: string;
    off: string;
    pausedNotice: string;
    reviewNotice: string;
  };
}

const EN: CopySet = {
  brandName: 'ṚTA',
  brandSubtitle: 'by KARM · Business OS',
  workspace: 'Workspace',
  toolsAndSync: 'Tools & Sync',
  nav: {
    overview: 'Overview',
    entry: 'Transaction entry',
    parties: 'Parties & ledger',
    operations: 'Close & rules',
    dashboard: 'Reports',
    lab3d: '3D Lab',
    vault: 'Apps Script',
    mobileHome: 'Home',
    mobileParties: 'Parties',
    mobileReports: 'Reports',
    mobileMore: 'More',
  },
  header: {
    privacy: 'Privacy',
    hidden: 'Hidden',
    find: 'Find',
    flux: 'Flux',
    local: 'Local',
    cloud: 'Cloud',
    linked: 'Linked',
    synced: 'Synced',
    syncing: 'Syncing…',
  },
  overview: {
    kicker: 'Business workspace',
    titleLead: 'Financial',
    titleAccent: 'overview',
    setupTour: 'Setup tour',
    share: 'Share',
    newEntry: 'New entry',
    netPosition: 'Net position',
    inclInterest: 'Including confirmed interest',
    balanced: 'Ledger balanced',
    outOfBalance: 'Ledger out of balance',
    liquidFunds: 'Liquid funds',
    liquidNote: 'Cash and bank accounts',
    receivables: 'Receivables',
    receivablesNote: 'Principal owed to you',
    payables: 'Payables',
    payablesNote: 'Principal owed by you',
    liquidityPond: 'Liquidity pond',
    liquidityNote: 'Posted cash and bank balances · INR',
    openReports: 'Open reports',
    needsAttention: 'Needs attention',
    needsAttentionNote: 'Items to review in the local ledger',
    overdueLabel: 'Overdue & due reminders',
    pendingTransfers: 'Pending transfers',
    unreconciled: 'Unreconciled items',
    futureMemos: 'Future memos',
    recentActivity: 'Recent activity',
    viewLedger: 'View ledger',
    emptyVouchers: 'No vouchers yet. Post an entry to see it here.',
    askFlux: 'Ask Flux',
  },
  profile: {
    title: 'Profile & look',
    subtitleLocal: 'Local guest workspace · data stays on your device',
    displayName: 'Workspace display name',
    avatarIcon: 'Avatar mark',
    themeMode: 'Theme mode',
    accentColour: 'Accent colour',
    language: 'Language',
    privacyBlur: 'Privacy blur',
    privacyDesc: 'Mask ₹ figures when someone glances at your screen',
    quickTour: 'Quick tour',
    cloudBackup: 'Cloud & backup',
    on: 'On',
    off: 'Off',
  },
  flux: {
    title: 'Flux · ṚTA by KARM',
    subtitle: 'Built into ṚTA by KARM · reads your local ledger, never posts silently',
    placeholder: 'Ask about cash, overdue dues, interest, or balance…',
    ask: 'Ask',
    verifiedTag: 'Verified ledger data',
    suggestionTag: 'Suggested next step (not posted)',
    approvalTag: 'Requires your review & approval',
    offlineNote: 'Responses are calculated locally from immutable journal entries. No external write is performed here.',
    prompts: {
      attention: 'What needs attention?',
      cash: 'Cash & bank summary',
      interest: 'Monthly interest summary',
      debtors: 'Top debtors',
      balance: 'Check ledger balance',
    },
  },
  reminders: {
    bellLabel: 'Interest reminders',
    title: 'Interest reminders',
    subtitle: 'Recurring monthly due dates · review before posting',
    bannerKicker: 'Recurring interest due',
    emptyActive: 'No interest payments are due in your active alert window.',
    dueNow: 'Due now & soon',
    upcoming: 'Upcoming & off-ledger',
    reviewAndPay: 'Review & pay',
    recordReceipt: 'Review & collect',
    accrueOnly: 'Accrue only',
    snooze1d: 'Snooze 1d',
    dismiss: 'Dismiss',
    restoreHidden: 'Restore hidden',
    settingsTitle: 'Alert preferences',
    enableAlerts: 'In-app reminders',
    leadTime: 'Notify ahead',
    browserAlerts: 'Browser alerts',
    browserEnable: 'Enable',
    browserEnabled: 'Enabled',
    browserDenied: 'Blocked in browser',
    browserUnsupported: 'Unavailable here',
    browserNote: 'Optional device notifications. In-app bell and banner always work.',
    generateCycle: 'Generate next cycle memos',
    generateEmpty: 'Next cycle memos are already created.',
    cashAfter: 'Cash after payment',
    nextCycle: 'Next',
    offLedgerNote: 'Off-ledger note (excluded from net position)',
    openMemos: 'Open memos',
    viewAll: 'All reminders',
    billingDate: 'Billing',
    on: 'On',
    off: 'Off',
    pausedNotice: 'In-app reminders are paused. Toggle alerts back on to highlight due items.',
    reviewNotice: 'Entries never post automatically. Choosing Review loads a draft in Transaction entry.',
  },
};

const HI: CopySet = {
  brandName: 'ऋत',
  brandSubtitle: 'KARM द्वारा · व्यापार OS',
  workspace: 'कार्यक्षेत्र',
  toolsAndSync: 'टूल्स और सिंक',
  nav: {
    overview: 'अवलोकन',
    entry: 'लेन-देन प्रविष्टि',
    parties: 'पार्टियाँ और खाता',
    operations: 'क्लोज़ और नियम',
    dashboard: 'रिपोर्ट्स',
    lab3d: '3D लैब',
    vault: 'ऐप्स स्क्रिप्ट',
    mobileHome: 'होम',
    mobileParties: 'पार्टियाँ',
    mobileReports: 'रिपोर्ट्स',
    mobileMore: 'अधिक',
  },
  header: {
    privacy: 'गोपनीयता',
    hidden: 'छुपा',
    find: 'खोजें',
    flux: 'फ़्लक्स',
    local: 'लोकल',
    cloud: 'क्लाउड',
    linked: 'लिंक्ड',
    synced: 'सिंक हुआ',
    syncing: 'सिंक जारी…',
  },
  overview: {
    kicker: 'व्यापार कार्यक्षेत्र',
    titleLead: 'वित्तीय',
    titleAccent: 'अवलोकन',
    setupTour: 'परिचय',
    share: 'शेयर',
    newEntry: 'नई प्रविष्टि',
    netPosition: 'शुद्ध स्थिति',
    inclInterest: 'पुष्ट ब्याज सहित',
    balanced: 'खाता संतुलित',
    outOfBalance: 'खाता असंतुलित',
    liquidFunds: 'तरल निधि',
    liquidNote: 'नकद और बैंक खाते',
    receivables: 'प्राप्य राशि',
    receivablesNote: 'आपको मिलने वाला मूलधन',
    payables: 'देय राशि',
    payablesNote: 'आपके द्वारा देय मूलधन',
    liquidityPond: 'तरलता प्रवाह',
    liquidityNote: 'पोस्ट किए गए नकद और बैंक शेष · INR',
    openReports: 'रिपोर्ट्स खोलें',
    needsAttention: 'ध्यान देने योग्य',
    needsAttentionNote: 'लोकल खाते में समीक्षा के लिए आइटम',
    overdueLabel: 'देय और बकाया रिमाइंडर',
    pendingTransfers: 'लंबित ट्रांसफ़र',
    unreconciled: 'असत्यापित आइटम',
    futureMemos: 'भविष्य मेमो',
    recentActivity: 'हाल की गतिविधि',
    viewLedger: 'खाता देखें',
    emptyVouchers: 'अभी कोई वाउचर नहीं है। प्रविष्टि करने पर यहाँ दिखेगी।',
    askFlux: 'फ़्लक्स से पूछें',
  },
  profile: {
    title: 'प्रोफ़ाइल और रूप',
    subtitleLocal: 'लोकल गेस्ट मोड · डेटा केवल आपके डिवाइस पर सुरक्षित है',
    displayName: 'कार्यक्षेत्र का नाम',
    avatarIcon: 'अवतार चिह्न',
    themeMode: 'थीम मोड',
    accentColour: 'प्रमुख रंग',
    language: 'भाषा',
    privacyBlur: 'गोपनीयता ब्लर',
    privacyDesc: 'स्क्रीन देखते समय ₹ राशि को धुँधला रखें',
    quickTour: 'त्वरित परिचय',
    cloudBackup: 'क्लाउड और बैकअप',
    on: 'चालू',
    off: 'बंद',
  },
  flux: {
    title: 'फ़्लक्स · ऋत (KARM)',
    subtitle: 'ऋत (KARM) का अंतर्निर्मित सहायक · केवल आपका लोकल खाता पढ़ता है',
    placeholder: 'नकद, बकाया, ब्याज या संतुलन के बारे में पूछें…',
    ask: 'पूछें',
    verifiedTag: 'सत्यापित खाता डेटा',
    suggestionTag: 'सुझाव (पोस्ट नहीं किया गया)',
    approvalTag: 'आपकी समीक्षा और मंज़ूरी आवश्यक',
    offlineNote: 'उत्तर आपके स्थायी जर्नल से सीधे लोकली निकाले गए हैं। यहाँ से कोई बाहरी बदलाव नहीं किया जाता।',
    prompts: {
      attention: 'ध्यान क्या माँगता है?',
      cash: 'नकद और बैंक सारांश',
      interest: 'मासिक ब्याज सारांश',
      debtors: 'शीर्ष देनदार',
      balance: 'खाता संतुलन जाँचें',
    },
  },
  reminders: {
    bellLabel: 'ब्याज रिमाइंडर',
    title: 'ब्याज रिमाइंडर',
    subtitle: 'आवर्ती मासिक देय तिथियाँ · पोस्ट करने से पहले समीक्षा करें',
    bannerKicker: 'मासिक ब्याज देय',
    emptyActive: 'सक्रिय अलर्ट विंडो में अभी कोई ब्याज भुगतान देय नहीं है।',
    dueNow: 'अभी और जल्द देय',
    upcoming: 'आगामी और ऑफ-लेजर',
    reviewAndPay: 'समीक्षा व भुगतान',
    recordReceipt: 'समीक्षा व वसूली',
    accrueOnly: 'केवल अक्रू करें',
    snooze1d: '1 दिन टालें',
    dismiss: 'हटाएँ',
    restoreHidden: 'छिपे हुए दिखाएँ',
    settingsTitle: 'अलर्ट प्राथमिकताएँ',
    enableAlerts: 'ऐप में रिमाइंडर',
    leadTime: 'पहले सूचित करें',
    browserAlerts: 'ब्राउज़र अलर्ट',
    browserEnable: 'चालू करें',
    browserEnabled: 'चालू',
    browserDenied: 'ब्राउज़र में ब्लॉक',
    browserUnsupported: 'यहाँ उपलब्ध नहीं',
    browserNote: 'वैकल्पिक डिवाइस सूचना। ऐप की घंटी और बैनर हमेशा काम करते हैं।',
    generateCycle: 'अगले माह के मेमो बनाएँ',
    generateEmpty: 'अगले चक्र के मेमो पहले ही बन चुके हैं।',
    cashAfter: 'भुगतान के बाद नकद',
    nextCycle: 'अगला',
    offLedgerNote: 'ऑफ-लेजर नोट (शुद्ध स्थिति से बाहर)',
    openMemos: 'मेमो खोलें',
    viewAll: 'सभी रिमाइंडर',
    billingDate: 'बिलिंग',
    on: 'चालू',
    off: 'बंद',
    pausedNotice: 'ऐप में रिमाइंडर रुके हुए हैं। देय आइटम देखने के लिए इन्हें फिर से चालू करें।',
    reviewNotice: 'कोई भी प्रविष्टि अपने आप पोस्ट नहीं होती। समीक्षा चुनने पर ड्राफ़्ट लोड होता है।',
  },
};

export function getCopy(lang: AppLang): CopySet {
  return lang === 'hi' ? HI : EN;
}
