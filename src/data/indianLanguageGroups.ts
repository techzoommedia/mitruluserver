export interface DefaultLanguageGroupSeed {
  id: string;
  name: string;
  teluguName: string;
  description: string;
  avatar: string;
  category: string;
  isPublic: boolean;
  isHold: boolean;
  rules: string;
}

const DEFAULT_RULES = 'Please chat respectfully in this language community. No spam or abuse.';

export const INDIAN_LANGUAGE_GROUPS: DefaultLanguageGroupSeed[] = [
  {
    id: 'telugu',
    name: 'Telugu',
    teluguName: 'మన తెలుగు',
    description: 'మన తెలుగు ప్రజల పబ్లిక్ గ్రూప్ • ఇక్కడ అందరూ కలిసి సరదాగా చాట్ చేసుకోవచ్చు',
    avatar: '/groups/telugu.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'గౌరవంగా మాట్లాడండి, స్పామ్ చేయకండి (Be respectful, no spam)',
  },
  {
    id: 'english',
    name: 'English',
    teluguName: 'Global',
    description: 'English global community group • Connect, discuss, and chat respectfully with friends across India and worldwide',
    avatar: '/groups/english.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'hindi',
    name: 'Hindi',
    teluguName: 'हिन्दी',
    description: 'हिन्दी भाषी मित्रों का सार्वजनिक समूह • यहाँ सभी सम्मानपूर्वक बातचीत कर सकते हैं',
    avatar: '/groups/hindi.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'सम्मानपूर्वक बातचीत करें, स्पैम न करें (Be respectful, no spam)',
  },
  {
    id: 'tamil',
    name: 'Tamil',
    teluguName: 'தமிழ்',
    description: 'தமிழ் நண்பர்கள் அனைவரும் இணைந்து உரையாடும் பொதுக் குழு • அன்புடன் பேசுங்கள்',
    avatar: '/groups/tamil.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'மரியாதையுடன் பேசுங்கள், ஸ்பேம் செய்யாதீர்கள் (Be respectful, no spam)',
  },
  {
    id: 'kannada',
    name: 'Kannada',
    teluguName: 'ಕನ್ನಡ',
    description: 'ಕನ್ನಡ ಮಿತ್ರರ ಸಾರ್ವಜನಿಕ ಗುಂಪು • ಎಲ್ಲರೂ ಸೇರಿ ಸ್ನೇಹದಿಂದ ಮಾತನಾಡಬಹುದು',
    avatar: '/groups/kannada.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'ಗೌರವದಿಂದ ಮಾತನಾಡಿ, ಸ್ಪ್ಯಾಮ್ ಮಾಡಬೇಡಿ (Be respectful, no spam)',
  },
  {
    id: 'malayalam',
    name: 'Malayalam',
    teluguName: 'മലയാളം',
    description: 'മലയാളി സുഹൃത്തുക്കളുടെ പൊതു ഗ്രൂപ്പ് • എല്ലാവർക്കും സ്നേഹത്തോടെ സംസാരിക്കാം',
    avatar: '/groups/malayalam.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'ബഹുമാനത്തോടെ സംസാരിക്കുക, സ്പാം ഒഴിവാക്കുക (Be respectful, no spam)',
  },
  {
    id: 'marathi',
    name: 'Marathi',
    teluguName: 'मराठी',
    description: 'मराठी मित्रांचा सार्वजनिक समूह • येथे सर्वजण आनंदाने संवाद साधू शकतात',
    avatar: '/groups/marathi.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'आदराने संवाद साधा, स्पॅम करू नका (Be respectful, no spam)',
  },
  {
    id: 'bengali',
    name: 'Bengali',
    teluguName: 'বাংলা',
    description: 'বাংলাভাষী বন্ধুদের উন্মুক্ত আড্ডার গ্রুপ • সবাই মিলে আনন্দে কথা বলুন',
    avatar: '/groups/bengali.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'সম্মানের সাথে কথা বলুন, স্প্যাম করবেন না (Be respectful, no spam)',
  },
  {
    id: 'gujarati',
    name: 'Gujarati',
    teluguName: 'ગુજરાતી',
    description: 'ગુજરાતી મિત્રોનું જાહેર જૂથ • અહીં બધા સાથે મળીને આનંદથી વાતચીત કરી શકે છે',
    avatar: '/groups/gujarati.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'આદરપૂર્વક વાતચીત કરો, સ્પામ ન કરો (Be respectful, no spam)',
  },
  {
    id: 'punjabi',
    name: 'Punjabi',
    teluguName: 'ਪੰਜਾਬੀ',
    description: 'ਪੰਜਾਬੀ ਦੋਸਤਾਂ ਦਾ ਸਾਂਝਾ ਪਬਲਿਕ ਗਰੁੱਪ • ਇੱਥੇ ਸਾਰੇ ਪਿਆਰ ਤੇ ਸਤਿਕਾਰ ਨਾਲ ਗੱਲਬਾਤ ਕਰ ਸਕਦੇ ਹਨ',
    avatar: '/groups/punjabi.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'ਸਤਿਕਾਰ ਨਾਲ ਗੱਲਬਾਤ ਕਰੋ, ਸਪੈਮ ਨਾ ਕਰੋ (Be respectful, no spam)',
  },
  {
    id: 'odia',
    name: 'Odia',
    teluguName: 'ଓଡ଼ିଆ',
    description: 'ଓଡ଼ିଆ ବନ୍ଧୁମାନଙ୍କର ସାର୍ବଜନୀନ ଗ୍ରୁପ୍ • ଏଠାରେ ସମସ୍ତେ ଏକାଠି କଥାବାର୍ତ୍ତା କରିପାରିବେ',
    avatar: '/groups/odia.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: 'ସମ୍ମାନର ସହିତ କଥା ହୁଅନ୍ତୁ, ସ୍ପାମ୍ କରନ୍ତୁ ନାହିଁ (Be respectful, no spam)',
  },
  {
    id: 'urdu',
    name: 'Urdu',
    teluguName: 'اردو',
    description: 'اردو بولنے والے دوستوں کا پبلک گروپ • یہاں سب مل کر خوش اسلوبی سے گفتگو کر سکتے ہیں',
    avatar: '/groups/urdu.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'assamese',
    name: 'Assamese',
    teluguName: 'অসমীয়া',
    description: 'অসমীয়া বন্ধুসকলৰ ৰাজহুৱা গ্ৰুপ • ইয়াত সকলোৱে আনন্দৰে বাৰ্তালাপ কৰিব পাৰে',
    avatar: '/groups/assamese.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'konkani',
    name: 'Konkani',
    teluguName: 'कोंकणी',
    description: 'कोंकणी मित्रांचो सार्वजनिक पंगड • हांगा सगळे मेळून मोगान संवाद साधूं येता',
    avatar: '/groups/konkani.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'kashmiri',
    name: 'Kashmiri',
    teluguName: 'कश्मीरी • کٲشُر',
    description: 'Kashmiri language public group • Connect and converse warmly with Kashmiri friends',
    avatar: '/groups/kashmiri.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'maithili',
    name: 'Maithili',
    teluguName: 'मैथिली',
    description: 'मैथिली भाषी मित्र सभक सार्वजनिक समूह • एतय सभ गोटे स्नेह सँ गपशप कऽ सकैत छी',
    avatar: '/groups/maithili.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'manipuri',
    name: 'Manipuri',
    teluguName: 'মৈতৈলোন্',
    description: 'Manipuri (Meitei) community public group • Connect and chat with Manipuri friends',
    avatar: '/groups/manipuri.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'nepali',
    name: 'Nepali',
    teluguName: 'नेपाली',
    description: 'नेपाली भाषी साथीहरूको सार्वजनिक समूह • यहाँ सबै मिलेर आत्मीय कुराकानी गर्न सकिन्छ',
    avatar: '/groups/nepali.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'sanskrit',
    name: 'Sanskrit',
    teluguName: 'संस्कृतम्',
    description: 'संस्कृतप्रेमिणां सार्वजनिकः समूहः • अत्र सर्वे सौहार्देन संवादं कर्तुं शक्नुवन्ति',
    avatar: '/groups/sanskrit.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'sindhi',
    name: 'Sindhi',
    teluguName: 'सिंधी • سنڌي',
    description: 'Sindhi community public group • Connect and chat warmly with Sindhi friends',
    avatar: '/groups/sindhi.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'bodo',
    name: 'Bodo',
    teluguName: 'बड़ो',
    description: 'Bodo community public group • Connect and chat warmly with Bodo friends',
    avatar: '/groups/bodo.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'dogri',
    name: 'Dogri',
    teluguName: 'डोगरी',
    description: 'डोगरी मित्तें दा सार्वजनिक समूह • इत्थें सारे रलियै प्यार कन्नै गल्लबात करी सकदे न',
    avatar: '/groups/dogri.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
  {
    id: 'santali',
    name: 'Santali',
    teluguName: 'संताली',
    description: 'Santali community public group • Connect and chat with Santali friends worldwide',
    avatar: '/groups/santali.webp',
    category: 'Community',
    isPublic: true,
    isHold: false,
    rules: DEFAULT_RULES,
  },
];

export const INDIAN_LANGUAGE_GROUP_ORDER = new Map<string, number>(
  INDIAN_LANGUAGE_GROUPS.map((g, idx) => [g.id, idx])
);

export interface DefaultCommunityRoomSeed {
  roomId: string;
  name: string;
  teluguTitle: string;
  language: string;
  type: 'audio' | 'video';
  topic: string;
  avatar: string;
  isStopped: boolean;
  stoppedReason: string;
  restrictions: {
    listenOnly: boolean;
    disableVideo: boolean;
    verifiedOnly: boolean;
  };
  blockedUsers: string[];
  admins: string[];
  tags: string[];
  maxParticipants: number;
  costCoins: number;
}

export const INDIAN_LANGUAGE_COMMUNITY_ROOMS: DefaultCommunityRoomSeed[] =
  INDIAN_LANGUAGE_GROUPS.map((g) => ({
    roomId: `comm_${g.id}`,
    name: `${g.name} Community`,
    teluguTitle: g.teluguName,
    language: g.name,
    type: 'audio',
    topic: g.description,
    avatar: g.avatar,
    isStopped: false,
    stoppedReason: '',
    restrictions: {
      listenOnly: false,
      disableVideo: false,
      verifiedOnly: false,
    },
    blockedUsers: [],
    admins: [],
    tags: [g.name, 'Community', 'Voice'],
    maxParticipants: 50,
    costCoins: 0,
  }));

export const INDIAN_LANGUAGE_COMMUNITY_ORDER = new Map<string, number>(
  INDIAN_LANGUAGE_COMMUNITY_ROOMS.map((room, idx) => [room.roomId, idx])
);
