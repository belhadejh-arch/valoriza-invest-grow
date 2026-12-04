import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { storedLanguage, translateLegacyText } from "./legacy-i18n";

export type LanguageCode = "ar" | "en" | "es";

export interface LanguageOption {
  code: LanguageCode;
  name: string;
  nativeName: string;
  flag: string;
  dir: "rtl" | "ltr";
}

export const LANGUAGES: LanguageOption[] = [
  { code: "ar", name: "العربية", nativeName: "العربية", flag: "🇸🇦", dir: "rtl" },
  { code: "en", name: "English", nativeName: "English", flag: "🇬🇧", dir: "ltr" },
  { code: "es", name: "Spanish", nativeName: "Español", flag: "🇪🇸", dir: "ltr" },
];

export const translations = {
  ar: {
    // Navigation
    "nav.home": "الرئيسية",
    "nav.investment": "الاستثمار",
    "nav.team": "فريقي",
    "nav.tasks": "المهام",
    "nav.rewards": "المكافآت",
    "nav.account": "حسابي",
    "nav.admin": "لوحة الإدارة",
    "nav.support": "خدمة العملاء",
    "nav.about": "حول المنصة",
    "nav.logout": "تسجيل الخروج",
    "nav.records": "سجل المعاملات",

    // Common
    "common.save": "حفظ",
    "common.cancel": "إلغاء",
    "common.confirm": "تأكيد",
    "common.submit": "إرسال",
    "common.retry": "إعادة المحاولة",
    "common.back": "رجوع",
    "common.loading": "جارٍ التحميل...",
    "common.error": "حدث خطأ غير متوقع",
    "common.success": "تمت العملية بنجاح",
    "common.copied": "تم النسخ بنجاح!",
    "common.copy": "نسخ",
    "common.close": "إغلاق",
    "common.filter": "تصفية",
    "common.all": "الكل",
    "common.status": "الحالة",
    "common.amount": "المبلغ",
    "common.date": "التاريخ",
    "common.network": "الشبكة",
    "common.balance": "الرصيد",
    "common.total": "الإجمالي",
    "common.details": "التفاصيل",
    "common.search": "بحث...",
    "common.theme": "المظهر",
    "common.language": "اللغة",
    "common.viewAll": "عرض الكل",
    "common.none": "لا يوجد",

    // Auth
    "auth.loginTitle": "مرحباً بعودتك",
    "auth.loginSubtitle": "سجل الدخول إلى حسابك للمتابعة",
    "auth.registerTitle": "إنشاء حساب جديد",
    "auth.registerSubtitle": "أكمل بياناتك للانضمام إلى منصة Valoriza",
    "auth.username": "اسم المستخدم",
    "auth.email": "البريد الإلكتروني",
    "auth.phone": "رقم الهاتف",
    "auth.password": "كلمة المرور",
    "auth.referral": "رمز الدعوة (اختياري)",
    "auth.loginBtn": "تسجيل الدخول ←",
    "auth.registerBtn": "إنشاء الحساب الآن ←",
    "auth.processing": "جارٍ المعالجة...",
    "auth.noAccount": "ليس لديك حساب؟",
    "auth.hasAccount": "لديك حساب بالفعل؟",
    "auth.switchRegister": "سجل الآن",
    "auth.switchLogin": "تسجيل الدخول",
    "auth.heroTitle": "منصة عالمية",
    "auth.heroSubtitle": "فرص حقيقية لربح المال",
    "auth.heroTag": "آمن - سهل - سريع",
    "auth.benefitSecurity": "أمان وحماية عالية",
    "auth.benefitSupport": "دعم فني على مدار 24 ساعة",
    "auth.benefitProfit": "أرباح يومية مضمونة",
    "auth.welcomeBack": "مرحباً بعودتك إلى Valoriza",
    "auth.accountCreated": "تم إنشاء الحساب بنجاح!",
    "auth.errInvalidCreds": "بيانات الدخول غير صحيحة، تأكد من البريد وكلمة المرور",
    "auth.errUsernameLen": "اسم المستخدم يجب ألا يقل عن 3 أحرف",
    "auth.errPasswordLen": "كلمة المرور يجب ألا تقل عن 6 أحرف",
    "auth.errPasswordRequired": "أدخل كلمة مرور لحسابك.",
    "auth.errPasswordTooLong": "كلمة المرور طويلة جداً. الحد التقني 72 بايت؛ عادةً 72 حرفاً إنجليزياً أو 36 حرفاً عربياً.",
    "auth.errEmail": "أدخل بريداً إلكترونياً صالحاً.",
    "auth.errRegistration": "تحقق من بيانات التسجيل وأكمل الحقول المطلوبة.",
    "auth.errInvalidReferral": "رمز الإحالة غير صحيح. تحقق منه أو اترك الحقل فارغًا للتسجيل بدونه.",
    "auth.errUnavailable": "تعذر التحقق من الحساب لدى الخادم. حاول مجددًا؛ هذا الخطأ لا يعني أن كلمة المرور غير صحيحة.",
    "auth.errEmailConflict": "يوجد أكثر من حساب قديم بنفس البريد وبيانات الدخول. تواصل مع إدارة المنصة لاستعادة الحساب دون فقد بياناته.",

    // Home
    "home.walletBalance": "رصيد المحفظة",
    "home.deposit": "إيداع",
    "home.withdraw": "سحب",
    "home.dailyProfit": "أرباح اليوم",
    "home.totalEarned": "إجمالي الأرباح",
    "home.investedBalance": "المبلغ المستثمر",
    "home.teamIncome": "دخل الفريق",
    "home.luckyWheel": "عجلة الحظ اليومية",
    "home.luckyWheelSubtitle": "أدر العجلة واربح جوائز نقدية فورية تصل إلى $100!",
    "home.spinNow": "أدر العجلة الآن",
    "home.savingsFunds": "صناديق التوفير الذكية",
    "home.savingsSubtitle": "عوائد تُصرف عند الاستحقاق، تبدأ من 5$ فقط",
    "home.investNow": "استثمر الآن",
    "home.dailyReward": "مكافأة تسجيل الدخول اليومية",
    "home.claimDaily": "استلام مكافأة اليوم ($0.11)",
    "home.claimed": "تم الاستلام اليوم",
    "home.vipStatus": "مستوى عضويتك المميزة",
    "home.trialActive": "الفترة التجريبية مفعّلة",
    "home.quickServices": "الخدمات السريعة",
    "home.aboutCompany": "نبذة عن شركة Valoriza",
    "home.hqLocation": "مقر الشركة: باسيو دي لا كاستيلانا، مدريد، إسبانيا",
    "home.liveStats": "إحصائيات المنصة الحية",
    "home.activeInvestors": "مستثمر نشط",
    "home.totalPayouts": "إجمالي السحوبات المدفوعة",
    "home.recentTransactions": "أحدث العمليات",
    "home.upgradeVip": "ترقية الباقة",
    "home.savingsFund": "صندوق التوفير",
    "home.savingsDesc": "ادّخر اليوم واستلم رأس المال مع الربح عند الاستحقاق",
    "home.support247": "دعم متواصل على مدار الساعة",
    "home.minWithdraw": "الحد الأدنى للسحب: 6 دولارات",
    "home.minDeposit": "الحد الأدنى للإيداع: 10 دولارات",
    "home.availableBalance": "الرصيد المتاح",
    "home.claimedDaily": "تم استلام المكافأة اليومية",
    "home.profits": "الأرباح",
    "home.invested": "المبلغ المستثمر",
    "home.accountBalance": "رصيد الحساب",
    "home.support": "خدمة العملاء",
    "wheel.title": "عجلة الحظ",
    "wheel.subtitle": "أدر العجلة واربح جوائز نقدية",
    "wheel.spinsLeft": "المحاولات المتبقية",
    "wheel.spinBtn": "أدر العجلة",
    "wheel.spinning": "جارٍ التدوير...",
    "wheel.spinsCost": "تكلفة المحاولة",
    "wheel.noSpins": "لا توجد محاولات متاحة",

    // Investment
    "invest.title": "باقات الاستثمار وصناديق التوفير",
    "invest.subtitle": "اختر الباقة المناسبة لميزانيتك واجنِ عوائد يومية مستقرة",
    "invest.vipTitle": "باقات العضوية المميزة",
    "invest.savingsTitle": "صناديق التوفير والادخار",
    "invest.price": "سعر الباقة",
    "invest.dailyProfit": "الربح اليومي",
    "invest.dailyTasks": "المهام اليومية",
    "invest.taskReward": "عائد المهمة الواحدة",
    "invest.duration": "المدة الزمنية",
    "invest.days": "يوم",
    "invest.active": "باقة نشطة",
    "invest.join": "الاشتراك في الباقة",
    "invest.upgrade": "ترقية الباقة",
    "invest.trialDesc": "جرّب مهام العضوية المميزة مجاناً واكسب مكافآت حقيقية",
    "invest.savingsDesc":
      "صندوق بمدة وعائد محددين؛ يعود رأس المال مع الربح إلى محفظتك عند الاستحقاق",
    "invest.minDeposit": "الحد الأدنى للإيداع",

    // Investment page specific
    "investment.title": "الاستثمار والعضوية المميزة",
    "investment.availableBalance": "الرصيد المتاح للاستثمار",
    "investment.activeVip": "عضويتك الحالية",
    "investment.trialBanner": "الفترة التجريبية المجانية",
    "investment.trialDesc": "جرّب مهام العضوية المميزة مجاناً واكسب مكافآت حقيقية",
    "investment.activateTrial": "تفعيل مجاني",
    "investment.trialActivated": "تم تفعيل الفترة التجريبية المجانية بنجاح!",
    "investment.alreadyVip": "لديك باقة عضوية مميزة نشطة بالفعل",
    "investment.trialUsed": "تم استخدام الفترة التجريبية مسبقاً لهذا الحساب",
    "investment.fundsTab": "صندوق التوفير",
    "investment.vipTab": "ترقيات العضوية المميزة",
    "investment.fundsSubtitle": "استثمر اليوم .. لمستقبل أفضل",
    "investment.fundsDesc":
      "فرص استثمارية آمنة مع عوائد مميزة تمنحك الاستقرار المالي والنمو المستدام",
    "investment.durationDays": "أيام",
    "investment.minAmount": "الحد الأدنى",
    "investment.investNow": "استثمر الآن",
    "investment.minNote": "الحد الأدنى للاستثمار في الصناديق التوفيرية هو 5 دولارات",
    "investment.activeInvestments": "استثماراتي النشطة",
    "investment.maturesAt": "تاريخ الاستحقاق",
    "investment.investedAmount": "المبلغ المستثمر",
    "investment.vipPackages": "باقات العضوية الاستثمارية المميزة",
    "investment.vipPackagesDesc": "احصل على دخل يومي مستمر عبر إنجاز مهام مشاهدة الإعلانات اليومية",
    "investment.currentTier": "باقتك النشطة حالياً",
    "investment.locked": "مغلق حالياً",
    "investment.dailyProfit": "ربح يومي",
    "investment.tasksCount": "مهام",
    "investment.taskReward": "مكافأة المهمة الواحدة",
    "investment.price": "سعر الباقة",
    "investment.validityYear": "صلاحية الباقة: 365 يوماً",
    "investment.unavailable": "غير متاح حالياً",
    "investment.activePackage": "باقة مفعّلة",
    "investment.previouslyOwned": "مملوكة سابقاً",
    "investment.upgradeTo": "ترقية إلى",
    "investment.investIn": "الاستثمار في",
    "investment.amountLabel": "مبلغ الاستثمار (USDT)",
    "investment.allAmount": "الكل",
    "investment.fundsLoadError": "تعذّر تحميل صناديق التوفير من الخادم.",
    "investment.noFunds": "لا توجد صناديق توفير متاحة حالياً.",
    "investment.investSuccess": "تم تنفيذ الاستثمار بنجاح.",
    "investment.investInsufficient": "رصيدك المتاح غير كافٍ لإتمام الاستثمار.",
    "investment.investBelowMin": "الحد الأدنى للاستثمار في هذا الصندوق هو ${amount}.",
    "investment.investError": "تعذر إتمام الاستثمار. حاول مرة أخرى.",
    "investment.fixedProfitRate": "نسبة الأرباح الثابتة",
    "investment.lockDuration": "مدة الحجز والاستثمار",
    "investment.expectedNetProfit": "الربح الصافي المتوقع",
    "investment.totalAtMaturity": "إجمالي المبلغ عند الاستحقاق",
    "investment.confirmInvestBtn": "تأكيد واستثمار الآن ✈",

    // Tasks
    "tasks.title": "المهام اليومية ومشاهدة الفيديوهات",
    "tasks.subtitle": "شاهد فيديوهات رسمية لمدة 10 ثوانٍ واحصل على عمولتك النقدية فوراً",
    "tasks.dailyLimit": "حد المهام اليومي",
    "tasks.remaining": "المهام المتبقية اليوم",
    "tasks.commissionPerVideo": "عمولة الفيديو",
    "tasks.watch": "مشاهدة الفيديو",
    "tasks.completed": "تمت المشاهدة",
    "tasks.completeSuccess": "تم إكمال المهمة وإضافة العمولة لرصيدك!",
    "tasks.limitReached": "لقد وصلت إلى الحد الأقصى للمهام لهذا اليوم.",
    "tasks.seconds": "ثوانٍ",
    "tasks.instruction":
      "يرجى مشاهدة الفيديو لمدة 10 ثوانٍ كاملة لتأكيد إنجاز المهمة واستلام الربح.",
    "tasks.allCompleted": "تهانينا! لقد أكملت جميع مهام اليوم.",
    "tasks.tabAll": "المهام",
    "tasks.tabDaily": "المهام اليومية",
    "tasks.instantGuaranteed": "عائد فوري مضمون",
    "tasks.watchInstruction":
      "قم بمشاهدة مقاطع الفيديو الترويجية لتحصيل عمولتك اليومية مباشرة في محفظتك.",
    "tasks.taskNumber": "مهمة رقم",
    "tasks.completedToday": "مكتملة اليوم",
    "tasks.exhaustedToday": "استنفدت اليوم",
    "tasks.rulesTitle": "قواعد وضوابط تحصيل العمولات",
    "tasks.rule1": "يتم تجديد المهام اليومية تلقائياً كل 24 ساعة وفق التوقيت المالي للمنصة.",
    "tasks.rule2": "الترقية إلى باقة عضوية مميزة أعلى تزيد من عدد المهام وقيمة العمولة لكل فيديو تشاهده.",
    "tasks.rule3": "يجب تشغيل الفيديو حتى نهاية مدة العد التنازلي لاحتساب العمولة.",
    "tasks.watchProgress": "تقدم المشاهدة",
    "tasks.readyToClaim": "جاهز للاستلام",
    "tasks.earnedCommission": "العمولة المكتسبة",
    "tasks.balanceAfter": "الرصيد بعد الإكمال",
    "tasks.confirmClaimBtn": "تأكيد إكمال المهمة واستلام",

    // Team
    "team.title": "فريقي ومستويات الإحالة",
    "team.subtitle": "ادعُ أصدقاءك وابنِ شبكتك لتحصل على عمولات على 3 مستويات",
    "team.togetherWeAchieve": "معاً نحقق المزيد",
    "team.inviteCode": "رمز الإحالة",
    "team.inviteLink": "رابط الدعوة",
    "team.copyCode": "نسخ الرمز",
    "team.copyLink": "نسخ الرابط",
    "team.shareLink": "مشاركة الرابط",
    "team.totalMembers": "حجم الفريق",
    "team.fromLevel1": "من المستوى الأول",
    "team.fromLevel2": "من المستوى الثاني",
    "team.fromLevel3": "من المستوى الثالث",
    "team.teamRewards": "مكافآت الفريق",
    "team.totalTeamRewards": "إجمالي مكافآت الفريق",
    "team.teamIncome": "إجمالي دخل الفريق",
    "team.totalCommission": "أرباح الإحالة الإجمالية",
    "team.referralLevels": "مستويات الفريق",
    "team.referralRewardRates": "مكافآت دعوة أعضاء الفريق",
    "team.viewAllLevels": "عرض جميع المستويات",
    "team.level1": "المستوى الأول",
    "team.level1Rate": "عمولة المستوى الأول حسب إعدادات المنصة",
    "team.level2": "المستوى الثاني",
    "team.level2Rate": "عمولة المستوى الثاني حسب إعدادات المنصة",
    "team.level3": "المستوى الثالث",
    "team.level3Rate": "عمولة المستوى الثالث حسب إعدادات المنصة",
    "team.autoCalcNote":
      "تُسجَّل العمولات تلقائياً عند اعتماد إيداع أحد أعضاء فريقك أو تفعيل باقة عضوية مميزة.",
    "team.level": "المستوى",
    "team.members": "الأعضاء",
    "team.earnings": "الأرباح",
    "team.teamMembers": "أعضاء الفريق",
    "team.noMembers": "لا يوجد أعضاء بعد. شارك كود الإحالة لتبدأ بناء فريقك وجني العمولات!",
    "team.noMembersInLevel": "لا يوجد أعضاء في هذا المستوى بعد.",
    "team.sessionExpired": "انتهت جلسة الدخول؛ سجّل الدخول مجددًا.",
    "team.permissionError": "لا تملك صلاحية عرض بيانات الفريق.",
    "team.loadError": "تعذر تحميل بيانات الفريق من قاعدة البيانات.",

    // Rewards
    "rewards.title": "سجل المكافآت وعجلة الحظ",
    "rewards.subtitle": "مكافآت تسجيل الدخول اليومية وجوائز عجلة الحظ الكبرى",
    "rewards.wheelTitle": "عجلة الحظ Valoriza",
    "rewards.wheelSubtitle": "أدر العجلة واحصل على جوائز نقدية فورية في محفظتك!",
    "rewards.availableSpins": "المحاولات المتاحة",
    "rewards.spin": "تدوير العجلة",
    "rewards.spinning": "جارٍ التدوير...",
    "rewards.congrats": "تهانينا! لقد فزت بـ",
    "rewards.history": "سجل الجوائز السابقة",
    "rewards.totalEarned": "إجمالي المكافآت المحققة",
    "rewards.totalWalletBalance": "رصيد المحفظة الإجمالي",
    "rewards.claimToday": "احصل على مكافأة اليوم",
    "rewards.claimedToday": "تم استلام مكافأة اليوم",
    "rewards.filterAll": "الكل",
    "rewards.filterDaily": "اليومية",
    "rewards.filterTasks": "المهام",
    "rewards.filterWheel": "عجلة الحظ",
    "rewards.filterReferral": "الإحالة",
    "rewards.filterVip": "العضوية المميزة",
    "rewards.historyTitle": "سجل المكافآت المحققة",
    "rewards.noHistory": "لا توجد سجلات مكافآت لهذا القسم",
    "rewards.noHistoryDesc": "قم بإكمال المهام اليومية وتسجيل الدخول للمطالبة بالمكافآت.",
    "rewards.claimSuccess": "تم استلام المكافأة اليومية بنجاح 🎉",
    "rewards.alreadyClaimed": "تم الاستلام مسبقاً لهذا اليوم",

    // Deposit
    "deposit.title": "إيداع الأموال (شحن الرصيد)",
    "deposit.subtitle": "قم بشحن حسابك باستخدام عملة USDT عبر الشبكات المعتمدة",
    "deposit.network": "اختر شبكة التحويل",
    "deposit.address": "عنوان المحفظة للإيداع",
    "deposit.amount": "مبلغ الإيداع (USDT)",
    "deposit.txHash": "معرف العملية أو رقم الحوالة",
    "deposit.proof": "صورة إشعار التحويل",
    "deposit.uploadHint": "انقر لاختيار صورة إيصال التحويل أو اسحبها هنا",
    "deposit.submit": "تأكيد طلب الإيداع",
    "deposit.submitting": "جارٍ إرسال الطلب...",
    "deposit.minNotice": "الحد الأدنى للإيداع هو 10 دولارات.",
    "deposit.note": "تتم مراجعة عمليات الإيداع من قبل الإدارة وإضافة الرصيد في غضون دقائق معدودة.",
    "deposit.history": "سجل عمليات الإيداع",
    "deposit.copyAddress": "نسخ العنوان",
    "deposit.copied": "تم النسخ",
    "deposit.scanQr": "رمز الاستجابة السريعة",
    "deposit.notesTitle": "ملاحظات الإيداع",
    "deposit.aroundClock": "الإيداع متاح على مدار 24 ساعة يومياً.",
    "deposit.minAmount": "الحد الأدنى للإيداع هو 10 دولارات.",
    "deposit.afterSubmitNotice":
      "بعد الضغط على تقديم، سيتم إرسال طلب الإيداع للإدارة للتحقق والموافقة.",
    "deposit.changeScreenshot": "تغيير لقطة الشاشة",
    "deposit.removeScreenshot": "حذف الصورة",

    // Withdrawal
    "withdraw.title": "سحب الأرباح ورأس المال",
    "withdraw.subtitle": "اسحب أرباحك مباشرة إلى محفظتك الشخصية بدون أي رسوم مخفية",
    "withdraw.amount": "مبلغ السحب (USDT)",
    "withdraw.address": "عنوان محفظة السحب الرقمية",
    "withdraw.fee": "رسوم السحب",
    "withdraw.feeZero": "0.00 دولار (مجاناً)",
    "withdraw.receivable": "المبلغ الصافي الذي ستستلمه",
    "withdraw.submit": "تقديم طلب السحب",
    "withdraw.submitting": "جارٍ تقديم الطلب...",
    "withdraw.minNotice": "الحد الأدنى للسحب:",
    "withdraw.instantNotice": "تتم معالجة السحوبات يومياً بسرعة وأمان.",
    "withdraw.history": "سجل عمليات السحب",
    "withdraw.selectNetwork": "اختر شبكة السحب",
    "withdraw.walletLocked": "مقفل ومحمي",
    "withdraw.bindingRequired": "مطلوب للربط",
    "withdraw.lockedDesc": "عنوانك مسجل ومقفل لحماية أموالك من أي محاولة تغيير غير مصرح بها.",
    "withdraw.unlockedDesc": "قم بإدخال عنوان محفظتك ثم اضغط (ربط) لحفظه بحسابك بصورة دائمة.",
    "withdraw.addressPlaceholder": "أدخل عنوان المحفظة (يبدأ بـ 0x أو T)",
    "withdraw.bindBtn": "ربط المحفظة",
    "withdraw.bindSuccess": "تم ربط وقفل عنوان السحب بحسابك بنجاح وحمايته من التغيير.",
    "withdraw.withdrawAll": "سحب الكل",
    "withdraw.requestedAmount": "المبلغ المطلوب سحبه",
    "withdraw.platformFee": "رسوم المنصة",
    "withdraw.importantNotes": "ملاحظات هامة",
    "withdraw.hoursNotice": "وقت السحب: يومياً من",
    "withdraw.recentHistory": "سجل السحوبات الأخيرة",
    "withdraw.noHistory": "لا توجد طلبات سحب سابقة.",
    "withdraw.viewAll": "عرض الكل",
    "withdraw.withdrawableBalance": "الرصيد القابل للسحب",

    // Account
    "account.title": "حسابي الشخصي",
    "account.subtitle": "إدارة الحساب، تفاصيل المحفظة، الأمان وإعدادات التطبيق",
    "account.profile": "الملف الشخصي",
    "account.security": "الأمان والحماية",
    "account.walletBind": "ربط عنوان المحفظة",
    "account.walletAddress": "عنوان USDT الخاص بك",
    "account.changePass": "تغيير كلمة المرور",
    "account.preferences": "التفضيلات والمظهر",
    "account.theme": "المظهر (ليلي / نهاري)",
    "account.language": "لغة التطبيق",
    "account.about": "عن شركة Valoriza",
    "account.support": "مركز الدعم والمساعدة",
    "account.logout": "تسجيل الخروج من الحساب",
    "account.memberSince": "تاريخ الانضمام",
    "account.trialPeriod": "فترة تجريبية",
    "account.recordsWithdrawals": "سجل السحوبات",
    "account.recordsDeposits": "سجل الإيداع",
    "account.recordsTransactions": "سجل المعاملات المالية",
    "account.recordsRewards": "سجل المكافآت",
    "account.newPassword": "كلمة المرور الجديدة",
    "account.confirmPassword": "تأكيد كلمة المرور الجديدة",
    "account.passwordMinLength": "كلمة المرور يجب أن لا تقل عن 6 أحرف",
    "account.passwordMismatch": "كلمتا المرور غير متطابقتين",
    "account.passwordChangedSuccess": "تم تغيير كلمة المرور بنجاح",
    "account.savePassword": "حفظ كلمة المرور",
    "account.saving": "جاري الحفظ...",
    "account.securityNoticeTitle": "حماية الحساب والأمان",
    "account.securityNoticeDesc":
      "احرص دائماً على عدم مشاركة بيانات تسجيل الدخول أو كلمة المرور مع أي طرف ثالث. جميع المعاملات مشفرة ومؤمنة بالكامل.",

    // Support
    "support.title": "خدمة العملاء والدعم الفني",
    "support.subtitle": "فريقنا متواجد على مدار الساعة لمساعدتك في أي استفسار",
    "support.liveChat": "المحادثة الفورية المباشرة",
    "support.telegram": "قناة تيليجرام الرسمية",
    "support.whatsapp": "دعم واتساب الفوري",
    "support.workingHours": "ساعات العمل: 24/7 دون توقف",
    "support.faqTitle": "الأسئلة الشائعة",
    "support.contactNow": "تواصل الآن",
    "support.officialChannels": "قنوات موثوقة ومعتمدة",
    "support.backToAccount": "العودة للحساب",
    "support.alwaysHere": "نحن هنا لمساعدتك دائماً",
    "support.securityNotice":
      "جميع القنوات الرسمية موثقة ومعتمدة من إدارة Valoriza، تجنب مشاركة بيانات المرور أو الرموز السرية مع أي شخص.",

    // Records
    "records.title": "سجل العمليات المالية",
    "records.statement": "كشف الحساب والعمليات",
    "records.tabTransactions": "المعاملات",
    "records.tabDeposits": "الإيداعات",
    "records.tabWithdrawals": "السحوبات",
    "records.tabRewards": "المكافآت",
    "records.emptyDeposits": "لا توجد أي عمليات إيداع مسجلة.",
    "records.emptyWithdrawals": "لا توجد أي عمليات سحب مسجلة.",
    "records.emptyTransactions": "لا توجد أي معاملات مالية حتى الآن.",
    "records.emptyRewards": "لا توجد أي مكافآت مسجلة حتى الآن.",
    "records.completed": "مكتمل ومؤكد",
    "records.rejected": "مرفوض",
    "records.pending": "قيد المراجعة",
    "records.transferred": "تم التحويل",
    "records.netReceived": "صافي المستلم",
    "records.fee": "الرسوم",
    "records.balanceAfter": "الرصيد بعد العملية",
    "records.adminNote": "ملاحظة الإدارة",

    // Admin
    "admin.title": "لوحة الإدارة المتقدمة",
    "admin.subtitle": "مراقبة وإدارة المنصة، طلبات الإيداع والسحب والمستخدمين",
    "admin.overview": "نظرة عامة",
    "admin.deposits": "طلبات الإيداع",
    "admin.withdrawals": "طلبات السحب",
    "admin.users": "المستخدمون",
    "admin.vip": "باقات العضوية المميزة",
    "admin.tasks": "إدارة المهام",
    "admin.wheel": "عجلة الحظ",
    "admin.broadcast": "الإشعارات الجماعية",
    "admin.settings": "إعدادات المنصة",
    "admin.referralRates": "نسب مكافآت الإحالة",
    "admin.referralLevel1": "مكافأة إحالة المستوى الأول (%)",
    "admin.referralLevel2": "مكافأة إحالة المستوى الثاني (%)",
    "admin.referralLevel3": "مكافأة إحالة المستوى الثالث (%)",
    "admin.audit": "سجلات التدقيق",
    "admin.approve": "موافقة وقبول",
    "admin.reject": "رفض الطلب",
    "admin.pending": "قيد المراجعة",
    "admin.approved": "مقبول",
    "admin.rejected": "مرفوض",

    // Status
    "status.pending": "قيد المراجعة",
    "status.approved": "مكتمل ومقبول",
    "status.rejected": "مرفوض",
    "status.completed": "مكتمل",
    "status.active": "نشط",
    "status.expired": "منتهي",
    "status.not_started": "لم يبدأ بعد",
  },
  en: {} as Record<string, string>,
  es: {} as Record<string, string>,
};

translations.en = Object.fromEntries(
  Object.entries(translations.ar).map(([key, value]) => [key, translateLegacyText(value, [], "en")]),
);
translations.es = Object.fromEntries(
  Object.entries(translations.ar).map(([key, value]) => [key, translateLegacyText(value, [], "es")]),
);
Object.assign(translations.en, {
  "auth.errPasswordRequired": "Enter a password for your account.",
  "auth.errPasswordTooLong": "The password exceeds the technical limit of 72 bytes. Use a shorter password.",
  "auth.errEmail": "Enter a valid email address.",
  "auth.errRegistration": "Check your registration details and complete the required fields.",
  "auth.errUnavailable": "The server could not verify your account. Please try again; this does not mean your password is incorrect.",
  "auth.errEmailConflict": "Multiple legacy accounts share this email and login details. Contact the platform administrator to recover your account without losing its data.",
  "auth.errInvalidReferral": "That referral code is not valid. Check it or leave the field blank to register without a referral.",
  "team.fromLevel1": "From level one",
  "team.fromLevel2": "From level two",
  "team.fromLevel3": "From level three",
  "admin.referralRates": "Referral reward rates",
  "admin.referralLevel1": "Level one referral reward (%)",
  "admin.referralLevel2": "Level two referral reward (%)",
  "admin.referralLevel3": "Level three referral reward (%)",
  "home.savingsFund": "Savings fund",
  "home.savingsDesc": "Save today and receive your capital and profit at maturity",
  "home.support247": "Support around the clock",
  "home.minWithdraw": "Minimum withdrawal: $6",
  "home.minDeposit": "Minimum deposit: $10",
  "home.availableBalance": "Available balance",
  "home.claimedDaily": "Daily reward claimed",
  "home.profits": "Profits",
  "home.invested": "Invested",
  "home.accountBalance": "Account balance",
  "home.support": "Customer support",
  "wheel.title": "Lucky wheel",
  "wheel.subtitle": "Spin the wheel and win cash prizes",
  "wheel.spinsLeft": "Spins remaining",
  "wheel.spinBtn": "Spin the wheel",
  "wheel.spinning": "Spinning...",
  "wheel.spinsCost": "Cost per spin",
  "wheel.noSpins": "No spins available",
});

Object.assign(translations.es, {
  "auth.errPasswordRequired": "Introduce una contraseña para tu cuenta.",
  "auth.errPasswordTooLong": "La contraseña supera el límite técnico de 72 bytes. Utiliza una más corta.",
  "auth.errEmail": "Introduce un correo electrónico válido.",
  "auth.errRegistration": "Revisa los datos de registro y completa los campos obligatorios.",
  "auth.errUnavailable": "El servidor no pudo verificar tu cuenta. Inténtalo de nuevo; esto no significa que tu contraseña sea incorrecta.",
  "auth.errEmailConflict": "Varias cuentas antiguas comparten este correo y los datos de acceso. Contacta con la administración de la plataforma para recuperar tu cuenta sin perder sus datos.",
  "auth.errInvalidReferral": "El código de referido no es válido. Compruébelo o deje el campo vacío para registrarse sin referido.",
  "home.savingsFund": "Fondo de ahorro",
  "home.savingsDesc": "Ahorra hoy y recibe tu capital y beneficio al vencimiento",
  "home.support247": "Atención las 24 horas",
  "home.minWithdraw": "Retiro mínimo: 6 $",
  "home.minDeposit": "Depósito mínimo: 10 $",
  "home.availableBalance": "Saldo disponible",
  "home.claimedDaily": "Recompensa diaria recibida",
  "home.profits": "Beneficios",
  "home.invested": "Invertido",
  "home.accountBalance": "Saldo de la cuenta",
  "home.support": "Atención al cliente",
  "wheel.title": "Ruleta de la suerte",
  "wheel.subtitle": "Gira la ruleta y gana premios en efectivo",
  "wheel.spinsLeft": "Giros restantes",
  "wheel.spinBtn": "Girar la ruleta",
  "wheel.spinning": "Girando...",
  "wheel.spinsCost": "Coste por giro",
  "wheel.noSpins": "No hay giros disponibles",
});

export type TranslationKey = keyof typeof translations.ar | (string & {});

interface I18nContextType {
  lang: LanguageCode;
  setLang: (lang: LanguageCode) => void;
  t: (key: TranslationKey, fallback?: string) => string;
  dir: "rtl" | "ltr";
  isRTL: boolean;
  currentLanguage: LanguageOption;
  languages: LanguageOption[];
}

const I18nContext = createContext<I18nContextType | null>(null);

const STORAGE_KEY = "valoriza_language";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang] = useState<LanguageCode>(storedLanguage);
  const currentLanguage = LANGUAGES.find((option) => option.code === lang)!;
  const dir = currentLanguage.dir;
  const isRTL = dir === "rtl";

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
      document.documentElement.dir = dir;
    }
  }, [lang, dir]);

  const setLang = (newLang: LanguageCode) => {
    if (!LANGUAGES.some((option) => option.code === newLang) || newLang === lang) return;
    try {
      localStorage.setItem(STORAGE_KEY, newLang);
    } catch {
      return;
    }
    // Reinitialize legacy module-level labels as well as React context, so the
    // entire application switches together instead of leaving stale mixed copy.
    window.location.reload();
  };

  const t = (key: TranslationKey, fallback?: string): string => {
    const dictionary = translations[lang] as Record<string, string>;
    return dictionary[key] || (fallback ? translateLegacyText(fallback, [], lang) : key);
  };

  return (
    <I18nContext.Provider
      value={{
        lang,
        setLang,
        t,
        dir,
        isRTL,
        currentLanguage,
        languages: LANGUAGES,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    const fallbackT = (key: TranslationKey, fallback?: string) =>
      translations.ar[key as keyof typeof translations.ar] || fallback || key;
    return {
      lang: "ar" as LanguageCode,
      setLang: () => {},
      t: fallbackT,
      dir: "rtl" as const,
      isRTL: true,
      currentLanguage: LANGUAGES[0]!,
      languages: LANGUAGES,
    };
  }
  return ctx;
}
