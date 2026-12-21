// The 30 call languages, as BCP-47 codes Twilio ConversationRelay understands.
export const LANGUAGES = [
  ["en-US", "English"], ["es-ES", "Spanish"], ["es-MX", "Spanish (Mexico)"], ["zh-CN", "Chinese (Mandarin)"],
  ["hi-IN", "Hindi"], ["ar-SA", "Arabic"], ["fr-FR", "French"], ["pt-BR", "Portuguese (Brazil)"],
  ["ru-RU", "Russian"], ["ja-JP", "Japanese"], ["de-DE", "German"], ["ko-KR", "Korean"],
  ["vi-VN", "Vietnamese"], ["tr-TR", "Turkish"], ["it-IT", "Italian"], ["th-TH", "Thai"],
  ["pl-PL", "Polish"], ["uk-UA", "Ukrainian"], ["nl-NL", "Dutch"], ["id-ID", "Indonesian"],
  ["ta-IN", "Tamil"], ["ro-RO", "Romanian"], ["el-GR", "Greek"], ["cs-CZ", "Czech"],
  ["sv-SE", "Swedish"], ["he-IL", "Hebrew"], ["hu-HU", "Hungarian"], ["fil-PH", "Filipino"],
  ["bn-IN", "Bengali"], ["ms-MY", "Malay"],
];

const NAMES = new Map(LANGUAGES);
export const isLanguage = (code) => NAMES.has(code);
export const languageName = (code) => NAMES.get(code) || code;
