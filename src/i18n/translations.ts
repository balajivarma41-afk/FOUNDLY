import type { LanguageCode } from '../types/foundly.ts';

export const UI_STRINGS: Record<LanguageCode, Record<string, string>> = {
  en: {
    brand: 'Foundly',
    tagline: 'Lost it? Our detective is already on the case.',
    heroSub:
      'Report a lost or found item, check possible matches, and verify ownership using a private detail before meeting to collect it.',
    ctaLost: 'I Lost Something',
    ctaFound: 'I Found Something',
    judgeMode: 'Run 60s Judge Mode',
    navCases: 'My Cases',
    navBrowse: 'Browse Found',
    navImpact: 'Impact',
    navPoints: 'Collection Points',
    navAdmin: 'Admin',
    reportItem: 'Report Item',
    signIn: 'Sign In',
    signOut: 'Sign Out',
    loadDemo: 'Load Demo Data',
    detectiveNotebook: "Detective's Notebook",
    evidenceBoard: 'Evidence Board',
    looksLikeMine: 'This looks like mine',
    notMine: 'Not mine',
    keepWatching: 'Keep watching',
    aiTransparency:
      'Matches are AI-assisted suggestions from public attributes and travel plausibility. Secret vault details are never exposed; you always make the final decision.',
  },
  hi: {
    brand: 'Foundly',
    tagline: 'कुछ खो गया? हमारा डिटेक्टिव पहले से केस पर है।',
    heroSub:
      'खोई या मिली वस्तु की रिपोर्ट करें, संभावित मिलान देखें और वस्तु लेने से पहले एक निजी जानकारी से अपना स्वामित्व साबित करें।',
    ctaLost: 'मेरा सामान खो गया',
    ctaFound: 'मुझे सामान मिला',
    judgeMode: '60 सेकंड जज मोड चलाएं',
    navCases: 'मेरे केस',
    navBrowse: 'मिले सामान',
    navImpact: 'प्रभाव डैशबोर्ड',
    navPoints: 'कलेक्शन पॉइंट्स',
    navAdmin: 'एडमिन',
    reportItem: 'रिपोर्ट करें',
    signIn: 'साइन इन',
    signOut: 'साइन आउट',
    loadDemo: 'डेमो डेटा लोड करें',
    detectiveNotebook: 'डिटेक्टिव की नोटबुक',
    evidenceBoard: 'साक्ष्य बोर्ड',
    looksLikeMine: 'यह मेरा लगता है',
    notMine: 'मेरा नहीं है',
    keepWatching: 'नज़र बनाए रखें',
    aiTransparency:
      'मैच सार्वजनिक विवरणों और स्थान-समय तर्क पर आधारित AI सुझाव हैं। गुप्त विवरण कभी साझा नहीं किए जाते; अंतिम निर्णय हमेशा आपका होता है।',
  },
  te: {
    brand: 'Foundly',
    tagline: 'ఏదైనా పోయిందా? మా డిటెక్టివ్ ఇప్పటికే కేసుపై ఉన్నాడు.',
    heroSub:
      'పోయిన లేదా దొరికిన వస్తువును నివేదించండి. సరిపోలే నివేదికలను చూడండి. వస్తువును తీసుకునే ముందు వ్యక్తిగత వివరంతో మీ యాజమాన్యాన్ని నిర్ధారించండి.',
    ctaLost: 'నా వస్తువు పోయింది',
    ctaFound: 'నాకు వస్తువు దొరికింది',
    judgeMode: '60 సెకన్ల జడ్జ్ మోడ్',
    navCases: 'నా కేసులు',
    navBrowse: 'దొరికినవి',
    navImpact: 'ఇంపాక్ట్ డ్యాష్‌బోర్డ్',
    navPoints: 'కలెక్షన్ పాయింట్లు',
    navAdmin: 'అడ్మిన్',
    reportItem: 'రిపోర్ట్ చేయండి',
    signIn: 'సైన్ ఇన్',
    signOut: 'సైన్ అవుట్',
    loadDemo: 'డెమో డేటా లోడ్',
    detectiveNotebook: 'డిటెక్టివ్ నోట్‌బుక్',
    evidenceBoard: 'ఆధారాల బోర్డు',
    looksLikeMine: 'ఇది నాదిలా ఉంది',
    notMine: 'నాది కాదు',
    keepWatching: 'నిఘా ఉంచండి',
    aiTransparency:
      'మ్యాచ్‌లు బహిరంగ లక్షణాలపై ఆధారపడిన AI సూచనలు మాత్రమే. రహస్య వివరాలు ఎప్పుడూ బయటపెట్టబడవు; తుది నిర్ణయం ఎప్పుడూ మీదే.',
  },
};

export function t(lang: LanguageCode, key: string): string {
  return UI_STRINGS[lang]?.[key] || UI_STRINGS.en[key] || key;
}
