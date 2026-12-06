/**
 * PRINTGET — EDITORIAL STORE ENGINE (EDITION 6.5)
 * - Standard Storefront by Default (Frictionless 1-Click Buy)
 * - Slow, Noticeable Transformation on Scroll (Clean Standard ⇄ Custom Edition)
 * - Voluntary Personalization Canvas (Opens ONLY when '✦ Personalize' is tapped)
 */

// ==========================================
// 1. HIGH-FIDELITY VECTOR PRESET ASSETS (OFFLINE-SAFE)
// ==========================================
function createFriendsSvgData() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
    <defs>
      <linearGradient id="gSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fdba74"/>
        <stop offset="50%" stop-color="#fb7185"/>
        <stop offset="100%" stop-color="#334155"/>
      </linearGradient>
      <linearGradient id="gWarm" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fed7aa" stop-opacity="0.8"/>
        <stop offset="100%" stop-color="#f43f5e" stop-opacity="0.3"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#gSky)"/>
    <circle cx="200" cy="180" r="110" fill="#fef08a" opacity="0.45"/>
    <ellipse cx="200" cy="310" rx="260" ry="80" fill="#0f172a"/>
    <g fill="#020617">
      <circle cx="115" cy="140" r="18"/>
      <path d="M95 165 C95 158 135 158 135 165 L138 270 L92 270 Z"/>
      <circle cx="165" cy="130" r="19"/>
      <path d="M142 155 C142 148 188 148 188 155 L190 270 L140 270 Z"/>
      <circle cx="225" cy="132" r="19"/>
      <path d="M202 155 C202 148 248 148 248 155 L250 270 L200 270 Z"/>
      <circle cx="280" cy="142" r="18"/>
      <path d="M260 165 C260 158 300 158 300 165 L302 270 L258 270 Z"/>
    </g>
    <rect x="0" y="0" width="400" height="300" fill="url(#gWarm)" mix-blend-mode="overlay"/>
    <text x="200" y="52" font-family="'Space Grotesk', sans-serif" font-weight="700" font-size="16" fill="#ffffff" text-anchor="middle" letter-spacing="3">BEST FRIENDS • 2026</text>
    <text x="200" y="72" font-family="'Space Grotesk', sans-serif" font-weight="600" font-size="10" fill="#fef08a" text-anchor="middle" letter-spacing="1.5">FOREVER &amp; ALWAYS</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function createCoupleSvgData() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
    <defs>
      <linearGradient id="cSky" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fecdd3"/>
        <stop offset="50%" stop-color="#fb7185"/>
        <stop offset="100%" stop-color="#881337"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#cSky)"/>
    <circle cx="200" cy="135" r="95" fill="#ffffff" opacity="0.35"/>
    <g fill="#4c0519">
      <circle cx="170" cy="135" r="22"/>
      <circle cx="230" cy="138" r="21"/>
      <path d="M142 165 C142 155 198 155 198 165 L195 270 L140 270 Z"/>
      <path d="M202 165 C202 155 258 155 258 165 L260 270 L200 270 Z"/>
    </g>
    <path d="M200 85 C195 75 180 75 180 88 C180 102 200 114 200 114 C200 114 220 102 220 88 C220 75 205 75 200 85 Z" fill="#e11d48"/>
    <text x="200" y="46" font-family="'Space Grotesk', sans-serif" font-weight="700" font-size="16" fill="#ffffff" text-anchor="middle" letter-spacing="2">LOVED ONE • FOREVER</text>
    <text x="200" y="64" font-family="'Space Grotesk', sans-serif" font-weight="600" font-size="10" fill="#ffe4e6" text-anchor="middle" letter-spacing="1">TOGETHER ALWAYS</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function createPetSvgData() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
    <defs>
      <linearGradient id="pSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fef3c7"/>
        <stop offset="100%" stop-color="#b45309"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#pSky)"/>
    <circle cx="200" cy="155" r="68" fill="#fef9c3"/>
    <ellipse cx="200" cy="165" rx="50" ry="42" fill="#b45309"/>
    <ellipse cx="148" cy="150" rx="16" ry="32" fill="#78350f" transform="rotate(-15 148 150)"/>
    <ellipse cx="252" cy="150" rx="16" ry="32" fill="#78350f" transform="rotate(15 252 150)"/>
    <ellipse cx="200" cy="178" rx="22" ry="16" fill="#fde68a"/>
    <ellipse cx="200" cy="172" rx="9" ry="6" fill="#1c1917"/>
    <circle cx="182" cy="152" r="5" fill="#1c1917"/>
    <circle cx="218" cy="152" r="5" fill="#1c1917"/>
    <circle cx="184" cy="150" r="1.5" fill="#ffffff"/>
    <circle cx="220" cy="150" r="1.5" fill="#ffffff"/>
    <rect x="175" y="202" width="50" height="8" rx="4" fill="#dc2626"/>
    <circle cx="200" cy="214" r="6" fill="#eab308"/>
    <text x="200" y="52" font-family="'Space Grotesk', sans-serif" font-weight="700" font-size="16" fill="#78350f" text-anchor="middle" letter-spacing="2">MY BEST FRIEND • LEO</text>
    <text x="200" y="70" font-family="'Space Grotesk', sans-serif" font-weight="600" font-size="10" fill="#92400e" text-anchor="middle" letter-spacing="1">THE GOODEST BOY</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function createMemoriesSvgData() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
    <defs>
      <linearGradient id="uSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#090d16"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#uSky)"/>
    <g fill="#334155">
      <path d="M120 180 L200 130 L280 180 Z"/>
      <rect x="135" y="180" width="12" height="70"/>
      <rect x="165" y="180" width="12" height="70"/>
      <rect x="194" y="180" width="12" height="70"/>
      <rect x="223" y="180" width="12" height="70"/>
      <rect x="253" y="180" width="12" height="70"/>
      <rect x="110" y="250" width="180" height="15" rx="2"/>
    </g>
    <circle cx="80" cy="80" r="1.5" fill="#fbbf24"/>
    <circle cx="320" cy="70" r="1.5" fill="#fbbf24"/>
    <circle cx="290" cy="110" r="1.5" fill="#fbbf24"/>
    <circle cx="100" cy="120" r="1.5" fill="#fbbf24"/>
    <text x="200" y="60" font-family="'Space Grotesk', sans-serif" font-weight="700" font-size="16" fill="#fbbf24" text-anchor="middle" letter-spacing="2">MEMORIES • 2026</text>
    <text x="200" y="78" font-family="'Space Grotesk', sans-serif" font-weight="500" font-size="10" fill="#94a3b8" text-anchor="middle" letter-spacing="1">MOMENTS TO TREASURE</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

const PHOTO_PRESETS = {
  friends: {
    getUrl: createFriendsSvgData,
    caption: 'For My Best Friends • 2026'
  },
  couple: {
    getUrl: createCoupleSvgData,
    caption: 'Forever & Always • Loved One'
  },
  pet: {
    getUrl: createPetSvgData,
    caption: 'My Good Boy Leo • 2026'
  },
  campus: {
    getUrl: createMemoriesSvgData,
    caption: 'Memories • 2026'
  }
};

// ==========================================
// 2. APPLICATION STATE
// ==========================================
const state = {
  mode: 'identity', // 'identity' | 'photo' | 'quote'
  studentName: 'Riya Sharma',
  campusName: 'Mumbai',
  photoUrl: '', // Initialized on load
  photoCaption: 'For My Best Friends • 2026',
  quoteText: 'Focus on what matters, let go of the rest',
  quoteAuthor: 'Marcus Aurelius • RS',
  activeCategory: 'books-pens', // 'books-pens' | 'stickers-posters' | 'document-care'
  activeCustomObjectId: null, // Track object currently in the modal canvas
  cart: []
};

const FREE_SHIPPING_FLOOR = 399;

// ==========================================
// 3. DUAL-STATE VECTOR ENGINE (STANDARD VS CUSTOMIZED)
// ==========================================
function getProductVisual(visualKey, isCustomized = false, customState = null) {
  const s = (customState && typeof customState === 'object') ? customState : state;
  const mode = s.mode || 'identity';
  const safeName = (s.studentName || 'STUDENT').toUpperCase();
  const safeCampus = (s.campusName || 'CAMPUS').toUpperCase();
  const initials = safeName.split(' ').map(w => w[0]).join('').substring(0, 2) || 'PG';
  const photoUrl = s.photoUrl || createFriendsSvgData();
  const photoCaption = s.photoCaption || 'For My Loved Ones • 2026';
  const quoteText = s.quoteText || 'Focus on what matters, let go of the rest';
  const quoteAuthor = s.quoteAuthor || 'RS';

  switch (visualKey) {
    case 'pens':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad1_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F4F4F0"/>
              <stop offset="1" stop-color="#EAEAE4"/>
            </linearGradient>
            <linearGradient id="penBody1_${isCustomized}" x1="0" y1="0" x2="30" y2="0" gradientUnits="userSpaceOnUse">
              <stop stop-color="#2D3139"/>
              <stop offset="0.5" stop-color="#1A1C20"/>
              <stop offset="1" stop-color="#111215"/>
            </linearGradient>
            <linearGradient id="penBody2_${isCustomized}" x1="0" y1="0" x2="30" y2="0" gradientUnits="userSpaceOnUse">
              <stop stop-color="#5A6B5C"/>
              <stop offset="0.5" stop-color="#445346"/>
              <stop offset="1" stop-color="#323E34"/>
            </linearGradient>
            <linearGradient id="penBody3_${isCustomized}" x1="0" y1="0" x2="30" y2="0" gradientUnits="userSpaceOnUse">
              <stop stop-color="#C2847A"/>
              <stop offset="0.5" stop-color="#A6685E"/>
              <stop offset="1" stop-color="#8A5147"/>
            </linearGradient>
            <linearGradient id="brassTip_${isCustomized}" x1="0" y1="0" x2="1" y2="1">
              <stop stop-color="#F3D086"/>
              <stop offset="0.5" stop-color="#D4A853"/>
              <stop offset="1" stop-color="#9E7628"/>
            </linearGradient>
            <filter id="softShadow1_${isCustomized}" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="16" stdDeviation="12" flood-color="#0E0E11" flood-opacity="0.14"/>
            </filter>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad1_${isCustomized})"/>
          <g filter="url(#softShadow1_${isCustomized})" transform="rotate(-25 200 160)">
            <g transform="translate(140, 20)">
              <rect x="0" y="30" width="22" height="210" rx="4" fill="url(#penBody1_${isCustomized})"/>
              <path d="M0 30 L11 2 L22 30 Z" fill="url(#brassTip_${isCustomized})"/>
              <rect x="9" y="0" width="4" height="6" fill="#4A4A4A"/>
              <rect x="2" y="50" width="4" height="70" rx="2" fill="url(#brassTip_${isCustomized})"/>
              ${isCustomized ? `
                <!-- Laser Engraved Custom Text -->
                <text x="11" y="165" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#F59E0B" font-weight="700" text-anchor="middle" transform="rotate(90 11 165)">
                  ${mode === 'photo' ? 'MEMORY • 2026' : (mode === 'quote' ? `${quoteAuthor.substring(0, 6).toUpperCase()} • 2026` : `${initials} • 2026`)}
                </text>
              ` : `
                <!-- Standard Edition Minimal Rule -->
                <line x1="11" y1="120" x2="11" y2="190" stroke="#4A4E5A" stroke-width="1.5" stroke-dasharray="4 3"/>
              `}
              <rect x="0" y="220" width="22" height="20" rx="3" fill="#1A1C20"/>
            </g>
            <g transform="translate(175, 40)">
              <rect x="0" y="30" width="22" height="210" rx="4" fill="url(#penBody2_${isCustomized})"/>
              <path d="M0 30 L11 2 L22 30 Z" fill="url(#brassTip_${isCustomized})"/>
              <rect x="9" y="0" width="4" height="6" fill="#4A4A4A"/>
              <rect x="2" y="50" width="4" height="70" rx="2" fill="url(#brassTip_${isCustomized})"/>
              <rect x="0" y="220" width="22" height="20" rx="3" fill="#323E34"/>
            </g>
            <g transform="translate(210, 60)">
              <rect x="0" y="30" width="22" height="210" rx="4" fill="url(#penBody3_${isCustomized})"/>
              <path d="M0 30 L11 2 L22 30 Z" fill="url(#brassTip_${isCustomized})"/>
              <rect x="9" y="0" width="4" height="6" fill="#4A4A4A"/>
              <rect x="2" y="50" width="4" height="70" rx="2" fill="url(#brassTip_${isCustomized})"/>
              <rect x="0" y="220" width="22" height="20" rx="3" fill="#8A5147"/>
            </g>
          </g>
          <text x="360" y="295" font-family="'Space Grotesk', monospace" font-size="9" fill="#888880" text-anchor="end" letter-spacing="1">
            ${isCustomized ? (mode === 'photo' ? '✦ ENGRAVED MEMORY EDITION' : (mode === 'quote' ? `✦ MANTRA: ${quoteAuthor.toUpperCase()}` : `✦ CUSTOM MONOGRAM: ${initials}`)) : '0.5MM CERAMIC • STANDARD SET'}
          </text>
        </svg>
      `;

    case 'sleeve':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad2_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F2F2EE"/>
              <stop offset="1" stop-color="#E6E6DF"/>
            </linearGradient>
            <linearGradient id="frostedSleeve_${isCustomized}" x1="0" y1="0" x2="240" y2="280" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FFFFFF" stop-opacity="0.86"/>
              <stop offset="1" stop-color="#F0F0EB" stop-opacity="0.68"/>
            </linearGradient>
            <filter id="sleeveShadow_${isCustomized}" x="-10%" y="-10%" width="130%" height="130%">
              <feDropShadow dx="0" dy="18" stdDeviation="14" flood-color="#0E0E11" flood-opacity="0.12"/>
            </filter>
            <clipPath id="sleevePhotoClip_${isCustomized}">
              <rect x="25" y="45" width="85" height="75" rx="4"/>
            </clipPath>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad2_${isCustomized})"/>
          <g filter="url(#sleeveShadow_${isCustomized})" transform="translate(95, 25)">
            <rect x="15" y="25" width="190" height="245" rx="4" fill="#FFFFFF"/>
            
            ${isCustomized ? (mode === 'photo' ? `
              <g transform="translate(10, 0)">
                <image href="${photoUrl}" x="25" y="45" width="85" height="75" preserveAspectRatio="xMidYMid slice" clip-path="url(#sleevePhotoClip_${isCustomized})"/>
                <text x="120" y="65" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700">PHOTO</text>
                <text x="120" y="78" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700">EDITION</text>
                <text x="120" y="94" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#66666E">MEMORIES • 2026</text>
              </g>
              <line x1="35" y1="135" x2="185" y2="135" stroke="#DCDCD4" stroke-width="1.5"/>
              <line x1="35" y1="150" x2="160" y2="150" stroke="#EAEAE2" stroke-width="1.8"/>
            ` : (mode === 'quote' ? `
              <text x="35" y="58" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#0E0E11" font-weight="700">DAILY MANTRA</text>
              <text x="35" y="78" font-family="'Space Grotesk', serif" font-size="9.5" fill="#1C1E24" font-style="italic">“${quoteText.substring(0, 26)}...”</text>
              <text x="35" y="98" font-family="'Space Grotesk', monospace" font-size="7" fill="#66666E">— ${quoteAuthor.toUpperCase()}</text>
              <line x1="35" y1="112" x2="185" y2="112" stroke="#DCDCD4" stroke-width="1.5"/>
            ` : `
              <text x="35" y="58" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#0E0E11" font-weight="700">${safeName}</text>
              <text x="35" y="70" font-family="'Space Grotesk', monospace" font-size="7" fill="#66666E">${safeCampus} • OFFICIAL RECORD</text>
              <line x1="35" y1="80" x2="185" y2="80" stroke="#DCDCD4" stroke-width="1.5"/>
              <line x1="35" y1="95" x2="160" y2="95" stroke="#EAEAE2" stroke-width="1.8"/>
            `)) : `
              <!-- Standard Minimal Document Sheet -->
              <text x="35" y="58" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#0E0E11" font-weight="700">PRINTGET ARCHIVAL</text>
              <text x="35" y="70" font-family="'Space Grotesk', monospace" font-size="7" fill="#66666E">HEAVY 0.4MM EVA • A4 FORMAT</text>
              <line x1="35" y1="82" x2="185" y2="82" stroke="#DCDCD4" stroke-width="1.5"/>
              <line x1="35" y1="98" x2="160" y2="98" stroke="#EAEAE2" stroke-width="1.8"/>
              <line x1="35" y1="114" x2="175" y2="114" stroke="#EAEAE2" stroke-width="1.8"/>
              <line x1="35" y1="130" x2="150" y2="130" stroke="#EAEAE2" stroke-width="1.8"/>
            `}

            <rect x="0" y="10" width="215" height="270" rx="12" fill="url(#frostedSleeve_${isCustomized})" stroke="#FFFFFF" stroke-width="2"/>
            <rect x="0" y="10" width="215" height="18" rx="8" fill="#1C1E24"/>
            <circle cx="20" cy="19" r="5" fill="#FFFFFF"/>
            
            <rect x="25" y="225" width="165" height="24" rx="4" fill="#0E0E11" fill-opacity="0.88"/>
            <text x="107" y="240" font-family="'Space Grotesk', monospace" font-size="7" fill="#FFFFFF" text-anchor="middle" font-weight="700" letter-spacing="0.5">
              ${isCustomized ? (mode === 'photo' ? photoCaption.toUpperCase().substring(0, 24) : (mode === 'quote' ? `${quoteAuthor.toUpperCase()} • MANTRA` : safeName)) : 'PRINTGET • ARCHIVAL'}
            </text>
          </g>
        </svg>
      `;

    case 'sticky':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad3_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F4F4EE"/>
              <stop offset="1" stop-color="#E7E7E0"/>
            </linearGradient>
            <linearGradient id="bookCover_${isCustomized}" x1="0" y1="0" x2="220" y2="250" gradientUnits="userSpaceOnUse">
              <stop stop-color="#24272E"/>
              <stop offset="1" stop-color="#14161B"/>
            </linearGradient>
            <filter id="padShadow3_${isCustomized}" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="16" stdDeviation="14" flood-color="#0E0E11" flood-opacity="0.14"/>
            </filter>
            <clipPath id="bookPhotoClip_${isCustomized}">
              <rect x="22" y="36" width="76" height="70" rx="3"/>
            </clipPath>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad3_${isCustomized})"/>
          <g filter="url(#padShadow3_${isCustomized})" transform="translate(100, 32)">
            <!-- Hardcover Underlay Spine & Board -->
            <rect x="-4" y="-4" width="208" height="260" rx="6" fill="url(#bookCover_${isCustomized})"/>
            <!-- Book Spine Crease -->
            <line x1="14" y1="-4" x2="14" y2="256" stroke="#0D0E11" stroke-width="2"/>
            <line x1="17" y1="-4" x2="17" y2="256" stroke="#3A3E47" stroke-width="1"/>

            <!-- Paper Block Pages Stack -->
            <rect x="18" y="2" width="180" height="248" rx="3" fill="#EAE8DF"/>
            <rect x="20" y="4" width="176" height="244" rx="2" fill="#FAF9F4"/>

            <!-- Ribbon Bookmark hanging down -->
            <path d="M120 -4 L120 180 L126 174 L132 180 L132 -4 Z" fill="#991B1B" opacity="0.85"/>

            <!-- Translucent Note Film Overlay Layer -->
            <g transform="translate(26, 16)">
              <rect x="0" y="0" width="162" height="216" rx="4" fill="#FFFFFF" fill-opacity="0.82" stroke="#E2E2D8" stroke-width="1"/>
              <!-- Note Film Top Adhesive Strip -->
              <rect x="0" y="0" width="162" height="18" rx="2" fill="#D4A853" fill-opacity="0.25"/>
              <line x1="0" y1="18" x2="162" y2="18" stroke="#D4A853" stroke-opacity="0.4" stroke-width="1"/>

              ${isCustomized ? (mode === 'photo' ? `
                <rect x="18" y="32" width="84" height="96" rx="4" fill="#F8F8F4" stroke="#D4D4CA" stroke-width="1"/>
                <image href="${photoUrl}" x="22" y="36" width="76" height="70" preserveAspectRatio="xMidYMid slice" clip-path="url(#bookPhotoClip_${isCustomized})"/>
                <text x="60" y="118" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#1C1E24" font-weight="700" text-anchor="middle">MEMORIES</text>

                <text x="18" y="148" font-family="'Space Grotesk', monospace" font-size="8" fill="#1C1E24" font-weight="700">${photoCaption}</text>
                <text x="18" y="162" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#888880">HARDCOVER BOOK EDITION • 2026</text>
                <line x1="18" y1="174" x2="144" y2="174" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="188" x2="120" y2="188" stroke="#E5E5DC" stroke-width="1.2"/>
              ` : (mode === 'quote' ? `
                <text x="18" y="46" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#D4A853" font-weight="700" letter-spacing="1">EX LIBRIS • MANTRA</text>
                <text x="18" y="80" font-family="'Space Grotesk', serif" font-size="10.5" fill="#111215" font-weight="700" font-style="italic">“${quoteText.substring(0, 24)}...”</text>
                <text x="18" y="108" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#66666E">— ${quoteAuthor.toUpperCase()}</text>
                <line x1="18" y1="126" x2="144" y2="126" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="142" x2="144" y2="142" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="158" x2="110" y2="158" stroke="#E5E5DC" stroke-width="1.2"/>
                <text x="18" y="196" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#999">HARDCOVER ARCHIVAL BOOK</text>
              ` : `
                <rect x="14" y="32" width="134" height="66" rx="4" fill="#FAF8F2" stroke="#D4A853" stroke-width="1.2"/>
                <text x="81" y="54" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#9E7628" font-weight="700" text-anchor="middle" letter-spacing="1.5">EX LIBRIS</text>
                <text x="81" y="72" font-family="'Space Grotesk', monospace" font-size="9.5" fill="#111215" font-weight="700" text-anchor="middle">${safeName}</text>
                <text x="81" y="86" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#78716C" text-anchor="middle">${safeCampus} • 2026</text>

                <line x1="18" y1="118" x2="144" y2="118" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="134" x2="144" y2="134" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="150" x2="144" y2="150" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="166" x2="110" y2="166" stroke="#E5E5DC" stroke-width="1.2"/>
                <text x="18" y="196" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#999">TRANSLUCENT NOTE FILM • 100 SHEETS</text>
              `)) : `
                <!-- Standard Edition Minimal Hardcover Book Page -->
                <text x="18" y="44" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#111215" font-weight="700" letter-spacing="1">PRINTGET HARDCOVER BOOK</text>
                <text x="18" y="58" font-family="'Space Grotesk', monospace" font-size="6.8" fill="#78716C">TRANSLUCENT TRACE FILM • 100 MATTE SHEETS</text>

                <line x1="18" y1="80" x2="144" y2="80" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="96" x2="144" y2="96" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="112" x2="144" y2="112" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="128" x2="144" y2="128" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="144" x2="144" y2="144" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="160" x2="144" y2="160" stroke="#E5E5DC" stroke-width="1.2"/>
                <line x1="18" y1="176" x2="105" y2="176" stroke="#E5E5DC" stroke-width="1.2"/>
                <text x="18" y="198" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#999">CLEAN STANDARD EDITION</text>
              `}
            </g>
          </g>
        </svg>
      `;

    case 'portfolio':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad4_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F2F2EE"/>
              <stop offset="1" stop-color="#E5E5DF"/>
            </linearGradient>
            <linearGradient id="leatherGrad_${isCustomized}" x1="0" y1="0" x2="260" y2="220" gradientUnits="userSpaceOnUse">
              <stop stop-color="#242220"/>
              <stop offset="0.5" stop-color="#1A1817"/>
              <stop offset="1" stop-color="#0E0D0C"/>
            </linearGradient>
            <filter id="folioShadow_${isCustomized}" x="-15%" y="-15%" width="135%" height="135%">
              <feDropShadow dx="0" dy="20" stdDeviation="15" flood-color="#0E0E11" flood-opacity="0.18"/>
            </filter>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad4_${isCustomized})"/>
          <g filter="url(#folioShadow_${isCustomized})" transform="translate(80, 45)">
            <rect x="0" y="0" width="240" height="195" rx="14" fill="url(#leatherGrad_${isCustomized})"/>
            <rect x="6" y="6" width="228" height="183" rx="10" stroke="#8A7A68" stroke-width="1.5" stroke-dasharray="5 4" fill="none"/>
            <path d="M0 0 L120 70 L240 0 Z" fill="#151413"/>
            <path d="M6 3 L120 65 L234 3" stroke="#8A7A68" stroke-width="1.5" stroke-dasharray="5 4" fill="none"/>
            <circle cx="120" cy="54" r="8" fill="#D4A853"/>
            <circle cx="120" cy="54" r="4" fill="#9E7628"/>
            <text x="120" y="145" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#D4A853" text-anchor="middle" letter-spacing="1.5">
              ${isCustomized ? (mode === 'photo' ? 'PHOTO ARCHIVE' : (mode === 'quote' ? `“${quoteText.substring(0, 22)}...”` : safeName)) : 'PRINTGET'}
            </text>
            <text x="120" y="160" font-family="'Space Grotesk', monospace" font-size="7" fill="#9E7628" text-anchor="middle" letter-spacing="1.5">
              ${isCustomized ? (mode === 'photo' ? photoCaption.toUpperCase().substring(0, 24) : (mode === 'quote' ? `BY ${quoteAuthor.toUpperCase()}` : `EDITION • ${safeCampus}`)) : 'VEGAN SADDLE LEATHER • A4'}
            </text>
          </g>
        </svg>
      `;

    case 'clipboard':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad5_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F4F4EE"/>
              <stop offset="1" stop-color="#E8E8E0"/>
            </linearGradient>
            <linearGradient id="acrylicGrad_${isCustomized}" x1="0" y1="0" x2="200" y2="240" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FFFFFF" stop-opacity="0.95"/>
              <stop offset="1" stop-color="#EBF1F5" stop-opacity="0.8"/>
            </linearGradient>
            <linearGradient id="brassClamp_${isCustomized}" x1="0" y1="0" x2="80" y2="30" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F5D78E"/>
              <stop offset="0.5" stop-color="#D4A853"/>
              <stop offset="1" stop-color="#9E7628"/>
            </linearGradient>
            <filter id="clipShadow_${isCustomized}" x="-15%" y="-15%" width="135%" height="135%">
              <feDropShadow dx="0" dy="18" stdDeviation="14" flood-color="#0E0E11" flood-opacity="0.12"/>
            </filter>
            <clipPath id="clipboardPhotoClip_${isCustomized}">
              <rect x="25" y="48" width="150" height="120" rx="4"/>
            </clipPath>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad5_${isCustomized})"/>
          <g filter="url(#clipShadow_${isCustomized})" transform="translate(100, 35)">
            <rect x="0" y="0" width="200" height="245" rx="12" fill="url(#acrylicGrad_${isCustomized})" stroke="#FFFFFF" stroke-width="2"/>
            <rect x="15" y="25" width="170" height="210" rx="2" fill="#FFFFFF"/>
            
            ${isCustomized ? (mode === 'photo' ? `
              <image href="${photoUrl}" x="25" y="48" width="150" height="120" preserveAspectRatio="xMidYMid slice" clip-path="url(#clipboardPhotoClip_${isCustomized})"/>
              <text x="100" y="186" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#1C1E24" text-anchor="middle" font-weight="700">${photoCaption}</text>
              <text x="100" y="198" font-family="'Space Grotesk', monospace" font-size="6" fill="#888880" text-anchor="middle">DESK DISPLAY • 2026</text>
            ` : (mode === 'quote' ? `
              <text x="100" y="70" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#D4A853" text-anchor="middle" letter-spacing="1">ARCHIVAL MANTRA</text>
              <text x="100" y="112" font-family="'Space Grotesk', serif" font-size="10.5" fill="#0E0E11" text-anchor="middle" font-weight="700" font-style="italic">“${quoteText.substring(0, 26)}”</text>
              <text x="100" y="142" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#66666E" text-anchor="middle">— ${quoteAuthor}</text>
              <line x1="60" y1="160" x2="140" y2="160" stroke="#D8D8D0" stroke-width="1.5"/>
            ` : `
              <text x="100" y="55" font-family="'Space Grotesk', monospace" font-size="8" fill="#1C1E24" text-anchor="middle" font-weight="700">${safeName} • DESK DISPLAY</text>
              <line x1="30" y1="75" x2="155" y2="75" stroke="#D8D8D0" stroke-width="2"/>
              <line x1="30" y1="95" x2="140" y2="95" stroke="#E8E8E0" stroke-width="1.8"/>
            `)) : `
              <!-- Standard Studio Grid Board -->
              <text x="100" y="55" font-family="'Space Grotesk', monospace" font-size="8" fill="#1C1E24" text-anchor="middle" font-weight="700">PRINTGET DESK</text>
              <line x1="30" y1="75" x2="155" y2="75" stroke="#D8D8D0" stroke-width="2"/>
              <line x1="30" y1="95" x2="140" y2="95" stroke="#E8E8E0" stroke-width="1.8"/>
              <line x1="30" y1="115" x2="160" y2="115" stroke="#E8E8E0" stroke-width="1.8"/>
            `}

            <rect x="60" y="-8" width="80" height="32" rx="6" fill="url(#brassClamp_${isCustomized})" filter="url(#clipShadow_${isCustomized})"/>
            <rect x="75" y="-3" width="50" height="8" rx="4" fill="#664C16"/>
            <circle cx="100" cy="1" r="3" fill="#D4A853"/>
          </g>
        </svg>
      `;

    case 'stickersheet':
      return `
        <svg viewBox="0 0 400 320" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad6_${isCustomized}" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F3F3EF"/>
              <stop offset="1" stop-color="#E7E7E1"/>
            </linearGradient>
            <filter id="sheetShadow6_${isCustomized}" x="-15%" y="-15%" width="135%" height="135%">
              <feDropShadow dx="0" dy="18" stdDeviation="14" flood-color="#0E0E11" flood-opacity="0.12"/>
            </filter>
            <clipPath id="photoClipStick_${isCustomized}">
              <rect x="22" y="40" width="80" height="72" rx="4"/>
            </clipPath>
          </defs>
          <rect width="400" height="320" fill="url(#bgGrad6_${isCustomized})"/>
          <g filter="url(#sheetShadow6_${isCustomized})" transform="translate(100, 30)">
            <rect x="0" y="0" width="200" height="255" rx="8" fill="#FFFFFF" stroke="#E2E2DC" stroke-width="1.5"/>
            <line x1="10" y1="24" x2="190" y2="24" stroke="#D1D1C7" stroke-width="1" stroke-dasharray="3 3"/>
            <text x="10" y="16" font-family="'Space Grotesk', monospace" font-size="8" fill="#888880" font-weight="700">PRINTGET LAB • A4 VINYL</text>
            <text x="190" y="16" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700" text-anchor="end">MATTE DIE-CUT</text>

            ${isCustomized ? (mode === 'photo' ? `
              <rect x="18" y="34" width="88" height="108" rx="6" fill="#FBFBFA" stroke="#C8C8C0" stroke-width="1.2" stroke-dasharray="4 2"/>
              <image href="${photoUrl}" x="22" y="38" width="80" height="74" preserveAspectRatio="xMidYMid slice" clip-path="url(#photoClipStick_${isCustomized})"/>
              <text x="62" y="126" font-family="'Space Grotesk', monospace" font-size="6.5" fill="#0E0E11" font-weight="700" text-anchor="middle">${photoCaption.substring(0, 18)}</text>
              <text x="62" y="136" font-family="'Space Grotesk', monospace" font-size="5" fill="#888880" font-weight="600" text-anchor="middle">FOREVER • 2026</text>

              <circle cx="152" cy="65" r="28" fill="#FAF7F2" stroke="#D4A853" stroke-width="1.2" stroke-dasharray="3 2"/>
              <text x="152" y="62" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#9E7628" font-weight="700" text-anchor="middle">KEEP CLOSE</text>
              <text x="152" y="74" font-family="'Space Grotesk', monospace" font-size="6" fill="#B38936" font-weight="600" text-anchor="middle">MEMORIES</text>

              <rect x="114" y="104" width="76" height="34" rx="17" fill="#0E0E11" stroke="#888" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="152" y="125" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#FFFFFF" font-weight="700" text-anchor="middle">ALWAYS</text>

              <rect x="16" y="160" width="170" height="42" rx="6" fill="#F4F4EE" stroke="#A8A89E" stroke-width="1.2" stroke-dasharray="4 2"/>
              <text x="101" y="185" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#0E0E11" font-weight="700" text-anchor="middle">${photoCaption.toUpperCase()}</text>
              <text x="190" y="242" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#0E0E11" font-weight="700" text-anchor="end">PHOTO EDITION • PRINTGET</text>
            ` : (mode === 'quote' ? `
              <rect x="18" y="36" width="166" height="70" rx="8" fill="#0E0E11" stroke="#444" stroke-width="1.2" stroke-dasharray="3 2"/>
              <text x="101" y="64" font-family="'Space Grotesk', monospace" font-size="8" fill="#FFFFFF" font-weight="700" text-anchor="middle">“${quoteText.substring(0, 28)}”</text>
              <text x="101" y="82" font-family="'Space Grotesk', monospace" font-size="7" fill="#D4A853" font-weight="600" text-anchor="middle">— ${quoteAuthor.toUpperCase()}</text>

              <circle cx="55" cy="144" r="26" fill="#F4F4EE" stroke="#888" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="55" y="147" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700" text-anchor="middle">${initials} FOCUS</text>

              <rect x="96" y="120" width="90" height="48" rx="8" fill="#FAF7F2" stroke="#D4A853" stroke-width="1.2" stroke-dasharray="3 2"/>
              <text x="141" y="144" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#9E7628" font-weight="700" text-anchor="middle">DAILY MANTRA</text>

              <rect x="16" y="180" width="170" height="38" rx="19" fill="#F0EFEB" stroke="#B8B8AE" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="101" y="203" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700" text-anchor="middle">LESS BUT BETTER</text>
              <text x="190" y="242" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#0E0E11" font-weight="700" text-anchor="end">CRAFTED FOR: ${quoteAuthor.toUpperCase()}</text>
            ` : `
              <circle cx="55" cy="65" r="28" fill="#0E0E11" stroke="#888" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="55" y="69" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#FFF" font-weight="700" text-anchor="middle">${initials} FOCUS</text>

              <rect x="98" y="38" width="88" height="36" rx="6" fill="#F4F4EE" stroke="#A8A89E" stroke-width="1.2" stroke-dasharray="4 2"/>
              <text x="142" y="60" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700" text-anchor="middle">${safeName.split(' ')[0]}</text>

              <rect x="16" y="108" width="84" height="48" rx="6" fill="#1C1E24" stroke="#888" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="58" y="132" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#4ADE80" font-weight="700" text-anchor="middle">BUILD 2026</text>
              <text x="58" y="145" font-family="'Space Grotesk', monospace" font-size="7" fill="#94A3B8" text-anchor="middle">TAG: ACTIVE</text>

              <rect x="112" y="85" width="74" height="70" rx="8" fill="#FAF7F2" stroke="#D4A853" stroke-width="1.2" stroke-dasharray="3 2"/>
              <text x="149" y="118" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#9E7628" font-weight="700" text-anchor="middle">${safeCampus.split(' ')[0]}</text>
              <text x="149" y="132" font-family="'Space Grotesk', monospace" font-size="7" fill="#B38936" text-anchor="middle">CREATIVE CLUB</text>

              <rect x="16" y="170" width="170" height="42" rx="21" fill="#F0EFEB" stroke="#B8B8AE" stroke-width="1" stroke-dasharray="3 2"/>
              <text x="101" y="195" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#0E0E11" font-weight="700" text-anchor="middle">LESS BUT BETTER</text>
              <text x="190" y="242" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#0E0E11" font-weight="700" text-anchor="end">CRAFTED FOR: ${safeName}</text>
            `)) : `
              <!-- Standard Graphic Pack -->
              <circle cx="55" cy="65" r="28" fill="#0E0E11"/>
              <text x="55" y="69" font-family="'Space Grotesk', monospace" font-size="8" fill="#FFF" font-weight="700" text-anchor="middle">DEEP WORK</text>

              <rect x="98" y="38" width="88" height="36" rx="6" fill="#F4F4EE" stroke="#A8A89E" stroke-width="1"/>
              <text x="142" y="60" font-family="'Space Grotesk', monospace" font-size="8" fill="#0E0E11" font-weight="700" text-anchor="middle">BAUHAUS</text>

              <rect x="16" y="108" width="84" height="48" rx="6" fill="#1C1E24"/>
              <text x="58" y="132" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#4ADE80" font-weight="700" text-anchor="middle">DEV • 2026</text>
              <text x="58" y="145" font-family="'Space Grotesk', monospace" font-size="7" fill="#94A3B8" text-anchor="middle">GRID SYSTEM</text>

              <rect x="112" y="85" width="74" height="70" rx="8" fill="#FAF7F2" stroke="#D4A853" stroke-width="1"/>
              <text x="149" y="118" font-family="'Space Grotesk', monospace" font-size="8" fill="#9E7628" font-weight="700" text-anchor="middle">HELVETICA</text>
              <text x="149" y="132" font-family="'Space Grotesk', monospace" font-size="7" fill="#B38936" text-anchor="middle">ORIGINAL</text>

              <rect x="16" y="170" width="170" height="42" rx="21" fill="#F0EFEB" stroke="#B8B8AE" stroke-width="1"/>
              <text x="101" y="195" font-family="'Space Grotesk', monospace" font-size="8.5" fill="#0E0E11" font-weight="700" text-anchor="middle">LESS BUT BETTER</text>
              <text x="190" y="242" font-family="'Space Grotesk', monospace" font-size="7.5" fill="#888" font-weight="700" text-anchor="end">PRINTGET • A4</text>
            `}
          </g>
        </svg>
      `;

    default:
      return '';
  }
}

// ==========================================
// 4. THE 6 ICONIC CORE OBJECTS
// ==========================================
const OBJECTS = [
  {
    id: 'obj-02',
    num: '01 / 02',
    category: 'books-pens',
    categoryName: 'BOOKS & PEN',
    title: 'Translucent Note Film & Hardcover Book',
    specs: '100 Matte Trace Sheets • Tear-Resistant Micro-Adhesion',
    bullets: [
      'Annotate books & documents cleanly without ink bleed',
      'Waterproof, smudge-proof, and clean residue-free peel',
      'Optional custom property watermark or dedication'
    ],
    price: 249,
    mrp: 399,
    visualKey: 'sticky'
  },
  {
    id: 'obj-01',
    num: '02 / 02',
    category: 'books-pens',
    categoryName: 'BOOKS & PEN',
    title: 'Precision Needle-Tip Gel Pens',
    specs: '6-Color Set • 0.5mm Japanese Ceramic Tip • Bleed-Proof',
    bullets: [
      'Engineered for clean, zero-bleed everyday writing',
      'Optional custom laser monogram or quote engraving',
      'Direct courier dispatch to your doorstep'
    ],
    price: 299,
    mrp: 499,
    visualKey: 'pens'
  },
  {
    id: 'obj-03',
    num: '01 / 02',
    category: 'stickers-posters',
    categoryName: 'STICKERS & POSTER',
    title: 'Bespoke Die-Cut Vinyl Stickers',
    specs: 'Precision Laser Kiss-Cut (A4) • Weather-Resistant Matte',
    bullets: [
      'High-durability matte vinyl for laptops, tablets & bottles',
      'Optional personal photo sticker, custom badges & quotes',
      '1-Piece minimum order — premium precision cut'
    ],
    price: 299,
    mrp: 499,
    visualKey: 'stickersheet'
  },
  {
    id: 'obj-04',
    num: '02 / 02',
    category: 'stickers-posters',
    categoryName: 'STICKERS & POSTER',
    title: 'Optical Acrylic Desk Poster & Display',
    specs: '3mm Cast Bevelled Board • Vintage Solid Brass Clamp',
    bullets: [
      'Crystal clarity acrylic with hand-polished bevelled edges',
      'Optional custom photo print of loved ones clamped inside',
      'Display your favorite art, photos, or daily mantras'
    ],
    price: 349,
    mrp: 549,
    visualKey: 'clipboard'
  },
  {
    id: 'obj-05',
    num: '01 / 02',
    category: 'document-care',
    categoryName: 'DOCUMENT CARE',
    title: 'Archival Waterproof Zip Sleeve',
    specs: '0.4mm Frosted Heavy EVA • Airtight Sealed Track • A4 Format',
    bullets: [
      'Shields 40+ pages against water, spills, and everyday wear',
      'Optional personalized memory photo or custom name insert',
      'Airtight zipper keeps papers pristine in any weather'
    ],
    price: 249,
    mrp: 399,
    visualKey: 'sleeve'
  },
  {
    id: 'obj-06',
    num: '02 / 02',
    category: 'document-care',
    categoryName: 'DOCUMENT CARE',
    title: 'Magnetic Document Portfolio',
    specs: 'Saddle-Stitched Vegan Leather • Dual Concealed Magnetic Closure',
    bullets: [
      'Keeps major projects, certificates, and resumes crease-free',
      'Optional gold-foil custom name or mantra embossing',
      'Holds up to 60 sheets of heavyweight presentation prints'
    ],
    price: 349,
    mrp: 599,
    visualKey: 'portfolio'
  }
];

// ==========================================
// 5. LIFECYCLE INITIALIZATION
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  // Set default photo preset
  state.photoUrl = createFriendsSvgData();

  const modalActiveImg = document.getElementById('modalActivePhotoImg');
  if (modalActiveImg) modalActiveImg.src = state.photoUrl;

  renderShowcaseFeed();
  initEventListeners();
  initModalListeners();
  refreshCartUI();
  initScrollTransformationEngine();
});

// ==========================================
// 6. RENDER LOOKBOOK SHOWCASE FEED (SCROLL-DRIVEN TRANSFORMATION)
// ==========================================
function renderShowcaseFeed() {
  const feed = document.getElementById('showcaseFeed');
  if (!feed) return;

  const filtered = OBJECTS.filter(item => item.category === state.activeCategory);

  feed.innerHTML = filtered.map(item => `
    <article class="product-showcase-card" data-obj-id="${item.id}">
      <!-- Visual Frame with Scroll-Driven Transformation Stage -->
      <div class="card-visual-frame">
        <div class="reel-stage" id="reelStage-${item.id}" onclick="toggleCardStage('${item.id}')">
          <!-- Layer A: Clean Standard Edition -->
          <div class="reel-layer layer-standard">
            ${getProductVisual(item.visualKey, false)}
          </div>
          <!-- Layer B: Customized Edition (Reveals on Scroll) -->
          <div class="reel-layer layer-custom">
            ${getProductVisual(item.visualKey, true)}
          </div>
          <!-- Shimmer Light Gleam -->
          <div class="reel-gleam"></div>

          <!-- Minimal Floating Scroll Indicator Tag -->
          <div class="scroll-state-badge" id="scrollBadge-${item.id}">
            <span class="scroll-badge-indicator"></span>
            <span class="scroll-badge-label" id="scrollLabel-${item.id}">Clean Standard</span>
          </div>
        </div>
      </div>

      <div class="card-info-block">
        <div class="personalized-edition-callout">
          ✦ Pure Design • Optional Free Customization
        </div>

        <h2 class="card-title-serif">${item.title}</h2>
        <p class="card-specs-line">${item.specs}</p>

        <div class="card-selling-bullets">
          ${item.bullets.map(b => `
            <div class="bullet-item">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
              <span>${b}</span>
            </div>
          `).join('')}
        </div>

        <!-- Dual Action Bar: Regular Buy vs ✦ Personalize -->
        <div class="card-action-bar">
          <div class="card-price-stack">
            <span class="price-bold">₹${item.price}</span>
            <span class="mrp-muted">₹${item.mrp}</span>
          </div>

          <div class="card-btn-cluster">
            <button class="btn-card-standard" onclick="addStandardToBag('${item.id}')">
              Add Clean Standard
            </button>
            <button class="btn-card-personalize" onclick="openPersonalizeForObject('${item.id}')">
              ✦ Personalize
            </button>
          </div>
        </div>
      </div>
    </article>
  `).join('');

  // Re-evaluate scroll state after rendering
  setTimeout(updateScrollTransformations, 100);
}

// ==========================================
// 7. SCROLL-DRIVEN PRODUCT TRANSFORMATION ENGINE
// (Smoothly transforms as the customer scrolls down onto each product)
// ==========================================
let isScrollTicking = false;

function initScrollTransformationEngine() {
  window.addEventListener('scroll', () => {
    if (!isScrollTicking) {
      window.requestAnimationFrame(() => {
        updateScrollTransformations();
        isScrollTicking = false;
      });
      isScrollTicking = true;
    }
  }, { passive: true });

  window.addEventListener('resize', updateScrollTransformations, { passive: true });
  setTimeout(updateScrollTransformations, 150);
}

function updateScrollTransformations() {
  const cards = document.querySelectorAll('.product-showcase-card');
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;

  cards.forEach(card => {
    const id = card.getAttribute('data-obj-id');
    const stage = document.getElementById(`reelStage-${id}`);
    const label = document.getElementById(`scrollLabel-${id}`);
    const badge = document.getElementById(`scrollBadge-${id}`);
    if (!stage) return;

    const rect = card.getBoundingClientRect();
    const cardCenter = rect.top + rect.height * 0.45;

    // Active focal reading zone on screen
    const isInFocalView = (cardCenter > viewportHeight * 0.16 && cardCenter < viewportHeight * 0.78);

    if (isInFocalView) {
      if (!stage.classList.contains('is-customized')) {
        stage.classList.add('is-customized');
        stage.classList.remove('animating-gleam');
        void stage.offsetWidth; // Force reflow
        stage.classList.add('animating-gleam');

        if (label) {
          if (state.mode === 'photo') {
            label.textContent = '✦ With Photo Memory';
          } else if (state.mode === 'quote') {
            label.textContent = '✦ Engraved Mantra';
          } else {
            label.textContent = `✦ Engraved: ${state.studentName}`;
          }
        }
        if (badge) badge.classList.add('is-active');
      }
    } else {
      if (stage.classList.contains('is-customized')) {
        stage.classList.remove('is-customized');
        if (label) label.textContent = 'Clean Standard';
        if (badge) badge.classList.remove('is-active');
      }
    }
  });
}

window.toggleCardStage = function(objectId) {
  const stage = document.getElementById(`reelStage-${objectId}`);
  const label = document.getElementById(`scrollLabel-${objectId}`);
  const badge = document.getElementById(`scrollBadge-${objectId}`);
  if (!stage) return;

  const isNowCustom = !stage.classList.contains('is-customized');
  stage.classList.toggle('is-customized', isNowCustom);
  if (isNowCustom) {
    stage.classList.remove('animating-gleam');
    void stage.offsetWidth;
    stage.classList.add('animating-gleam');
  }

  if (label) {
    if (isNowCustom) {
      label.textContent = state.mode === 'photo' ? '✦ With Photo Memory' : (state.mode === 'quote' ? '✦ Engraved Mantra' : `✦ Engraved: ${state.studentName}`);
    } else {
      label.textContent = 'Clean Standard';
    }
  }
  if (badge) badge.classList.toggle('is-active', isNowCustom);
};

// ==========================================
// 8. STANDARD BUY CONTROLLER (FRICTIONLESS 1-CLICK)
// ==========================================
window.addStandardToBag = function(objectId) {
  const item = OBJECTS.find(o => o.id === objectId);
  if (!item) return;

  const standardItem = {
    id: `${item.id}-std`,
    baseId: item.id,
    num: item.num,
    title: `${item.title} (Standard Edition)`,
    specs: item.specs,
    price: item.price,
    visualKey: item.visualKey,
    isCustomized: false,
    qty: 1
  };

  addToCartArray(standardItem);
  openBagDrawer();
  triggerToast(`Added standard edition of "${item.title}"`);
};

// ==========================================
// 9. VOLUNTARY PERSONALIZATION CANVAS CONTROLLER
// ==========================================
window.openPersonalizeForObject = function(objectId) {
  const item = OBJECTS.find(o => o.id === objectId);
  if (!item) return;

  state.activeCustomObjectId = objectId;

  // Populate Sheet Header & Price
  const meta = document.getElementById('modalObjectMeta');
  const title = document.getElementById('modalObjectTitle');
  const price = document.getElementById('modalObjectPriceText');

  if (meta) meta.textContent = `COMPLIMENTARY PERSONALIZATION • OBJECT ${item.num}`;
  if (title) title.textContent = `Personalize: ${item.title}`;
  if (price) price.textContent = `₹${item.price}`;

  // Render Live Canvas Preview for this specific object
  updateModalCanvasVisual();

  // Open Bottom Sheet
  const backdrop = document.getElementById('customizerBackdrop');
  if (backdrop) backdrop.classList.add('open');
};

function updateModalCanvasVisual() {
  const container = document.getElementById('modalCanvasVisual');
  if (!container || !state.activeCustomObjectId) return;

  const item = OBJECTS.find(o => o.id === state.activeCustomObjectId);
  if (!item) return;

  container.innerHTML = getProductVisual(item.visualKey, true);
}

window.confirmPersonalizedToBag = function() {
  if (!state.activeCustomObjectId) return;
  const item = OBJECTS.find(o => o.id === state.activeCustomObjectId);
  if (!item) return;

  let specText = '';
  let customTitle = '';

  if (state.mode === 'photo') {
    customTitle = `${item.title} (Photo Edition)`;
    specText = `Memory Photo • "${state.photoCaption}"`;
  } else if (state.mode === 'quote') {
    customTitle = `${item.title} (Mantra Edition)`;
    specText = `Laser Quote • "${state.quoteText.substring(0, 24)}..."`;
  } else {
    customTitle = `${item.title} (${state.studentName} Edition)`;
    specText = `Laser Monogram • ${state.studentName} (${state.campusName})`;
  }

  const customCartItem = {
    id: `${item.id}-custom-${Date.now()}`,
    baseId: item.id,
    num: item.num,
    title: customTitle,
    specs: specText,
    price: item.price,
    visualKey: item.visualKey,
    isCustomized: true,
    customSnapshot: { ...state },
    qty: 1
  };

  addToCartArray(customCartItem);
  closeCustomizerModal();
  openBagDrawer();
  triggerToast(`Added custom edition of "${item.title}" to your bag!`);
};

// ==========================================
// 10. MODAL CONTROLS & PHOTO/QUOTE LISTENERS
// ==========================================
function initModalListeners() {
  // Mode Tabs inside modal
  const modeButtons = document.querySelectorAll('#modalModeTabs .co-mode-btn');
  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      modeButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const selectedMode = btn.getAttribute('data-mode');
      state.mode = selectedMode;

      // Toggle Panels
      document.getElementById('modalPanelIdentity')?.classList.toggle('active', selectedMode === 'identity');
      document.getElementById('modalPanelPhoto')?.classList.toggle('active', selectedMode === 'photo');
      document.getElementById('modalPanelQuote')?.classList.toggle('active', selectedMode === 'quote');

      updateModalCanvasVisual();
      // Also update main showcase cards in customized state
      renderShowcaseFeed();
    });
  });

  // Name & Campus Inputs
  const nameInput = document.getElementById('modalStudentName');
  const campusInput = document.getElementById('modalCampusName');

  if (nameInput) {
    nameInput.addEventListener('input', (e) => {
      state.studentName = e.target.value.trim() || 'Riya Sharma';
      updateModalCanvasVisual();
      renderShowcaseFeed();
    });
  }

  if (campusInput) {
    campusInput.addEventListener('input', (e) => {
      state.campusName = e.target.value.trim() || 'IIT Bombay';
      updateModalCanvasVisual();
      renderShowcaseFeed();
    });
  }

  // Photo File Upload in Modal
  const photoInput = document.getElementById('modalPhotoFileInput');
  if (photoInput) {
    photoInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (loadEvent) => {
        state.photoUrl = loadEvent.target.result;
        const activeImg = document.getElementById('modalActivePhotoImg');
        if (activeImg) activeImg.src = state.photoUrl;

        const btnText = document.getElementById('modalUploadPhotoBtnText');
        if (btnText) btnText.textContent = `Photo: ${file.name.substring(0, 16)}...`;

        document.querySelectorAll('#modalPanelPhoto .preset-thumb-btn').forEach(b => b.classList.remove('active'));

        updateModalCanvasVisual();
        renderShowcaseFeed();
        triggerToast('Photo applied to live preview!');
      };
      reader.readAsDataURL(file);
    });
  }

  // Caption Input
  const captionInput = document.getElementById('modalPhotoCaptionInput');
  if (captionInput) {
    captionInput.addEventListener('input', (e) => {
      state.photoCaption = e.target.value.trim() || 'Custom Photo Edition';
      updateModalCanvasVisual();
      renderShowcaseFeed();
    });
  }

  // Quote Inputs
  const quoteInput = document.getElementById('modalQuoteInput');
  if (quoteInput) {
    quoteInput.addEventListener('input', (e) => {
      state.quoteText = e.target.value.trim() || 'Focus on what matters';
      updateModalCanvasVisual();
      renderShowcaseFeed();
    });
  }

  const quoteAuthor = document.getElementById('modalQuoteAuthorInput');
  if (quoteAuthor) {
    quoteAuthor.addEventListener('input', (e) => {
      state.quoteAuthor = e.target.value.trim() || 'RS';
      updateModalCanvasVisual();
      renderShowcaseFeed();
    });
  }
}

window.selectModalPhotoPreset = function(presetKey) {
  const preset = PHOTO_PRESETS[presetKey];
  if (!preset) return;

  state.photoUrl = preset.getUrl();
  state.photoCaption = preset.caption;

  const captionInput = document.getElementById('modalPhotoCaptionInput');
  if (captionInput) captionInput.value = preset.caption;

  const activeImg = document.getElementById('modalActivePhotoImg');
  if (activeImg) activeImg.src = state.photoUrl;

  const btnText = document.getElementById('modalUploadPhotoBtnText');
  if (btnText) btnText.textContent = 'Upload Photo (Partner, Friends, Pet)';

  document.querySelectorAll('#modalPanelPhoto .preset-thumb-btn').forEach(b => {
    const isThis = b.getAttribute('onclick')?.includes(presetKey);
    b.classList.toggle('active', !!isThis);
  });

  updateModalCanvasVisual();
  renderShowcaseFeed();
  triggerToast(`Applied ${presetKey.toUpperCase()} memory preset`);
};

// ==========================================
// 11. GENERAL LISTENERS & BACKDROPS
// ==========================================
function initEventListeners() {
  // Category Tabs Filter (Fits single screen, no horizontal scroll)
  const catTabs = document.querySelectorAll('.cat-tab-btn');
  catTabs.forEach(item => {
    item.addEventListener('click', () => {
      catTabs.forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      state.activeCategory = item.getAttribute('data-category');
      renderShowcaseFeed();
    });
  });

  // Bag Trigger
  const openBagBtn = document.getElementById('openBagBtn');
  if (openBagBtn) openBagBtn.addEventListener('click', openBagDrawer);

  // Backdrops
  setupBackdrop('customizerBackdrop', closeCustomizerModal);
  setupBackdrop('bagBackdrop', closeBagDrawer);
  setupBackdrop('checkoutBackdrop', closeCheckoutDrawer);
  setupBackdrop('successBackdrop', closeSuccessDrawer);
}

function setupBackdrop(id, fn) {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('click', (e) => {
      if (e.target === el) fn();
    });
  }
}

function closeCustomizerModal() {
  const backdrop = document.getElementById('customizerBackdrop');
  if (backdrop) backdrop.classList.remove('open');
}

// ==========================================
// 12. CART / BAG CONTROLLER
// ==========================================
function addToCartArray(item) {
  const existing = state.cart.find(c => c.id === item.id);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push(item);
  }
  refreshCartUI();
}

function updateQty(id, delta) {
  const item = state.cart.find(c => c.id === id);
  if (!item) return;

  item.qty += delta;
  if (item.qty <= 0) {
    state.cart = state.cart.filter(c => c.id !== id);
  }
  refreshCartUI();
}

function refreshCartUI() {
  const count = state.cart.reduce((sum, i) => sum + i.qty, 0);
  const subtotal = state.cart.reduce((sum, i) => sum + (i.price * i.qty), 0);

  const isFreeShip = subtotal >= FREE_SHIPPING_FLOOR || subtotal === 0;
  const shippingCost = (subtotal === 0 || isFreeShip) ? 0 : 49;
  const grandTotal = subtotal + shippingCost;

  // Header bag counter
  const headerCount = document.getElementById('bagCountPill');
  if (headerCount) headerCount.textContent = count;

  // Floating persistent pill
  const pill = document.getElementById('floatingBagPill');
  const pillSummary = document.getElementById('pillSummaryText');
  const pillTotal = document.getElementById('pillTotalText');

  if (pill) {
    if (count > 0) {
      pill.classList.add('visible');
      if (pillSummary) pillSummary.textContent = `${count} Object${count === 1 ? '' : 's'}`;
      if (pillTotal) pillTotal.textContent = `₹${grandTotal}`;
    } else {
      pill.classList.remove('visible');
    }
  }

  // Shipping progress banner
  const progressText = document.getElementById('shippingProgressText');
  const progressValue = document.getElementById('shippingStatusValue');
  const progressFill = document.getElementById('shippingProgressFill');

  if (progressText && progressValue && progressFill) {
    if (subtotal === 0) {
      progressText.textContent = `Free hostel shipping on orders above ₹${FREE_SHIPPING_FLOOR}`;
      progressValue.textContent = '₹0';
      progressFill.style.width = '0%';
    } else if (subtotal >= FREE_SHIPPING_FLOOR) {
      progressText.innerHTML = `<strong>Free Direct Hostel Shipping Unlocked</strong>`;
      progressValue.textContent = 'UNLOCKED';
      progressFill.style.width = '100%';
    } else {
      const remaining = FREE_SHIPPING_FLOOR - subtotal;
      const pct = Math.min(100, Math.round((subtotal / FREE_SHIPPING_FLOOR) * 100));
      progressText.textContent = `Add ₹${remaining} more for free hostel shipping`;
      progressValue.textContent = `${pct}%`;
      progressFill.style.width = `${pct}%`;
    }
  }

  // Bag List
  const list = document.getElementById('bagItemsList');
  if (list) {
    if (state.cart.length === 0) {
      list.innerHTML = `
        <div class="bag-empty-notice">
          <p style="font-family: var(--font-mono); font-size: 0.8rem; margin-bottom: 4px;">YOUR BAG IS EMPTY</p>
          <span style="font-size: 0.74rem;">Select products to add them to your bag.</span>
        </div>
      `;
    } else {
      list.innerHTML = state.cart.map(item => `
        <div class="bag-item-card">
          <div class="bag-thumb-box">
            ${getProductVisual(item.visualKey, item.isCustomized, item.customSnapshot)}
          </div>
          <div class="bag-item-meta">
            <h4 class="bag-item-title">${item.title}</h4>
            <div class="bag-item-code">${item.specs}</div>
            <div class="bag-item-bottom">
              <span class="bag-item-price">₹${item.price * item.qty}</span>
              <div class="bag-stepper">
                <button class="stepper-btn" onclick="updateQty('${item.id}', -1)">−</button>
                <span class="stepper-val">${item.qty}</span>
                <button class="stepper-btn" onclick="updateQty('${item.id}', 1)">+</button>
              </div>
            </div>
          </div>
        </div>
      `).join('');
    }
  }

  // Sheet Subtotals
  const subtotalElem = document.getElementById('bagSubtotalValue');
  const shippingElem = document.getElementById('bagShippingValue');
  const totalElem = document.getElementById('bagTotalValue');
  const checkoutPayable = document.getElementById('checkoutPayableText');

  if (subtotalElem) subtotalElem.textContent = `₹${subtotal}`;
  if (shippingElem) shippingElem.textContent = shippingCost === 0 ? 'FREE' : `₹${shippingCost}`;
  if (totalElem) totalElem.textContent = `₹${grandTotal}`;
  if (checkoutPayable) checkoutPayable.textContent = `₹${grandTotal}`;
}

function openBagDrawer() {
  const backdrop = document.getElementById('bagBackdrop');
  if (backdrop) backdrop.classList.add('open');
}

function closeBagDrawer() {
  const backdrop = document.getElementById('bagBackdrop');
  if (backdrop) backdrop.classList.remove('open');
}

// ==========================================
// 13. CHECKOUT CONTROLLER
// ==========================================
function openCheckoutDrawer() {
  if (state.cart.length === 0) {
    triggerToast('Your bag is empty.');
    return;
  }
  closeBagDrawer();

  const nameInput = document.getElementById('inpName');
  const campusInput = document.getElementById('inpCampus');
  if (nameInput) nameInput.value = state.studentName;
  if (campusInput) campusInput.value = state.campusName;

  const backdrop = document.getElementById('checkoutBackdrop');
  if (backdrop) backdrop.classList.add('open');
}

function closeCheckoutDrawer() {
  const backdrop = document.getElementById('checkoutBackdrop');
  if (backdrop) backdrop.classList.remove('open');
}

function handleConfirmOrder(event) {
  event.preventDefault();

  const name = document.getElementById('inpName').value.trim();
  const phone = document.getElementById('inpPhone').value.trim();
  const hostel = document.getElementById('inpHostel').value.trim();
  const campus = document.getElementById('inpCampus').value.trim();

  closeCheckoutDrawer();

  const randomCode = 'PG-' + Math.floor(1000 + Math.random() * 9000);
  const receiptCode = document.getElementById('receiptCode');
  const receiptStudent = document.getElementById('receiptStudentEdition');
  const receiptDest = document.getElementById('receiptDest');
  const successDesc = document.getElementById('successDesc');

  if (receiptCode) receiptCode.textContent = randomCode;
  if (receiptStudent) receiptStudent.textContent = `${name} Edition`;
  if (receiptDest) receiptDest.textContent = `${hostel}, ${campus}`;
  if (successDesc) {
    successDesc.innerHTML = `Thank you <strong>${name}</strong>. Your custom-crafted edition (<strong>#${randomCode}</strong>) has been routed to dispatch. Tracking dispatched to WhatsApp <strong>${phone}</strong>.`;
  }

  const successBackdrop = document.getElementById('successBackdrop');
  if (successBackdrop) successBackdrop.classList.add('open');

  state.cart = [];
  refreshCartUI();
}

function closeSuccessDrawer() {
  const backdrop = document.getElementById('successBackdrop');
  if (backdrop) backdrop.classList.remove('open');
}

// ==========================================
// 14. TOAST NOTIFICATIONS
// ==========================================
function triggerToast(message) {
  const hub = document.getElementById('toastHub');
  if (!hub) return;

  const pill = document.createElement('div');
  pill.className = 'toast-pill';
  pill.innerHTML = `
    <span>${message}</span>
    <span style="font-family: var(--font-mono); font-size: 0.7rem; color: #a3e635;">OK</span>
  `;

  hub.appendChild(pill);

  setTimeout(() => {
    pill.style.opacity = '0';
    pill.style.transform = 'translateY(10px)';
    pill.style.transition = 'all 0.25s ease';
    setTimeout(() => pill.remove(), 250);
  }, 2200);
}
