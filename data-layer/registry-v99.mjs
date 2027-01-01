// CHASING 多藝人資料層 R02 —— 藝人登記表（registry）
// 獨立新寫模組（非 R01 原件，見 README.md）。零依賴 ESM。
//
// 原則：
// 1. 穩定鍵永不更改：團體 artistId 為小寫短鍵（ive / aespa / twice），
//    成員 memberId 為「<artistId>-<藝名小寫>」。顯示名可改，鍵不可改。
// 2. 只登記最小可靠欄位：藝名英文寫法為公開常識；中／日／韓名、本名、
//    官方 uuid 等未經 R08-02 複核前一律 null，不虛構、不拿研究原型冒充官方。
// 3. MISAMO 為 TWICE 子團，僅名義登記；是否可獨立關注待 PM 裁決，
//    本版 followable=false（fail-closed，不先斬後奏）。

export const REGISTRY_VERSION = "2.0.0";

const member = (memberId, artistId, stageNameEn) => ({
  memberId,
  artistId,
  stageName: { en: stageNameEn, zh: null, ko: null, ja: null },
  legalName: null, // 未複核，不虛構
  officialUuid: null, // 待 R08-02；研究原型 uuid 不得填入此欄
});

export const REGISTRY = Object.freeze({
  registryVersion: REGISTRY_VERSION,
  artists: [
    {
      artistId: "ive",
      type: "group",
      name: { en: "IVE", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: ["ive-gaeul", "ive-yujin", "ive-rei", "ive-wonyoung", "ive-liz", "ive-leeseo"],
    },
    {
      artistId: "aespa",
      type: "group",
      name: { en: "aespa", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: ["aespa-karina", "aespa-giselle", "aespa-winter", "aespa-ningning"],
    },
    {
      artistId: "twice",
      type: "group",
      name: { en: "TWICE", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: [
        "twice-nayeon", "twice-jeongyeon", "twice-momo", "twice-sana", "twice-jihyo",
        "twice-mina", "twice-dahyun", "twice-chaeyoung", "twice-tzuyu",
      ],
    },
    {
      artistId: "misamo",
      type: "subunit",
      name: { en: "MISAMO", zh: null, ko: null, ja: null },
      parentArtistId: "twice",
      followable: false, // 待 PM 裁決
      officialUuid: null,
      memberIds: ["twice-momo", "twice-sana", "twice-mina"],
    },
    {
      artistId: "i-dle",
      type: "group",
      name: { en: "i-dle", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: ["i-dle-miyeon", "i-dle-minnie", "i-dle-soyeon", "i-dle-yuqi", "i-dle-shuhua"],
    },
    {
      artistId: "kiiikiii",
      type: "group",
      name: { en: "KiiiKiii", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: ["kiiikiii-leesol", "kiiikiii-sui", "kiiikiii-jiyu", "kiiikiii-haum", "kiiikiii-kya"],
    },
    {
      artistId: "iu",
      type: "solo",
      name: { en: "IU", zh: null, ko: null, ja: null },
      parentArtistId: null,
      followable: true,
      officialUuid: null,
      memberIds: ["iu-iu"],
    },
  ],
  members: [
    member("ive-gaeul", "ive", "Gaeul"),
    member("ive-yujin", "ive", "Yujin"),
    member("ive-rei", "ive", "Rei"),
    member("ive-wonyoung", "ive", "Wonyoung"),
    member("ive-liz", "ive", "Liz"),
    member("ive-leeseo", "ive", "Leeseo"),
    member("aespa-karina", "aespa", "Karina"),
    member("aespa-giselle", "aespa", "Giselle"),
    member("aespa-winter", "aespa", "Winter"),
    member("aespa-ningning", "aespa", "Ningning"),
    member("twice-nayeon", "twice", "Nayeon"),
    member("twice-jeongyeon", "twice", "Jeongyeon"),
    member("twice-momo", "twice", "Momo"),
    member("twice-sana", "twice", "Sana"),
    member("twice-jihyo", "twice", "Jihyo"),
    member("twice-mina", "twice", "Mina"),
    member("twice-dahyun", "twice", "Dahyun"),
    member("twice-chaeyoung", "twice", "Chaeyoung"),
    member("twice-tzuyu", "twice", "Tzuyu"),
    member("i-dle-miyeon", "i-dle", "Miyeon"),
    member("i-dle-minnie", "i-dle", "Minnie"),
    member("i-dle-soyeon", "i-dle", "Soyeon"),
    member("i-dle-yuqi", "i-dle", "Yuqi"),
    member("i-dle-shuhua", "i-dle", "Shuhua"),
    member("kiiikiii-leesol", "kiiikiii", "Leesol"),
    member("kiiikiii-sui", "kiiikiii", "Sui"),
    member("kiiikiii-jiyu", "kiiikiii", "Jiyu"),
    member("kiiikiii-haum", "kiiikiii", "Haum"),
    member("kiiikiii-kya", "kiiikiii", "Kya"),
    member("iu-iu", "iu", "IU"),
  ],
});

export const artistById = (registry, artistId) =>
  registry.artists.find((a) => a.artistId === artistId) ?? null;

export const memberById = (registry, memberId) =>
  registry.members.find((m) => m.memberId === memberId) ?? null;
