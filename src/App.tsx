import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import {
  ArrowLeft, ArrowRight, BookOpen, BookOpenCheck, Brain, Check, ChevronRight, CircleHelp, ClipboardCheck, Clock3, GraduationCap,
  Home, Library, Menu, Microscope, Palette,
  CreditCard, Download, Facebook, FileText, Instagram, Lock, LogIn, LogOut, MessageCircle, Phone, PlayCircle, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Star, Stethoscope, TrendingUp, UserRound, X,
} from 'lucide-react'
import { anatomateLectures, anatomateYears, getLectureBySlug } from './data/anatomate'
import { getStudyResources, type StudyResource } from './data/anatomate/studyResources'
import { isLectureAvailable } from './data/anatomate/availability'
import { getVivaDeck } from './viva/content'
import './viva/viva.css'
import NursingPage, { NursingLecturePage } from './nursing/NursingPage'
import AuthPage from './auth/AuthPage'
import ProfilePage from './auth/ProfilePage'
import ResetPasswordPage from './auth/ResetPasswordPage'
import LegalPage from './components/LegalPage'
import { useAdmin } from './hooks/useAdmin'
import { useAuth } from './auth/AuthContext'
import { useProgress, type LectureProgressState as ProgressState } from './hooks/useProgress'
import { useEntitlements } from './hooks/useEntitlements'
import { useLectureSettings, type LectureSetting } from './hooks/useLectureSettings'
import { useLectureDocumentVariants } from './hooks/useLectureDocumentVariants'
import { usePricingRules } from './hooks/usePricingRules'
import { useAssetReadiness } from './hooks/useAssetReadiness'
import { useStudentYear } from './hooks/useStudentYear'
import { supabase } from './lib/supabase'
import { publicAssetUrl } from './lib/publicAssetUrl'
import { LangProvider, useLang, useTr, type Lang } from './i18n'
import { useMCQBank } from './mcq/useMCQBank'
import ProgressPage from './progress/ProgressPage'
import ManualPaymentPage from './payments/ManualPaymentPage'
import PricingPage from './payments/PricingPage'
import AskAnatoMatePage from './chat/AskAnatoMatePage'

type Theme = 'blue' | 'teal' | 'violet' | 'forest'

type LecturePrice = 0 | 30 | 40 | 50

// After a deploy the old chunk files are gone, so a tab opened before it can fail to load a lazy page.
// Reload once to pick up the new build instead of showing the error screen.
function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => load().catch((error) => {
    const key = 'kifaro-chunk-reload'
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1')
      window.location.reload()
      return new Promise<{ default: T }>(() => undefined)
    }
    throw error
  }).then((module) => {
    sessionStorage.removeItem('kifaro-chunk-reload')
    return module
  }))
}

// Heavy pages (PDF rendering, admin tools) load on demand to keep the first load small.
const AdminPage = lazyPage(() => import('./admin/AdminPage'))
const DatashowViewer = lazyPage(() => import('./components/DatashowViewer'))
const ProtectedVideoPlayer = lazyPage(() => import('./components/ProtectedVideoPlayer'))
const VivaPage = lazyPage(() => import('./viva/VivaPage'))
const FlashcardsPage = lazyPage(() => import('./flashcards/FlashcardsPage'))
const ReviewPage = lazyPage(() => import('./review/ReviewPage'))

const MCQBankPage = lazyPage(() => import('./mcq/MCQBankPage').then(m => ({ default: m.MCQBankPage })))
const MCQModulePage = lazyPage(() => import('./mcq/MCQBankPage').then(m => ({ default: m.MCQModulePage })))
const MCQLecturePage = lazyPage(() => import('./mcq/MCQBankPage').then(m => ({ default: m.MCQLecturePage })))
const AssessmentCenterPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.AssessmentCenterPage })))
const AssessmentItemPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.AssessmentItemPage })))
const CasesPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.CasesPage })))
const OSCEPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.OSCEPage })))
const SpottersPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.SpottersPage })))
const VivaBankPage = lazyPage(() => import('./assessment/AssessmentCenter').then(m => ({ default: m.VivaBankPage })))

const CURRENT_APP_VERSION = import.meta.env.VITE_APP_VERSION || '1.0.0'
// Set VITE_PAYMOB_TEST_MODE=true in the build env while Paymob runs against its sandbox.
const PAYMOB_TEST_MODE = import.meta.env.VITE_PAYMOB_TEST_MODE === 'true'
const LATEST_RELEASE_API = 'https://api.github.com/repos/kirofares/Kifaro/releases/latest'
const FALLBACK_APK_URL = 'https://github.com/kirofares/Kifaro/releases/download/v1.0.4/AnatoMate.apk'
const FALLBACK_RELEASE_PAGE = 'https://github.com/kirofares/Kifaro/releases/latest'

function compareVersions(a: string, b: string) {
  const pa = a.replace(/^v/i, '').split('.').map((part) => Number(part) || 0)
  const pb = b.replace(/^v/i, '').split('.').map((part) => Number(part) || 0)
  const max = Math.max(pa.length, pb.length)
  for (let i = 0; i < max; i += 1) {
    const av = pa[i] || 0
    const bv = pb[i] || 0
    if (av !== bv) return av > bv ? 1 : -1
  }
  return 0
}

function getLecturePrice(lecture: { status: string; duration: number; system: string }, setting?: LectureSetting): LecturePrice {
  if (setting?.access_mode === 'free' || lecture.status === 'free' && setting?.access_mode !== 'paid') return 0
  if (setting?.price_egp === 30 || setting?.price_egp === 40 || setting?.price_egp === 50) return setting.price_egp

  const premiumSystems = new Set([
    'Neuroanatomy',
    'Brainstem',
    'Clinical Anatomy',
    'Gastrointestinal Anatomy',
    'Head & Neck Anatomy',
  ])

  // Public AnatoMate lecture pricing: 30–50 EGP for video.
  if (lecture.duration >= 55 || premiumSystems.has(lecture.system)) return 50
  if (lecture.duration >= 45) return 40
  return 30
}


function applyLectureSetting<T extends { id: string; title: string; description: string; status: string; videoUrl?: string; pdfUrl?: string; slidesUrl?: string }>(lecture: T, setting?: LectureSetting) {
  if (!setting) return lecture
  return {
    ...lecture,
    title: setting.title_override || lecture.title,
    description: setting.description_override || lecture.description,
    status: setting.access_mode === 'free' ? 'free' : setting.access_mode === 'paid' ? 'purchased' : lecture.status,
  }
}

const copy = {
  en: {
    overview: 'Overview', curriculum: 'Curriculum', anatomate: 'AnatoMate',
    topics: 'Topics', mcq: 'MCQ Bank', flashcards: 'Flashcards', review: 'Review', cases: 'Cases', assessments: 'Assessments', progressPage: 'Progress', studio: 'KIFARO Studio', library: 'My Library',
    preferences: 'Preferences', search: 'Search lectures, modules, or systems',
    morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', nameSep: ', ',
    subtitle: 'Continue your medical journey with one focused step at a time.',
    continue: 'Continue Learning', open: 'Open AnatoMate', browse: 'Browse your pathways',
    pickUp: 'Pick up where you left off', startHere: 'Start your first lecture',
    resume: 'Continue', start: 'Start',
    yourYears: 'Your progress by year', year: 'Year', complete: 'Complete', inProgress: 'In progress', notStarted: 'Not started',
    downloadAndroid: 'Download Android App',
    min: 'min', lecture: 'Lecture',
    activeNow: 'In progress', noneActive: 'No lectures in progress yet.',
    favorites: 'Favorites', noFavorites: 'Save lectures to find them here.',
    overall: 'Overall progress', completedOf: 'lectures completed',
    profile: 'My Profile', admin: 'Admin Dashboard', signOut: 'Sign out', logIn: 'Log in', demo: 'Demo mode',
    homeLabel: 'KIFARO home', openMenu: 'Open menu', closeMenu: 'Close menu', openProfile: 'Open profile',
    privacy: 'Privacy', terms: 'Terms', refunds: 'Refunds',
    mark: 'Mark as complete', fav: 'Add to favorites', unfav: 'Remove favorite',
    theme: 'Theme color', language: 'Language', saved: 'Saved to favorites',
    removed: 'Removed from favorites', done: 'Lesson completed',
    anatomyTitle: 'Learn anatomy as a living system.',
    anatomyBody: 'Visual, clinically connected anatomy designed for real understanding — not memorization alone.',
  },
  ar: {
    overview: 'الرئيسية', curriculum: 'المنهج', anatomate: 'AnatoMate',
    topics: 'الموضوعات', mcq: 'بنك MCQ', flashcards: 'البطاقات', review: 'المراجعة', cases: 'الحالات', assessments: 'التقييمات', progressPage: 'التقدم', studio: 'KIFARO Studio', library: 'مكتبتي',
    preferences: 'التفضيلات', search: 'ابحث في المحاضرات أو الموديولات أو الأجهزة',
    morning: 'صباح الخير', afternoon: 'مساء الخير', evening: 'مساء الخير', nameSep: '، ',
    subtitle: 'كمّل رحلتك الطبية بخطوة مركزة كل مرة.',
    continue: 'متابعة التعلم', open: 'افتح AnatoMate', browse: 'استعرض مساراتك',
    pickUp: 'كمّل من حيث توقفت', startHere: 'ابدأ أول محاضرة',
    resume: 'متابعة', start: 'ابدأ',
    yourYears: 'تقدمك حسب السنة', year: 'السنة', complete: 'مكتمل', inProgress: 'جارٍ', notStarted: 'لم يبدأ',
    downloadAndroid: 'حمّل تطبيق أندرويد',
    min: 'دقيقة', lecture: 'محاضرة',
    activeNow: 'قيد الدراسة', noneActive: 'لا توجد محاضرات قيد الدراسة بعد.',
    favorites: 'المفضلة', noFavorites: 'احفظ المحاضرات لتجدها هنا.',
    overall: 'التقدم الكلي', completedOf: 'محاضرة مكتملة',
    profile: 'ملفي الشخصي', admin: 'لوحة الإدارة', signOut: 'تسجيل الخروج', logIn: 'تسجيل الدخول', demo: 'وضع تجريبي',
    homeLabel: 'الصفحة الرئيسية لكيفارو', openMenu: 'فتح القائمة', closeMenu: 'إغلاق القائمة', openProfile: 'فتح الملف الشخصي',
    privacy: 'الخصوصية', terms: 'الشروط', refunds: 'الاسترداد',
    mark: 'تحديد كمكتمل', fav: 'أضف للمفضلة', unfav: 'إزالة من المفضلة',
    theme: 'لون الواجهة', language: 'اللغة', saved: 'تمت الإضافة للمفضلة',
    removed: 'تمت الإزالة من المفضلة', done: 'تم إكمال المحاضرة',
    anatomyTitle: 'تعلّم التشريح كنظام حي مترابط.',
    anatomyBody: 'تشريح بصري مرتبط سريريًا، مصمم للفهم الحقيقي وليس للحفظ فقط.',
  },
}

const isNativeApp = Capacitor.isNativePlatform()
const isAndroidApp = isNativeApp && Capacitor.getPlatform() === 'android'
const isIOSDevice = typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
// The APK download only makes sense for web visitors on non-iOS devices.
const showAndroidDownload = !isNativeApp && !isIOSDevice

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? JSON.parse(saved) : initial
    } catch {
      return initial
    }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue] as const
}

// Five top-level areas. Each existing route belongs to one area, so old links keep working;
// hub pages show a tab strip for the routes inside their area.
type NavSection = {
  key: string
  to: string
  label: [string, string]
  icon: typeof Home
  match: (path: string) => boolean
  tabs?: { to: string; label: [string, string] }[]
}

const PRACTICE_ROUTES = ['/assessments', '/mcq', '/cases', '/osce', '/spotters', '/viva-bank', '/flashcards', '/studio']

const NAV_SECTIONS: NavSection[] = [
  { key: 'home', to: '/', label: ['Home', 'الرئيسية'], icon: Home, match: (path) => path === '/' },
  {
    key: 'learn', to: '/anatomate', label: ['Learn', 'تعلّم'], icon: GraduationCap,
    match: (path) => path.startsWith('/anatomate') || path.startsWith('/nursing') || path === '/curriculum' || path === '/topics',
    tabs: [
      { to: '/anatomate', label: ['By year', 'حسب السنة'] },
      { to: '/curriculum', label: ['All lectures', 'كل المحاضرات'] },
      { to: '/topics', label: ['Topics', 'الموضوعات'] },
    ],
  },
  {
    key: 'practice', to: '/assessments', label: ['Practice', 'تدرّب'], icon: ClipboardCheck,
    match: (path) => PRACTICE_ROUTES.some((route) => path === route || path.startsWith(route + '/')),
    tabs: [
      { to: '/assessments', label: ['Overview', 'نظرة عامة'] },
      { to: '/mcq', label: ['MCQ', 'MCQ'] },
      { to: '/cases', label: ['Cases', 'الحالات'] },
      { to: '/osce', label: ['OSCE', 'OSCE'] },
      { to: '/spotters', label: ['Spotters', 'السبوتر'] },
      { to: '/viva-bank', label: ['Viva', 'الفايفا'] },
      { to: '/flashcards', label: ['Flashcards', 'البطاقات'] },
    ],
  },
  {
    key: 'ask', to: '/ask', label: ['Ask', 'اسأل'], icon: MessageCircle,
    match: (path) => path === '/ask',
  },
  {
    key: 'progress', to: '/progress', label: ['Progress', 'التقدم'], icon: TrendingUp,
    match: (path) => path === '/progress' || path === '/review',
    tabs: [
      { to: '/progress', label: ['Progress', 'التقدم'] },
      { to: '/review', label: ['Review queue', 'قائمة المراجعة'] },
    ],
  },
  { key: 'library', to: '/library', label: ['Library', 'مكتبتي'], icon: Library, match: (path) => path === '/library' },
]

// Full-screen protected viewers need the whole phone screen, so they hide the bottom tab bar.
const IMMERSIVE_ROUTE = /^\/anatomate\/lecture\/[^/]+\/(datashow|pdf|video|viva)$/

export default function App() {
  const [lang, setLang] = useStored<Lang>('kifaro-lang', 'en')
  const [theme, setTheme] = useStored<Theme>('kifaro-theme', 'blue')
  const { progress, update } = useProgress()
  const { settings: lectureSettings } = useLectureSettings()
  const { user, configured, signOut } = useAuth()
  const { year: studentYear, faculty: studentFaculty } = useStudentYear()
  const { isAdmin } = useAdmin(user?.id)
  const isNursingStudent = Boolean(user && studentFaculty === 'Nursing' && !isAdmin)
  const [profileName, setProfileName] = useState('')
  const [query, setQuery] = useState('')
  const [prefs, setPrefs] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [toast, setToast] = useState('')
  const [showOpeningSplash, setShowOpeningSplash] = useState(isNativeApp)
  const [latestVersion, setLatestVersion] = useState<string | null>(null)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [latestApkUrl, setLatestApkUrl] = useState(FALLBACK_APK_URL)
  const [latestReleasePage, setLatestReleasePage] = useState(FALLBACK_RELEASE_PAGE)
  const t = copy[lang]
  const nav = useNavigate()
  const location = useLocation()
  const showContactChannels = location.pathname === '/' || location.pathname === '/profile'
  const protectedScreenRoute = /^\/(anatomate\/lecture|mcq|cases|osce|spotters|viva-bank|assessments|flashcards)(\/|$)/.test(location.pathname)
  const showSecurityWatermark = Boolean(user && !isAdmin && protectedScreenRoute)
  const metadataName = (user?.user_metadata?.full_name as string | undefined)?.trim() || ''
  const studentName = (profileName || metadataName).split(' ')[0] || ''

  useEffect(() => {
    if (!user || !supabase) {
      setProfileName('')
      return
    }

    let active = true
    supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setProfileName((data?.full_name as string | undefined)?.trim() || '')
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.body.dataset.theme = theme
  }, [lang, theme])

  useEffect(() => {
    if (!showOpeningSplash) return
    const timer = window.setTimeout(() => setShowOpeningSplash(false), 1400)
    return () => window.clearTimeout(timer)
  }, [showOpeningSplash])

  async function checkForUpdate(manual = false) {
    if (!isAndroidApp) {
      if (manual) flash(lang === 'ar' ? 'نسخة الويب محدثة تلقائيًا.' : 'The web version updates automatically.')
      return
    }

    setCheckingUpdate(true)
    try {
      const response = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } })
      if (!response.ok) throw new Error('Release check failed')
      const release = await response.json()
      const latest = String(release?.tag_name || '').replace(/^v/i, '')
      if (!latest) throw new Error('No release version')
      setLatestVersion(latest)
      const available = compareVersions(latest, CURRENT_APP_VERSION) > 0
      setUpdateAvailable(available)
      if (manual) {
        flash(available
          ? (lang === 'ar' ? `يتوفر تحديث AnatoMate ${latest}.` : `AnatoMate ${latest} is available.`)
          : (lang === 'ar' ? 'أنت تستخدم أحدث إصدار.' : 'You are using the latest version.'))
      }
    } catch {
      if (manual) flash(lang === 'ar' ? 'تعذر فحص التحديث الآن.' : 'Could not check for updates right now.')
    } finally {
      setCheckingUpdate(false)
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } })
        if (!response.ok) return
        const release = await response.json()
        const apkAsset = Array.isArray(release?.assets)
          ? release.assets.find((asset: any) => asset?.name === 'AnatoMate.apk')
          : null
        if (apkAsset?.browser_download_url) setLatestApkUrl(String(apkAsset.browser_download_url))
        if (release?.html_url) setLatestReleasePage(String(release.html_url))
      } catch {
        // Keep the pinned fallback URL if GitHub's release API is temporarily unavailable.
      }
    })()
    if (isAndroidApp) void checkForUpdate(false)
  }, [])

  const { byLecture: lectureReadiness } = useAssetReadiness()
  const lectures = useMemo(
    () => anatomateLectures
      .filter((lecture) => !isNursingStudent && (isAdmin || !user || (studentYear != null && lecture.year === studentYear)))
      .filter((lecture) => lectureSettings.get(lecture.id)?.published ?? true)
      .map((lecture) => ({
        ...applyLectureSetting(lecture, lectureSettings.get(lecture.id)),
        ...(progress[lecture.id] || { progress: 0 }),
        available: isLectureAvailable(lecture, lectureReadiness.get(lecture.id)),
      })),
    [progress, lectureSettings, isAdmin, user, studentYear, isNursingStudent, lectureReadiness],
  )

  const filtered = useMemo(
    () => lectures.filter((lecture) =>
      (lecture.title + lecture.module + lecture.system).toLowerCase().includes(query.toLowerCase())
    ),
    [lectures, query],
  )

  const flash = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 1800)
  }

  const pick = (label: [string, string]) => label[lang === 'ar' ? 1 : 0]
  // Nursing belongs to Learn, not an extra top-level navigation item.
  // For Nursing students, Learn opens their own curriculum directly.
  const navigationSections = isNursingStudent
    ? NAV_SECTIONS.filter((section) => ['home', 'learn', 'ask'].includes(section.key))
      .map((section) => section.key === 'learn' ? { ...section, to: '/nursing' } : section)
    : NAV_SECTIONS
  const bottomSections = navigationSections
  const activeSection = navigationSections.find((section) => section.match(location.pathname))
  const medicineOnly = (page: ReactNode) => isNursingStudent ? <Navigate to="/nursing" replace /> : page
  const sectionTabs = activeSection?.tabs?.some((tab) => tab.to === location.pathname) ? activeSection.tabs : undefined
  const showBottomTabs = !IMMERSIVE_ROUTE.test(location.pathname)

  if (showOpeningSplash) {
    return (
      <div className="nativebrandedsplash" role="presentation">
        <div className="nativebrandedsplashglow" />
        <img src={publicAssetUrl('/anatomate-logo.svg')} alt="" />
        <h1>AnatoMate</h1>
        <p>by KIFARO</p>
        <span>Anatomy Made Simple</span>
      </div>
    )
  }

  return (
    <LangProvider value={lang}>
    <div className={showBottomTabs ? 'shell hasbottomtabs' : 'shell'}>
      {updateAvailable && (
        <div className="appupdatebar">
          <div>
            <strong>{lang === 'ar' ? `إصدار AnatoMate ${latestVersion} متاح` : `AnatoMate ${latestVersion} is available`}</strong>
            <span>{lang === 'ar' ? `أنت تستخدم الإصدار ${CURRENT_APP_VERSION}.` : `You are using version ${CURRENT_APP_VERSION}.`}</span>
          </div>
          <a href={latestApkUrl} target="_self" rel="noreferrer">
            <Download size={17} /> {lang === 'ar' ? 'حدّث AnatoMate' : 'Update AnatoMate'}
          </a>
        </div>
      )}
      <header className="topbar">
        <button className="icon mobile" onClick={() => setDrawer(true)} aria-label={t.openMenu}><Menu /></button>
        <button className="brand" onClick={() => nav('/')} aria-label={t.homeLabel}>
          <span className="brandmark"><Stethoscope /></span><strong>KIFARO</strong>
        </button>

        <div className="search">
          <Search size={18} />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} aria-label={t.search} />
        </div>

        <div className="actions">
          <button className="prefbtn" onClick={() => setPrefs(true)}><Palette size={18} /><span>{t.preferences}</span></button>
          {user ? (
            <button className="accountbtn" onClick={() => void signOut()}><LogOut size={17} /><span>{t.signOut}</span></button>
          ) : (
            <button className="accountbtn" onClick={() => nav('/login')}><LogIn size={17} /><span>{configured ? t.logIn : t.demo}</span></button>
          )}
          <button className="avatar avatarbtn" onClick={() => nav('/profile')} aria-label={t.openProfile}>
            {studentName ? studentName.slice(0, 2).toUpperCase() : <UserRound size={18} />}
          </button>
        </div>
      </header>

      <aside className={drawer ? 'sidebar open' : 'sidebar'}>
        <div className="mobile sidehead">
          <strong>KIFARO</strong>
          <button className="icon" onClick={() => setDrawer(false)} aria-label={t.closeMenu}><X /></button>
        </div>
        <nav>
          {navigationSections.map(({ key, to, label, icon: Icon }) => (
            <NavLink to={to} key={key} className={activeSection?.key === key ? 'active' : ''} onClick={() => setDrawer(false)}>
              <Icon size={19} /><span>{pick(label)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidefoot">
          <NavLink to="/profile" onClick={() => setDrawer(false)}><UserRound size={19} /><span>{t.profile}</span></NavLink>
          {isAdmin && <NavLink to="/admin" onClick={() => setDrawer(false)}><ShieldCheck size={19} /><span>{t.admin}</span></NavLink>}
          <NavLink to="/preferences" onClick={() => setDrawer(false)}><Settings size={19} /><span>{t.preferences}</span></NavLink>
          {isAndroidApp && (
            <button className="sideaccount appupdatecheck" onClick={() => void checkForUpdate(true)} disabled={checkingUpdate}>
              <RefreshCw size={19} className={checkingUpdate ? 'spin' : ''} />
              <span>{checkingUpdate ? (lang === 'ar' ? 'جارٍ فحص التحديث…' : 'Checking update…') : (lang === 'ar' ? 'فحص تحديث التطبيق' : 'Check for update')}</span>
            </button>
          )}
          {/* The top bar hides account actions on phones, so offer them in the drawer. */}
          {user ? (
            <button className="mobile sideaccount" onClick={() => { setDrawer(false); void signOut() }}><LogOut size={19} /><span>{t.signOut}</span></button>
          ) : (
            <button className="mobile sideaccount" onClick={() => { setDrawer(false); nav('/login') }}><LogIn size={19} /><span>{configured ? t.logIn : t.demo}</span></button>
          )}
        </div>
      </aside>

      {drawer && <div className="backdrop" onClick={() => setDrawer(false)} />}

      {showBottomTabs && (
        <nav className="bottomtabs" aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Main navigation'}>
          {bottomSections.map(({ key, to, label, icon: Icon }) => (
            <NavLink key={key} to={to} className={activeSection?.key === key ? 'active' : ''} aria-current={activeSection?.key === key ? 'page' : undefined}>
              <Icon size={22} /><span>{pick(label)}</span>
            </NavLink>
          ))}
        </nav>
      )}

      <main className="main">
        {sectionTabs && (
          <nav className="sectiontabs" aria-label={pick(activeSection!.label)}>
            {sectionTabs.map((tab) => (
              <NavLink key={tab.to} to={tab.to} end>{pick(tab.label)}</NavLink>
            ))}
          </nav>
        )}
        <GlobalBackButton lang={lang} />
        <Suspense fallback={<div className="page pageloading" role="status">{lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'}</div>}>
        <Routes>
          <Route path="/" element={isNursingStudent ? <NursingPage /> : <Dashboard t={t} lang={lang} lectures={filtered} allLectures={lectures} go={nav} studentName={studentName} latestApkUrl={latestApkUrl} latestReleasePage={latestReleasePage} />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          {/* The admin dashboard is English-only, so keep it left-to-right even in Arabic mode. */}
          <Route path="/admin" element={<div dir="ltr" lang="en"><AdminPage /></div>} />
          <Route path="/nursing" element={<NursingPage />} />
          <Route path="/nursing/lecture/:number" element={<NursingLecturePage />} />
          {/* Keep old shared Nursing year links functional while removing the year hierarchy. */}
          <Route path="/nursing/year/:year" element={<Navigate to="/nursing" replace />} />
          <Route path="/nursing/year/:year/module/:module" element={<Navigate to="/nursing" replace />} />
          <Route path="/curriculum" element={medicineOnly(<Curriculum lectures={filtered} go={nav} />)} />
          <Route path="/anatomate" element={medicineOnly(<AnatoMate t={t} go={nav} />)} />
          <Route path="/anatomate/year/:year/module/:module" element={medicineOnly(<ModulePage progress={progress} update={update} flash={flash} t={t} />)} />
          <Route path="/anatomate/lecture/:slug" element={medicineOnly(<LecturePage progress={progress} update={update} flash={flash} t={t} />)} />
          <Route path="/anatomate/lecture/:slug/viva" element={medicineOnly(<VivaPage />)} />
          <Route path="/anatomate/lecture/:slug/datashow" element={medicineOnly(<DatashowViewer mode="datashow" />)} />
          <Route path="/anatomate/lecture/:slug/pdf" element={medicineOnly(<DatashowViewer mode="pdf" />)} />
          <Route path="/anatomate/lecture/:slug/video" element={medicineOnly(<ProtectedVideoPlayer />)} />
          <Route path="/checkout/:slug" element={medicineOnly(<CheckoutPage />)} />
          <Route path="/manual-payment" element={<ManualPaymentPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/ask" element={<AskAnatoMatePage />} />\n          <Route path="/payment/return" element={<PaymentReturnPage />} />
          <Route path="/privacy" element={<LegalPage kind="privacy" />} />
          <Route path="/terms" element={<LegalPage kind="terms" />} />
          <Route path="/refund" element={<LegalPage kind="refund" />} />
          <Route path="/topics" element={medicineOnly(<Topics lectures={filtered} go={nav} />)} />
          <Route path="/mcq" element={medicineOnly(<MCQBankPage />)} />
          <Route path="/mcq/year/:year/module/:module" element={medicineOnly(<MCQModulePage />)} />
          <Route path="/mcq/lecture/:slug" element={medicineOnly(<MCQLecturePage />)} />
          <Route path="/assessments" element={medicineOnly(<AssessmentCenterPage />)} />
          <Route path="/cases" element={medicineOnly(<CasesPage />)} />
          <Route path="/osce" element={medicineOnly(<OSCEPage />)} />
          <Route path="/spotters" element={medicineOnly(<SpottersPage />)} />
          <Route path="/viva-bank" element={medicineOnly(<VivaBankPage />)} />
          <Route path="/assessments/item/:id" element={medicineOnly(<AssessmentItemPage />)} />
          <Route path="/progress" element={medicineOnly(<ProgressPage />)} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/flashcards" element={medicineOnly(<FlashcardsPage />)} />
          <Route path="/review" element={medicineOnly(<ReviewPage />)} />
          <Route path="/library" element={medicineOnly(<LibraryPage lectures={lectures} update={update} flash={flash} t={t} go={nav} />)} />
          <Route path="/preferences" element={<Prefs lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} t={t} />} />
          <Route path="*" element={<NotFound go={nav} />} />
        </Routes>
        </Suspense>
      </main>

      {showSecurityWatermark && user && (
        <SecurityScreenWatermark
          name={profileName || metadataName || user.email?.split('@')[0] || 'Student'}
          email={user.email || 'student-account'}
          trace={String(user.id || '').slice(0, 8).toUpperCase()}
        />
      )}

      {prefs && (
        <>
          <div className="backdrop prefs" onClick={() => setPrefs(false)} />
          <div className="panel">
            <div className="panelhead">
              <div><small>KIFARO</small><h2>{t.preferences}</h2></div>
              <button className="icon" onClick={() => setPrefs(false)} aria-label="Close preferences"><X /></button>
            </div>
            <Prefs lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} t={t} />
          </div>
        </>
      )}

      {/* The full contact block competes with each page's own call to action, so keep it to Home and Profile. */}
      {showContactChannels && <ContactChannels />}

      <footer className="sitefooter">
        {!showContactChannels && <a href="https://wa.me/201055552867" target="_blank" rel="noreferrer">{lang === 'ar' ? 'تواصل معنا' : 'Contact us'}</a>}
        <button onClick={() => nav('/privacy')}>{t.privacy}</button>
        <button onClick={() => nav('/terms')}>{t.terms}</button>
        <button onClick={() => nav('/refund')}>{t.refunds}</button>
        <span>© 2026 KIFARO · AnatoMate</span>
      </footer>

      {toast && <div className="toast"><Check size={18} />{toast}</div>}
    </div>
    </LangProvider>
  )
}

function SecurityScreenWatermark({ name, email, trace }: { name: string; email: string; trace: string }) {
  const label = `${name} · ${email} · ID ${trace}`
  return (
    <div className="securityscreenwatermark" aria-hidden="true">
      {Array.from({ length: 9 }, (_, index) => (
        <span key={index}><strong>Dr. Kirolus Fares</strong><small>{label}</small></span>
      ))}
    </div>
  )
}

function GlobalBackButton({ lang }: { lang: Lang }) {
  const location = useLocation()
  const nav = useNavigate()
  const hiddenPaths = new Set(['/', '/login', '/reset-password'])
  if (hiddenPaths.has(location.pathname)) return null

  const goBack = () => {
    if (window.history.length > 1) nav(-1)
    else nav('/')
  }

  return (
    <div className="globalbackwrap">
      <button className="globalback" onClick={goBack} aria-label={lang === 'ar' ? 'الرجوع للصفحة السابقة' : 'Back to previous page'}>
        {lang === 'ar' ? <ArrowRight size={18} /> : <ArrowLeft size={18} />}
        <span>{lang === 'ar' ? 'رجوع' : 'Back'}</span>
      </button>
    </div>
  )
}

function DashboardSocialLinks() {
  const links = [
    { name: 'Facebook', href: 'https://www.facebook.com/profile.php?id=61594048447607&mibextid=ZbWKwL', icon: <Facebook size={20} />, className: 'facebook' },
    { name: 'Instagram', href: 'https://www.instagram.com/anatomate130?stkn=MWt0a2dwbGZkeGdobQ==', icon: <Instagram size={20} />, className: 'instagram' },
    { name: 'TikTok', href: 'https://www.tiktok.com/@anatomate130', icon: <span className="tiktokglyph compact">♪</span>, className: 'tiktok' },
    { name: 'WhatsApp', href: 'https://wa.me/201055552867', icon: <MessageCircle size={20} />, className: 'whatsapp' },
    { name: 'Phone', href: 'tel:+201055552867', icon: <Phone size={20} />, className: 'phone' },
  ]

  return (
    <div className="dashsocial" aria-label="AnatoMate contact channels">
      <span className="dashsociallabel">Connect with AnatoMate</span>
      <div className="dashsociallinks">
        {links.map((item) => (
          <a
            key={item.name}
            className={'dashsocialbtn ' + item.className}
            href={item.href}
            target={item.href.startsWith('http') ? '_blank' : undefined}
            rel={item.href.startsWith('http') ? 'noreferrer' : undefined}
            aria-label={item.name}
            title={item.name}
          >
            <span>{item.icon}</span>
            <small>{item.name}</small>
          </a>
        ))}
      </div>
    </div>
  )
}

function ContactChannels() {
  const tr = useTr()
  const channels = [
    {
      name: 'Facebook',
      handle: 'AnatoMate',
      href: 'https://www.facebook.com/profile.php?id=61594048447607&mibextid=ZbWKwL',
      icon: <Facebook size={21} />,
      className: 'facebook',
    },
    {
      name: 'Instagram',
      handle: '@anatomate130',
      href: 'https://www.instagram.com/anatomate130?stkn=MWt0a2dwbGZkeGdobQ==',
      icon: <Instagram size={21} />,
      className: 'instagram',
    },
    {
      name: 'TikTok',
      handle: '@anatomate130',
      href: 'https://www.tiktok.com/@anatomate130',
      icon: <span className="tiktokglyph">♪</span>,
      className: 'tiktok',
    },
    {
      name: 'WhatsApp',
      handle: '+20 10 5555 2867',
      href: 'https://wa.me/201055552867',
      icon: <MessageCircle size={21} />,
      className: 'whatsapp',
    },
    {
      name: tr('Phone', 'الهاتف'),
      handle: '+20 10 5555 2867',
      href: 'tel:+201055552867',
      icon: <Phone size={21} />,
      className: 'phone',
    },
  ]

  return (
    <section className="contactchannels" aria-label={tr('Contact channels', 'قنوات التواصل')}>
      <div className="contactinner">
        <div className="contactintro">
          <span className="contacteyebrow">ANATOMATE BY KIFARO</span>
          <h2>{tr('Stay connected with AnatoMate', 'خليك على تواصل مع AnatoMate')}</h2>
          <p>{tr(
            'Follow new lectures, revision content, announcements and student updates through our official channels.',
            'تابع المحاضرات الجديدة والمراجعات والإعلانات وتحديثات الطلاب من خلال قنواتنا الرسمية.'
          )}</p>
        </div>

        <div className="channelgrid">
          {channels.map((channel) => (
            <a
              key={channel.name}
              className={'channelcard ' + channel.className}
              href={channel.href}
              target={channel.href.startsWith('http') ? '_blank' : undefined}
              rel={channel.href.startsWith('http') ? 'noreferrer' : undefined}
            >
              <span className="channelicon">{channel.icon}</span>
              <span className="channelcopy">
                <small>{channel.name}</small>
                <strong dir="ltr">{channel.handle}</strong>
              </span>
              <ChevronRight size={18} />
            </a>
          ))}
        </div>

        <div className="contactsignature">
          <span>KIFARO</span>
          <small>{tr('Medical education, connected.', 'تعليم طبي متصل بيك.')}</small>
        </div>
      </div>
    </section>
  )
}

function PageHead({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <div className="pagehead">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{body}</p>
      </div>
    </div>
  )
}

function ProductionChip() {
  const tr = useTr()
  return <span className="productionchip">{tr('In production', 'قيد الإنتاج')}</span>
}

function Dashboard({ t, lang, lectures, allLectures, go, studentName, latestApkUrl, latestReleasePage }: { t: any; lang: Lang; lectures: any[]; allLectures: any[]; go: (path: string) => void; studentName: string; latestApkUrl: string; latestReleasePage: string }) {
  const { user } = useAuth()
  const availableLectures = allLectures.filter((lecture) => lecture.available)
  const active = availableLectures.filter((lecture) => lecture.progress > 0 && !lecture.completed)
  const favorites = allLectures.filter((lecture) => lecture.favorite)
  const completedCount = availableLectures.filter((lecture) => lecture.completed).length
  const current = active[0] || availableLectures.find((lecture) => !lecture.completed) || availableLectures[0] || allLectures[0] || anatomateLectures[0]
  const started = (current.progress || 0) > 0
  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? t.morning : hour < 18 ? t.afternoon : t.evening
  const dateLabel = now.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const yearStats = anatomateYears.map((year) => {
    const yearLectures = availableLectures.filter((lecture) => lecture.year === year.year)
    const done = yearLectures.filter((lecture) => lecture.completed).length
    const touched = yearLectures.some((lecture) => lecture.progress > 0)
    const pct = yearLectures.length ? Math.round((done / yearLectures.length) * 100) : 0
    const status = pct === 100 ? t.complete : touched ? t.inProgress : t.notStarted
    return { year: year.year, pct, status }
  })
  const titles = (items: any[]) => items.slice(0, 2).map((lecture) => lecture.title).join(' · ')

  return (
    <div className="page">
      {!user ? (
        <section className="hero">
          <div>
            <span className="pill">ANATOMATE BY KIFARO</span>
            <h1>{t.anatomyTitle}</h1>
            <p>{t.anatomyBody}</p>
            <p>{lang === 'ar'
              ? 'محاضرات منظمة حسب السنة والموديول، وأسئلة MCQ وحالات سريرية وتدريب عملي. ابدأ بالمحاضرة المجانية وشوف الأسعار وعدد الأسئلة قبل الدفع.'
              : 'Anatomy by year and module, with MCQs, clinical cases and practical stations. Start with a free lecture, and check prices and question counts before paying.'}</p>
            <div className="heroactions">
              <button className="lightbtn" type="button" onClick={() => go('/anatomate')}>{lang === 'ar' ? 'ابدأ بمحاضرة مجانية' : 'Explore free lectures'}<ChevronRight size={17} className="dirarrow" /></button>
              <button className="lightbtn" type="button" onClick={() => go('/pricing')}>{lang === 'ar' ? 'الأسعار والمحتوى' : 'Prices and content'}<ChevronRight size={17} className="dirarrow" /></button>
              <button className="lightbtn" type="button" onClick={() => go('/login')}>{lang === 'ar' ? 'إنشاء حساب / دخول' : 'Sign up / Log in'}</button>
              {showAndroidDownload && (
                <div className="downloadappgroup">
                  <a className="lightbtn downloadappbtn" href={latestApkUrl} target="_self" rel="noreferrer"><Download size={17}/>{t.downloadAndroid}</a>
                  <a className="downloadfallback" href={latestReleasePage} target="_blank" rel="noreferrer">
                    {lang === 'ar' ? 'لو التحميل علّق، افتح صفحة الإصدار' : 'If download stalls, open the release page'}
                  </a>
                </div>
              )}
            </div>
          </div>
          <Microscope className="heroicon" />
        </section>
      ) : (
        <PageHead eyebrow={dateLabel} title={studentName ? greeting + t.nameSep + studentName : greeting} body={t.subtitle} />
      )}
      {!user && <DashboardSocialLinks />}
      {user && (
      <div className="dashgrid">
        <div>
          <section className="section">
            <div className="sectiontitle"><div><span>{t.continue}</span><h2>{started ? t.pickUp : t.startHere}</h2></div></div>
            <div className="continuecard">
              <div className="softicon"><Brain /></div>
              <div className="grow">
                <small>{current.module}</small>
                <h3>{current.title}</h3>
                <div className="meta"><span><Clock3 size={14} /><bdi>{current.duration} {t.min}</bdi></span><bdi dir="ltr">{current.progress || 0}%</bdi></div>
                <div className="progress"><i style={{ width: (current.progress || 0) + '%' }} /></div>
              </div>
              <button className="primary" onClick={() => go('/anatomate/lecture/' + current.slug)}>{started ? t.resume : t.start} <ChevronRight size={17} className="dirarrow" /></button>
            </div>
          </section>

          {user && (
          <section className="hero">
            <div>
              <span className="pill">ANATOMATE BY KIFARO</span>
              <h2>{t.anatomyTitle}</h2>
              <p>{t.anatomyBody}</p>
              <div className="heroactions">
                <button className="lightbtn" onClick={() => go('/anatomate')}>{t.open}<ChevronRight size={17} className="dirarrow" /></button>
                <button className="lightbtn" type="button" onClick={() => go('/pricing')}>{lang === 'ar' ? 'الأسعار وعدد الأسئلة' : 'Prices and question counts'}<ChevronRight size={17} className="dirarrow" /></button>
                {showAndroidDownload && (
                  <div className="downloadappgroup">
                    <a className="lightbtn downloadappbtn" href={latestApkUrl} target="_self" rel="noreferrer">
                      <Download size={17} /> {t.downloadAndroid}
                    </a>
                    <a className="downloadfallback" href={latestReleasePage} target="_blank" rel="noreferrer">
                      {lang === 'ar' ? 'لو التحميل علّق، افتح صفحة الإصدار' : 'If download stalls, open the release page'}
                    </a>
                  </div>
                )}
              </div>
            </div>
            <Microscope className="heroicon" />
          </section>
          )}

          <DashboardSocialLinks />

          <section className="section">
            <div className="sectiontitle"><h2>{t.yourYears}</h2></div>
            <div className="pathmap">
              {yearStats.map((item) => (
                <button className="pathcard clickable" key={item.year} onClick={() => go('/anatomate')}>
                  <small><bdi dir="ltr">{item.pct}%</bdi></small><h3>{t.year} {item.year}</h3>
                  <span>{item.status}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="section">
            <div className="sectiontitle"><h2>{t.browse}</h2></div>
            <div className="cards">{lectures.slice(0, 3).map((lecture) => <Course key={lecture.id} l={lecture} go={go} t={t} />)}</div>
          </section>
        </div>

        <aside className="rightcol">
          <Mini icon={<BookOpen />} title={t.activeNow} body={active.length ? titles(active) : t.noneActive} />
          <Mini icon={<Star />} title={t.favorites} body={favorites.length ? titles(favorites) : t.noFavorites} />
          <Mini icon={<Sparkles />} title={t.overall} body={<><bdi dir="ltr">{completedCount} / {availableLectures.length}</bdi> {t.completedOf}</>} />
        </aside>
      </div>
      )}
    </div>
  )
}

function NotFound({ go }: { go: (path: string) => void }) {
  const tr = useTr()
  return (
    <div className="page">
      <PageHead eyebrow="404" title={tr('Page not found', 'الصفحة غير موجودة')} body={tr('This link may be outdated or mistyped.', 'ربما يكون الرابط قديمًا أو مكتوبًا بشكل خاطئ.')} />
      <button className="primary" onClick={() => go('/')}><Home size={17} /> {tr('Back to overview', 'العودة للرئيسية')}</button>
    </div>
  )
}

function Curriculum({ lectures, go }: { lectures: any[]; go: (path: string) => void }) {
  const tr = useTr()
  return (
    <div className="page">
      <PageHead eyebrow={tr('ANATOMATE CURRICULUM', 'منهج ANATOMATE')} title={tr('Curriculum', 'المنهج')} body={tr('Structured by academic year, module and lecture sequence.', 'مرتب حسب السنة الدراسية والموديول وتسلسل المحاضرات.')} />
      <div className="list">
        {lectures.map((lecture) => (
          <button className="lessonrow clickable" key={lecture.id} onClick={() => go('/anatomate/lecture/' + lecture.slug)}>
            <div className="softicon"><GraduationCap /></div>
            <div className="grow">
              <small>{tr('Year', 'السنة')} {lecture.year} · {tr('Lecture', 'محاضرة')} {lecture.sequence}</small>
              <h3>{lecture.title}</h3>
              <p>{lecture.module} · <bdi>{lecture.duration} {tr('min', 'دقيقة')}</bdi>{!lecture.available && <> · <ProductionChip /></>}</p>
              <div className="progress"><i style={{ width: (lecture.progress || 0) + '%' }} /></div>
            </div>
            <ChevronRight className="dirarrow" />
          </button>
        ))}
      </div>
    </div>
  )
}

function AnatoMate({ t, go }: { t: any; go: (path: string) => void }) {
  const tr = useTr()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const visibleYears = isAdmin || !user ? anatomateYears : studentYear ? anatomateYears.filter((item) => item.year === studentYear) : []
  return (
    <div className="page">
      <section className="hero compact">
        <div><span className="pill">ANATOMATE BY KIFARO</span><h2>{t.anatomyTitle}</h2><p>{t.anatomyBody}</p></div>
        <Microscope className="heroicon" />
      </section>

      <div className="yeargrid">
        {visibleYears.map((year) => (
          <section className="yearcard" key={year.year}>
            <div className="yearbadge">{tr('YEAR', 'السنة')} {year.year}</div>
            <h2>{tr('Medical Year', 'السنة الطبية')} {year.year}</h2>
            <p>{tr('Structured anatomy curriculum organized by modules.', 'منهج تشريح منظم حسب الموديولات.')}</p>
            <div className="modulelist">
              {year.modules.map((module) => (
                <button
                  key={module.slug}
                  className="modulecard"
                  onClick={() => go('/anatomate/year/' + year.year + '/module/' + module.slug)}
                >
                  <div>
                    <small>
                      {module.semester === 0 ? tr('Orientation', 'تمهيدي') : tr('Semester', 'الترم') + ' ' + module.semester}
                      {' · '}<bdi>{module.code}</bdi>{' · '}{module.lectures.length} {tr('lectures', 'محاضرات')}
                    </small>
                    <h3>{module.title}</h3>
                    <p>{module.description}</p>
                  </div>
                  <ChevronRight className="dirarrow" />
                </button>
              ))}
            </div>
          </section>
        ))}
        {(!user || isAdmin) && (
          <section className="yearcard">
            <div className="yearbadge">{tr('NURSING', 'التمريض')}</div>
            <h2>{tr('Nursing', 'كلية التمريض')}</h2>
            <p>{tr('A separate anatomy learning pathway for nursing students.', 'مسار مستقل لدراسة التشريح لطلبة كلية التمريض.')}</p>
            <div className="modulelist">
              <button className="modulecard" onClick={() => go('/nursing')}>
                <div>
                  <small>KIFARO · NURSING</small>
                  <h3>{tr('Browse Nursing Lectures', 'عرض محاضرات التمريض')}</h3>
                  <p>{tr('Anatomy course with 23 lectures, all in one place.', 'منهج التشريح في ٢٣ محاضرة، كلها في صفحة واحدة.')}</p>
                </div>
                <ChevronRight className="dirarrow" />
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function ModulePage({ progress, update, flash, t }: { progress: ProgressState; update: any; flash: any; t: any }) {
  const { year, module } = useParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const { entitlements } = useEntitlements(user?.id)
  const { settings: lectureSettings } = useLectureSettings()
  const { byLecture: moduleReadiness } = useAssetReadiness()
  const { offerFor } = usePricingRules()
  const tr = useTr()
  const yearData = anatomateYears.find((item) => String(item.year) === year)
  const moduleData = yearData?.modules.find((item) => item.slug === module)

  if (!yearData || !moduleData) {
    return <div className="page"><PageHead eyebrow="ANATOMATE" title={tr('Module not found', 'الموديول غير موجود')} body={tr('This module is not available.', 'هذا الموديول غير متاح.')} /></div>
  }

  if (user && !isAdmin && studentYear && yearData.year !== studentYear) {
    return <div className="page"><PageHead eyebrow="ANATOMATE" title={tr('Not available for your year', 'غير متاح لسنتك الدراسية')} body={tr('Your account only has access to your registered academic year.', 'حسابك متاح له السنة الدراسية المسجلة فقط.')} /></div>
  }

  const visibleLectures = moduleData.lectures
    .filter((lecture) => lectureSettings.get(lecture.id)?.published ?? true)
    .map((lecture) => applyLectureSetting(lecture, lectureSettings.get(lecture.id)))
  const publishedLectures = visibleLectures.filter((lecture) => isLectureAvailable(lecture, moduleReadiness.get(lecture.id)))
  const completed = publishedLectures.filter((lecture) => progress[lecture.id]?.completed).length
  const pct = publishedLectures.length ? Math.round((completed / publishedLectures.length) * 100) : 0

  return (
    <div className="page">
      <PageHead eyebrow={tr('YEAR', 'السنة') + ' ' + yearData.year} title={moduleData.title} body={moduleData.description} />
      <div className="modulehero">
        <div><small>{tr('MODULE PROGRESS', 'تقدم الموديول')}</small><strong><bdi dir="ltr">{pct}%</bdi></strong></div>
        <div className="progress"><i style={{ width: pct + '%' }} /></div>
        <span>{publishedLectures.length === 0
          ? tr(`${visibleLectures.length} lectures in production`, `${visibleLectures.length} محاضرة قيد الإنتاج`)
          : tr(`${completed} of ${publishedLectures.length} published lectures completed`, `${completed} من ${publishedLectures.length} محاضرات منشورة مكتملة`)}</span>
      </div>

      <div className="list">
        {visibleLectures.map((lecture) => {
          const state = progress[lecture.id] || { progress: 0 }
          return (
            <div className="lessonrow" key={lecture.id}>
              <div className="lectureseq">{lecture.sequence}</div>
              <div className="grow">
                <small>{lecture.system}</small>
                <h3>{lecture.title}</h3>
                <p><bdi>{lecture.duration} {tr('min', 'دقيقة')}</bdi> · {!isLectureAvailable(lecture, moduleReadiness.get(lecture.id)) ? <ProductionChip /> : lecture.status === 'free' ? tr('Free lecture', 'محاضرة مجانية') : entitlements.has(lecture.id) ? tr('Purchased', 'تم الشراء') : <><bdi>{offerFor(lecture.id, getLecturePrice(lecture, lectureSettings.get(lecture.id))).price} {tr('EGP', 'ج.م')}</bdi> · {tr('Locked', 'مقفلة')}</>}</p>
                <div className="progress"><i style={{ width: (state.progress || 0) + '%' }} /></div>
              </div>
              <button
                className="icon star"
                aria-label={tr('Toggle favorite', 'تبديل المفضلة')}
                onClick={() => {
                  update(lecture.id, { favorite: !state.favorite })
                  flash(state.favorite ? t.removed : t.saved)
                }}
              >
                <Star fill={state.favorite ? 'currentColor' : 'none'} />
              </button>
              <button className="secondary" onClick={() => nav('/anatomate/lecture/' + lecture.slug)}>{tr('Open', 'فتح')}</button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function LecturePage({ progress, update, flash, t }: { progress: ProgressState; update: any; flash: any; t: any }) {
  const { slug } = useParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const { entitlementByLecture, refresh: refreshEntitlements, loading: entitlementsLoading } = useEntitlements(user?.id)
  const { settings: lectureSettings } = useLectureSettings()
  const { offerFor } = usePricingRules()
  const { byLecture: assetReadiness } = useAssetReadiness()
  const baseLecture = getLectureBySlug(slug)
  const { variants: documentVariants } = useLectureDocumentVariants(baseLecture?.id)
  const lectureSetting = baseLecture ? lectureSettings.get(baseLecture.id) : undefined
  const lecture = baseLecture && (lectureSetting?.published ?? true) ? applyLectureSetting(baseLecture, lectureSetting) : undefined
  const [tab, setTab] = useState<'learn' | 'clinical' | 'pearls' | 'recall' | 'mcq'>('learn')
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoMessage, setVideoMessage] = useState('')
  const { countsByLecture } = useMCQBank()
  const lang = useLang()
  const tr = useTr()

  if (!lecture) {
    return <div className="page"><PageHead eyebrow="ANATOMATE" title={tr('Lecture not found', 'المحاضرة غير موجودة')} body={tr('This lecture is not available.', 'هذه المحاضرة غير متاحة.')} /></div>
  }

  if (user && !isAdmin && studentYear && lecture.year !== studentYear) {
    return <div className="page"><PageHead eyebrow="ANATOMATE" title={tr('Not available for your year', 'غير متاح لسنتك الدراسية')} body={tr('Your account only has access to your registered academic year.', 'حسابك متاح له السنة الدراسية المسجلة فقط.')} /></div>
  }

  const state = progress[lecture.id] || { progress: 0 }
  const recallResources = getStudyResources(lecture.id, 'recall')
  const mcqResources = getStudyResources(lecture.id, 'mcq')
  const entitlement = entitlementByLecture.get(lecture.id)
  const videoUnlocked = lecture.status === 'free' || Boolean(entitlement?.video_access) || isAdmin
  const datashowUnlocked = lecture.status === 'free' || Boolean(entitlement?.datashow_access) || isAdmin
  const readiness = assetReadiness.get(lecture.id)
  const videoAvailable = Boolean(readiness?.has_video || (lecture.status === 'free' && lecture.videoUrl))
  const datashowAvailable = Boolean(readiness?.has_datashow)
  const lectureAvailable = isLectureAvailable(lecture, readiness)
  const bankCount = countsByLecture.get(lecture.id) || 0
  const bundleAvailable = videoAvailable && datashowAvailable
  const videoBasePrice = getLecturePrice(lecture, lectureSetting)
  const datashowBasePrice = lecture.status === 'free' ? 0 : 30
  const bundleBasePrice = videoBasePrice + datashowBasePrice
  const videoOffer = offerFor(lecture.id, videoBasePrice, 'video')
  const datashowOffer = offerFor(lecture.id, datashowBasePrice, 'datashow')
  const bundleOffer = offerFor(lecture.id, bundleBasePrice, 'bundle')
  const remainingViews = lecture.status === 'free' || entitlement?.view_limit == null
    ? null
    : Math.max(0, entitlement.view_limit - entitlement.views_used)

  const openProtectedAsset = async (assetType: 'video' | 'pdf' | 'pptx') => {
    setVideoMessage('')

    if (!supabase || !user) {
      if (assetType === 'video' && lecture.status === 'free' && lecture.videoUrl) {
        window.open(lecture.videoUrl, '_blank', 'noopener,noreferrer')
        return
      }
      setVideoMessage(tr('Please sign in first.', 'من فضلك سجّل الدخول أولًا.'))
      return
    }

    const popup = window.open('', '_blank')
    if (assetType === 'video') setVideoBusy(true)

    const { data, error } = await supabase.functions.invoke('lecture-asset', {
      body: { lectureId: lecture.id, assetType },
    })

    if (assetType === 'video') setVideoBusy(false)

    if (error || data?.error) {
      popup?.close()
      setVideoMessage(data?.error || error?.message || tr('Could not open protected content.', 'تعذّر فتح المحتوى المحمي.'))
      await refreshEntitlements()
      return
    }

    const url = data?.signedUrl as string | undefined
    if (!url) {
      popup?.close()
      setVideoMessage(tr('This file is not available yet.', 'هذا الملف غير متاح بعد.'))
      return
    }

    if (popup) popup.location.href = url
    else window.location.href = url
    await refreshEntitlements()
  }

  const bankCta = bankCount > 0 ? (
    <div className="contentbox bankcta">
      <div>
        <h2>{tr('Practice this lecture', 'تدرّب على المحاضرة دي')}</h2>
        <p>{tr(`${bankCount} questions from the MCQ bank, with explanations for every option.`, `${bankCount} سؤال من بنك MCQ، مع شرح لكل اختيار.`)}</p>
      </div>
      <button className="primary" onClick={() => nav('/mcq/lecture/' + lecture.slug)}>{tr('Start questions', 'ابدأ الأسئلة')} <ChevronRight size={17} className="dirarrow" /></button>
    </div>
  ) : null

  return (
    <div className="page">
      <div className="lecturehead">
        <div>
          <span className="eyebrow">{tr('YEAR', 'السنة')} {lecture.year} · {tr('LECTURE', 'محاضرة')} {lecture.sequence}</span>
          <h1>{lecture.title}</h1>
          <p>{lecture.module} · <bdi>{lecture.duration} {tr('min', 'دقيقة')}</bdi> · {lecture.system}</p>
        </div>
        <div className="lectureactions">
          <button
            className="secondary"
            onClick={() => {
              update(lecture.id, { favorite: !state.favorite })
              flash(state.favorite ? t.removed : t.saved)
            }}
          >
            <Star size={17} fill={state.favorite ? 'currentColor' : 'none'} />
            {state.favorite ? t.unfav : t.fav}
          </button>
          {lectureAvailable && (
            <button
              className="primary"
              onClick={() => {
                update(lecture.id, { completed: true, progress: 100 })
                flash(t.done)
              }}
            >
              {t.mark}
            </button>
          )}
        </div>
      </div>

      <div className="lecturelayout">
        <aside className="lecturepanel">
          <div className="videobox">
            <PlayCircle />
            <span>{tr('Lecture video', 'فيديو المحاضرة')}</span>
            <small>{!videoAvailable ? tr('Coming soon', 'قريبًا') : videoUnlocked ? tr('Video access available', 'الفيديو متاح لك') : tr('Video purchase required', 'يتطلب شراء الفيديو')}</small>
          </div>

          {videoAvailable && videoUnlocked ? (
            <button
              className="primary full assetlink"
              disabled={videoBusy || (remainingViews !== null && remainingViews <= 0)}
              onClick={() => {
                if (readiness?.has_video) nav('/anatomate/lecture/' + lecture.slug + '/video')
                else void openProtectedAsset('video')
              }}
            >
              {videoBusy ? tr('Opening…', 'جارٍ الفتح…') : remainingViews === 0 ? tr('View limit reached', 'وصلت للحد الأقصى للمشاهدات') : tr('Watch video', 'شاهد الفيديو')}
            </button>
          ) : videoAvailable ? (
            <div className="contentbox compactpurchase">
              <Lock size={24} />
              <small>{tr('VIDEO ACCESS', 'الوصول للفيديو')}</small>
              <div className="price"><strong><bdi>{videoOffer.price} {tr('EGP', 'ج.م')}</bdi></strong><span>{videoOffer.viewLimit == null ? tr('video access', 'وصول للفيديو') : tr(videoOffer.viewLimit + ' video views', videoOffer.viewLimit + ' مشاهدات للفيديو')}</span></div>
              <button className="primary full" disabled={entitlementsLoading} onClick={() => nav('/checkout/' + lecture.slug + '?product=video')}>
                <CreditCard size={17} /> {tr('Unlock Video', 'افتح الفيديو')}
              </button>
            </div>
          ) : (
            <div className="contentbox compactpurchase unavailableproduct">
              <Clock3 size={24} />
              <small>{tr('VIDEO', 'الفيديو')}</small>
              <h3>{tr('Coming soon', 'قريبًا')}</h3>
              <p>{tr('The video for this lecture will be available soon.', 'فيديو هذه المحاضرة سيكون متاحًا قريبًا.')}</p>
            </div>
          )}

          <div className="datashowcard">
            {datashowAvailable && (
              <div className="availableformats">
                <span><FileText size={15} /> PPT / Datashow</span>
                {readiness?.has_pdf && <span><FileText size={15} /> PDF</span>}
                <small>{tr('Available protected formats. Originals remain private.', 'الصيغ المحمية المتاحة. الملفات الأصلية تظل خاصة.')}</small>
              </div>
            )}
            <div className="datashowcardhead">
              <BookOpen size={24} />
              <div><strong>{tr('PPT / Datashow', 'PPT / الداتاشو')}</strong><small>{tr('Protected PowerPoint-style slide viewer · watermarked', 'عارض شرائح PowerPoint محمي · بعلامة مائية')}</small></div>
            </div>
            {datashowAvailable && datashowUnlocked ? (
              <div className="protectedviewerbuttons">
                {documentVariants.length > 0 ? (
                  <div className="lecturevariants">
                    <small>{tr('LECTURE VERSIONS', 'نسخ المحاضرة')}</small>
                    {documentVariants.map((variant) => (
                      <div className="lecturevariant" key={variant.variant_key}>
                        <div>
                          <strong>{variant.label}</strong>
                          {variant.description && <span>{variant.description}</span>}
                        </div>
                        {variant.available_pdf ? (
                          <div className="lecturevariantactions">
                            <button className="primary" onClick={() => nav('/anatomate/lecture/' + lecture.slug + '/datashow?variant=' + encodeURIComponent(variant.variant_key))}>
                              <BookOpen size={16} /> {tr('Open PPT / Datashow', 'افتح PPT / الداتاشو')}
                            </button>
                            <button className="secondary" onClick={() => nav('/anatomate/lecture/' + lecture.slug + '/pdf?variant=' + encodeURIComponent(variant.variant_key))}>
                              <FileText size={16} /> {tr('Protected PDF', 'PDF محمي')}
                            </button>
                          </div>
                        ) : (
                          <span className="productionchip">{tr('Prepared · secure upload pending', 'جاهزة · جاري الرفع الآمن')}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <button className="primary full" onClick={() => nav('/anatomate/lecture/' + lecture.slug + '/datashow')}>
                      <BookOpen size={17} /> {tr('Open PPT / Datashow', 'افتح PPT / الداتاشو')}
                    </button>
                    <button className="secondary full" onClick={() => nav('/anatomate/lecture/' + lecture.slug + '/pdf')}>
                      <FileText size={17} /> {tr('Open Protected PDF', 'افتح PDF المحمي')}
                    </button>
                  </>
                )}
              </div>
            ) : datashowAvailable ? (
              <>
                <div className="price"><strong><bdi>{datashowOffer.price} {tr('EGP', 'ج.م')}</bdi></strong><span>{tr('viewer-only access', 'عرض فقط بدون تحميل')}</span></div>
                <button className="secondary full" disabled={entitlementsLoading} onClick={() => nav('/checkout/' + lecture.slug + '?product=datashow')}>
                  <Lock size={17} /> {tr('Unlock Datashow', 'افتح الداتاشو')}
                </button>
              </>
            ) : (
              <div className="unavailableproduct">
                <Clock3 size={20} />
                <strong>{tr('Datashow coming soon', 'الداتاشو قريبًا')}</strong>
                <small>{tr('The slides for this lecture will be available soon.', 'شرائح هذه المحاضرة ستكون متاحة قريبًا.')}</small>
              </div>
            )}
            <small className="assetnote">{tr('Datashow and PDF open inside KIFARO only. Every displayed page carries “Dr. Kirolus Fares” plus the signed-in student\'s identity and viewing time.', 'الداتاشو والـ PDF يفتحوا داخل KIFARO فقط. كل صفحة معروضة تحمل اسم “Dr. Kirolus Fares” مع بيانات الطالب المسجّل ووقت المشاهدة.')}</small>
          </div>

          {bundleAvailable && !videoUnlocked && !datashowUnlocked && (
            <div className="contentbox compactpurchase">
              <small>{tr('BEST VALUE', 'الأوفر')}</small>
              <h3>{tr('Video + Datashow Bundle', 'باقة الفيديو + الداتاشو')}</h3>
              <div className="price"><strong><bdi>{bundleOffer.price} {tr('EGP', 'ج.م')}</bdi></strong><span>{tr('both access types', 'الاتنين معًا')}</span></div>
              <button className="primary full" onClick={() => nav('/checkout/' + lecture.slug + '?product=bundle')}>
                <CreditCard size={17} /> {tr('View Bundle', 'عرض الباقة')}
              </button>
            </div>
          )}

          {isAdmin && (
            <div className="adminoriginals">
              <small>{tr('ADMIN ORIGINAL FILES', 'الملفات الأصلية (للإدارة)')}</small>
              {(readiness?.has_pdf || readiness?.has_pptx) ? (
                <div className="adminquick">
                  {readiness?.has_pdf && <button className="secondary" onClick={() => void openProtectedAsset('pdf')}>{tr('Original PDF', 'ملف PDF الأصلي')}</button>}
                  {readiness?.has_pptx && <button className="secondary" onClick={() => void openProtectedAsset('pptx')}>{tr('Original PowerPoint', 'ملف PowerPoint الأصلي')}</button>}
                </div>
              ) : (
                <div className="authmessage">
                  {tr('No original PDF/PPT is linked to this lecture yet.', 'لا يوجد PDF/PPT أصلي مربوط بهذه المحاضرة حتى الآن.')}
                  {' '}<bdi>{lecture.id}</bdi>
                </div>
              )}
            </div>
          )}

          {lecture.status !== 'free' && videoUnlocked && <small className="assetnote">{entitlement?.view_limit == null ? tr('Unlimited video views for this purchase.', 'مشاهدات غير محدودة للفيديو مع هذا الشراء.') : tr(remainingViews + ' of ' + entitlement.view_limit + ' video views remaining.', 'متبقي ' + remainingViews + ' من ' + entitlement.view_limit + ' مشاهدات.')}</small>}
          {videoMessage && <div className="authmessage">{videoMessage}</div>}

          <div className="lectureprogress">
            <small>{tr('YOUR PROGRESS', 'تقدمك')}</small>
            <div className="progress"><i style={{ width: (state.progress || 0) + '%' }} /></div>
            <span>{state.completed ? tr('Completed', 'مكتملة') : <>{tr('', 'مكتمل ')}<bdi dir="ltr">{state.progress || 0}%</bdi>{tr(' complete', '')}</>}</span>
          </div>
        </aside>

        <section className="lecturecontent">
          {lecture.placeholder ? (
            <div className="productionnotice">
              <ProductionChip />
              <p>{tr(
                'Notes, learning objectives and practice questions for this lecture are being prepared and medically reviewed. You will see them here as soon as they are published.',
                'الملاحظات وأهداف المحاضرة وأسئلة التدريب بتتجهّز وبتتراجع طبيًا، وهتظهر هنا أول ما تتنشر.',
              )}</p>
            </div>
          ) : <p className="lead">{lecture.description}</p>}
          {lecture.reviewedBy && (
            <p className="reviewedby"><ShieldCheck size={15} /> {tr('Medically reviewed by', 'مراجعة طبية:')} <strong>{lecture.reviewedBy}</strong>{lecture.reviewedAt && <> · <bdi>{new Date(lecture.reviewedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'short', year: 'numeric' })}</bdi></>}</p>
          )}
          {getVivaDeck(lecture.id) && <div className="viva-launch">
            <div><h2>KIFARO Viva</h2><p>{tr('5 short questions · Free self-assessment pilot', '٥ أسئلة قصيرة · تجربة مجانية بتقييم ذاتي')}</p></div>
            <button className="primary" onClick={() => nav(`/anatomate/lecture/${lecture.slug}/viva`)}><Brain size={18} />{tr('Test me on this lecture', 'امتحنّي في المحاضرة دي')}</button>
          </div>}
          {lecture.placeholder ? bankCta : <>
          <div className="tabs">
            <button className={tab === 'learn' ? 'active' : ''} onClick={() => setTab('learn')}>{tr('Learning objectives', 'أهداف المحاضرة')}</button>
            <button className={tab === 'clinical' ? 'active' : ''} onClick={() => setTab('clinical')}>{tr('Clinical relevance', 'الأهمية الإكلينيكية')}</button>
            <button className={tab === 'pearls' ? 'active' : ''} onClick={() => setTab('pearls')}>{tr('Exam Pearls', 'نقاط الامتحان')}</button>
            <button className={tab === 'recall' ? 'active' : ''} onClick={() => setTab('recall')}>{tr('Active Recall', 'استرجاع نشط')}</button>
            <button className={tab === 'mcq' ? 'active' : ''} onClick={() => setTab('mcq')}>{tr('MCQ Challenge', 'تحدي MCQ')}</button>
          </div>

          {tab === 'learn' && <ContentList title={tr('Learning objectives', 'أهداف المحاضرة')} items={lecture.objectives} />}
          {tab === 'clinical' && <ContentList title={tr('Clinical relevance', 'الأهمية الإكلينيكية')} items={lecture.clinical} />}
          {tab === 'pearls' && <ContentList title={tr('AnatoMate Exam Pearls', 'نقاط الامتحان من AnatoMate')} items={lecture.pearls} />}
          {tab === 'recall' && (
            <div className="studytabstack">
              <ContentList title={tr('Active Recall', 'استرجاع نشط')} items={lecture.activeRecall} />
              <StudyResourcePanel
                title={tr('Active Recall Visuals', 'صور الاسترجاع النشط')}
                resources={recallResources}
                lectureSlug={lecture.slug}
                available={datashowAvailable}
                unlocked={datashowUnlocked}
                go={nav}
              />
            </div>
          )}
          {tab === 'mcq' && (
            <div className="studytabstack">
              {bankCta}
              <StudyResourcePanel
                title={tr('MCQ & Spotter Visuals', 'صور MCQ وSpotters')}
                resources={mcqResources}
                lectureSlug={lecture.slug}
                available={datashowAvailable}
                unlocked={datashowUnlocked}
                go={nav}
              />
            </div>
          )}
          </>}
        </section>
      </div>
    </div>
  )
}

function CheckoutPage() {
  const { slug } = useParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const { entitlementByLecture, loading: entitlementsLoading } = useEntitlements(user?.id)
  const { settings: lectureSettings } = useLectureSettings()
  const { offerFor, loading: offerLoading } = usePricingRules()
  const { byLecture: assetReadiness } = useAssetReadiness()
  const baseLecture = getLectureBySlug(slug)
  const lectureSetting = baseLecture ? lectureSettings.get(baseLecture.id) : undefined
  const lecture = baseLecture && (lectureSetting?.published ?? true) ? applyLectureSetting(baseLecture, lectureSetting) : undefined
  const requested = searchParams.get('product')
  const product = requested === 'video' || requested === 'datashow' || requested === 'bundle' ? requested : 'bundle'
  const [paymentBusy, setPaymentBusy] = useState(false)
  const [paymentMessage, setPaymentMessage] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'card'|'wallet'>('card')
  const tr = useTr()

  if (!lecture) {
    return <div className="page"><PageHead eyebrow={tr('KIFARO CHECKOUT', 'الدفع في KIFARO')} title={tr('Lecture not found', 'المحاضرة غير موجودة')} body={tr('This lecture is not available.', 'هذه المحاضرة غير متاحة.')} /></div>
  }

  // Free lectures include their video and protected Datashow/PDF: never send them to payment.
  if (lecture.status === 'free') {
    return (
      <div className="page">
        <PageHead eyebrow={tr('FREE LECTURE', 'محاضرة مجانية')} title={lecture.title} body={tr('This lecture is free. Video and protected slides open without payment.', 'المحاضرة مجانية، والفيديو والشرائح المحمية متاحين بدون دفع.')} />
        <button className="primary" onClick={() => nav('/anatomate/lecture/' + lecture.slug)}><BookOpen size={17}/>{tr('Open free lecture', 'افتح المحاضرة المجانية')}</button>
      </div>
    )
  }

  const basePrice = getLecturePrice(lecture, lectureSetting)
  const datashowBasePrice = 30
  const videoOffer = offerFor(lecture.id, basePrice, 'video')
  const datashowOffer = offerFor(lecture.id, datashowBasePrice, 'datashow')
  const bundleOffer = offerFor(lecture.id, basePrice + datashowBasePrice, 'bundle')
  const offers = { video: videoOffer, datashow: datashowOffer, bundle: bundleOffer }
  const offer = offers[product]
  const readiness = assetReadiness.get(lecture.id)
  // Free lectures returned above, so only an uploaded video makes this product available here.
  const videoAvailable = Boolean(readiness?.has_video)
  const datashowAvailable = Boolean(readiness?.has_datashow)
  const availability = { video: videoAvailable, datashow: datashowAvailable, bundle: videoAvailable && datashowAvailable }
  const selectedAvailable = availability[product]
  const entitlement = entitlementByLecture.get(lecture.id)
  const ownsSelected =
    product === 'video' ? Boolean(entitlement?.video_access) :
    product === 'datashow' ? Boolean(entitlement?.datashow_access) :
    Boolean(entitlement?.video_access && entitlement?.datashow_access)

  const startPayment = async () => {
    if (!supabase || !user || paymentBusy) return
    setPaymentBusy(true)
    setPaymentMessage('')

    const popup = window.open('', '_self')
    const { data, error } = await supabase.functions.invoke('paymob-create-checkout', {
      body: { lectureId: lecture.id, productType: product, paymentMethod },
    })

    if (error || data?.error || !data?.checkoutUrl) {
      setPaymentBusy(false)
      setPaymentMessage(data?.error || error?.message || tr('Could not start Paymob checkout.', 'تعذّر بدء الدفع عبر Paymob.'))
      return
    }

    if (popup) popup.location.href = String(data.checkoutUrl)
    else window.location.href = String(data.checkoutUrl)
  }

  return (
    <div className="page">
      <PageHead eyebrow={tr('SECURE CHECKOUT', 'دفع آمن')} title={tr('Choose your access', 'اختر نوع الوصول')} body={tr('Video and Datashow are separate products. Bundle unlocks both.', 'الفيديو والداتاشو منتجان منفصلان، والباقة تفتح الاتنين.')} />

      <div className="productchooser">
        <button disabled={!videoAvailable} className={product === 'video' ? 'selected' : ''} onClick={() => setSearchParams({ product: 'video' })}>
          <PlayCircle size={24} /><strong>{tr('Video', 'الفيديو')}</strong><span>{videoAvailable ? <bdi>{videoOffer.price} {tr('EGP', 'ج.م')}</bdi> : tr('Coming soon', 'قريبًا')}</span>
        </button>
        <button disabled={!datashowAvailable} className={product === 'datashow' ? 'selected' : ''} onClick={() => setSearchParams({ product: 'datashow' })}>
          <BookOpen size={24} /><strong>{tr('Datashow', 'الداتاشو')}</strong><span>{datashowAvailable ? <bdi>{datashowOffer.price} {tr('EGP', 'ج.م')}</bdi> : tr('Coming soon', 'قريبًا')}</span>
        </button>
        <button disabled={!availability.bundle} className={product === 'bundle' ? 'selected' : ''} onClick={() => setSearchParams({ product: 'bundle' })}>
          <Sparkles size={24} /><strong>{tr('Bundle', 'الباقة')}</strong><span>{availability.bundle ? <bdi>{bundleOffer.price} {tr('EGP', 'ج.م')}</bdi> : tr('Not ready', 'غير جاهزة')}</span>
        </button>
      </div>

      <div className="contentbox">
        <small>ANATOMATE BY KIFARO</small>
        <h2>{lecture.title}</h2>
        <p>{tr('Year', 'السنة')} {lecture.year} · {lecture.module}</p>

        <div className="price">
          <strong><bdi>{offer.price} {tr('EGP', 'ج.م')}</bdi></strong>
          <span>{product === 'datashow' ? tr('viewer-only Datashow access', 'وصول للداتاشو (عرض فقط)') : product === 'bundle' ? tr('video + Datashow access', 'وصول للفيديو + الداتاشو') : offer.viewLimit == null ? tr('video access', 'وصول للفيديو') : tr(offer.viewLimit + ' video views', offer.viewLimit + ' مشاهدات للفيديو')}</span>
        </div>

        {product !== 'video' && (
          <div className="watermarkpromise">
            <ShieldCheck size={22} />
            <div><strong>{tr('Protected Datashow + PDF Viewer', 'داتاشو وعارض PDF محميين')}</strong><p>{tr('No student PowerPoint or original PDF download. Content opens inside KIFARO with “Dr. Kirolus Fares” plus the student\'s identity and viewing time on every displayed page.', 'لا يوجد تحميل لملف PowerPoint أو PDF الأصلي. المحتوى يفتح داخل KIFARO، وكل صفحة معروضة تحمل اسم “Dr. Kirolus Fares” مع بيانات الطالب ووقت المشاهدة.')}</p></div>
          </div>
        )}

        {!selectedAvailable ? (
          <div className="unavailablecheckout">
            <Clock3 size={24} />
            <strong>{tr('This option is not available yet.', 'هذا الاختيار غير متاح بعد.')}</strong>
            <p>{tr('Checkout opens as soon as this lecture\'s content is ready.', 'الدفع هيتفتح أول ما محتوى المحاضرة يبقى جاهز.')}</p>
          </div>
        ) : !user ? (
          <>
            <p>{tr('Sign in first so the purchase can be permanently attached to your KIFARO account.', 'سجّل الدخول أولًا علشان الشراء يتربط بحسابك في KIFARO بشكل دائم.')}</p>
            <button className="primary full" onClick={() => nav('/login')}><LogIn size={17} /> {tr('Sign in to continue', 'سجّل الدخول للمتابعة')}</button>
          </>
        ) : ownsSelected ? (
          <>
            <div className="price"><strong>{tr('Purchased', 'تم الشراء')}</strong><span>{tr('access is active', 'الوصول مفعّل')}</span></div>
            <button className="primary full" onClick={() => nav(product === 'datashow' ? '/anatomate/lecture/' + lecture.slug + '/datashow' : '/anatomate/lecture/' + lecture.slug)}>
              <Check size={17} /> {tr('Open content', 'افتح المحتوى')}
            </button>
          </>
        ) : (
          <>
            <div className="manualcheckoutnotice">
              <ShieldCheck size={20} />
              <div>
                <strong>{tr('Manual payment is currently available', 'الدفع اليدوي هو المتاح حاليًا')}</strong>
                <span>{tr('Pay by InstaPay or mobile wallet, then submit the transaction reference and receipt for verification.', 'ادفع عن طريق InstaPay أو المحفظة، ثم ابعت رقم العملية والإيصال للمراجعة.')}</span>
              </div>
            </div>
            <button
              className="primary full"
              disabled={entitlementsLoading || offerLoading}
              onClick={() => nav(
                '/manual-payment?target=lecture&lecture=' + encodeURIComponent(lecture.id)
                + '&product=' + encodeURIComponent(product)
                + '&amount=' + encodeURIComponent(String(offer.price))
                + (offer.viewLimit == null ? '' : '&viewLimit=' + encodeURIComponent(String(offer.viewLimit)))
              )}
            >
              <Phone size={17} /> {tr('Continue to manual payment', 'كمّل للدفع اليدوي')}
            </button>
            <small className="assetnote">{tr('Card and automated gateway payments are hidden until they are officially enabled. Access opens only after KIFARO verifies your transfer.', 'الدفع بالبطاقات وبوابة الدفع مخفيين مؤقتًا لحد تفعيلهم رسميًا. المحتوى يفتح فقط بعد مراجعة التحويل من KIFARO.')}</small>
          </>
        )}

        <button className="secondary full" onClick={() => nav('/anatomate/lecture/' + lecture.slug)}>{tr('Back to lecture', 'العودة للمحاضرة')}</button>
        <small className="assetnote">{tr('Every purchase is verified on our servers before access is granted.', 'كل عملية شراء بيتم التحقق منها على السيرفر قبل فتح المحتوى.')}</small>
      </div>
    </div>
  )
}

function PaymentReturnPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [checking, setChecking] = useState(true)
  const tr = useTr()
  const [status, setStatus] = useState<'checking' | 'signin' | 'confirmed' | 'pending' | 'failed'>('checking')
  const successHint = params.get('success')
  const transactionId = params.get('id')

  useEffect(() => {
    let active = true
    const verify = async () => {
      if (!user) {
        if (active) {
          setChecking(false)
          setStatus('signin')
        }
        return
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        if (!active) return
        await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 800 : 1600))
        if (!supabase) break
        const [lectureAccess, moduleAccess] = await Promise.all([
          supabase
            .from('lecture_entitlements')
            .select('lecture_id, source, granted_at')
            .eq('user_id', user.id)
            .is('revoked_at', null)
            .order('granted_at', { ascending: false })
            .limit(1),
          supabase
            .from('module_entitlements')
            .select('module_code, product_type, source, granted_at, expires_at')
            .eq('user_id', user.id)
            .is('revoked_at', null)
            .gt('expires_at', new Date().toISOString())
            .order('granted_at', { ascending: false })
            .limit(1),
        ])

        const lectureConfirmed = lectureAccess.data?.length && String(lectureAccess.data[0].source || '').startsWith('paymob:')
        const moduleConfirmed = moduleAccess.data?.length && String(moduleAccess.data[0].source || '').startsWith('paymob:')

        if (lectureConfirmed || moduleConfirmed) {
          if (active) {
            setChecking(false)
            setStatus('confirmed')
          }
          return
        }
      }

      if (active) {
        setChecking(false)
        setStatus(successHint === 'true' ? 'pending' : 'failed')
      }
    }

    void verify()
    return () => { active = false }
  }, [user?.id, successHint])

  return (
    <div className="page">
      <div className="contentbox paymentreturn">
        <div className={checking ? 'paymentreturnicon checking' : 'paymentreturnicon'}>{checking ? <Clock3 size={30}/> : <ShieldCheck size={30}/>}</div>
        <small>PAYMOB · KIFARO</small>
        <h2>{checking ? tr('Checking payment', 'جارٍ التحقق من الدفع') : tr('Payment status', 'حالة الدفع')}</h2>
        <p>{{
          checking: tr('Confirming payment with Paymob…', 'جارٍ تأكيد الدفع مع Paymob…'),
          signin: tr('Sign in to see your purchased content.', 'سجّل الدخول لتشوف المحتوى اللي اشتريته.'),
          confirmed: tr('Payment confirmed. Your KIFARO access is active.', 'تم تأكيد الدفع. وصولك في KIFARO مفعّل.'),
          pending: tr('Paymob accepted the payment. KIFARO is still waiting for the secure server confirmation; refresh My Library in a moment.', 'تم قبول الدفع من Paymob، وKIFARO لسه مستني التأكيد من السيرفر. حدّث صفحة مكتبتي بعد شوية.'),
          failed: tr('Payment was not confirmed. No access has been granted.', 'لم يتم تأكيد الدفع، ولم يُفتح أي محتوى.'),
        }[status]}</p>
        {transactionId && <small className="assetnote">{tr('Transaction reference:', 'رقم العملية:')} <bdi>{transactionId}</bdi></small>}
        <div className="paymentreturnactions">
          <button className="primary" onClick={() => nav('/assessments')}><ClipboardCheck size={17}/> {tr('Assessments', 'التقييمات')}</button>
          <button className="secondary" onClick={() => nav('/library')}><Library size={17}/> {tr('My Library', 'مكتبتي')}</button>
          <button className="secondary" onClick={() => nav('/anatomate')}><BookOpen size={17}/> AnatoMate</button>
        </div>
      </div>
    </div>
  )
}

// Arabic count agreement: 1 صورة واحدة, 2 صورتان, 3–10 صور, 11+ صورة.
function arabicImageCount(count: number) {
  if (count === 1) return 'صورة واحدة'
  if (count === 2) return 'صورتان'
  if (count >= 3 && count <= 10) return count + ' صور'
  return count + ' صورة'
}

function StudyResourcePanel({
  title,
  resources,
  lectureSlug,
  available,
  unlocked,
  go,
}: {
  title: string
  resources: StudyResource[]
  lectureSlug: string
  available: boolean
  unlocked: boolean
  go: (path: string) => void
}) {
  const tr = useTr()
  if (!resources.length) return null

  return (
    <div className="contentbox studyresources">
      <div className="studyresourceshead">
        <div>
          <small>{tr('END-OF-LECTURE STUDY IMAGES', 'صور المراجعة في نهاية المحاضرة')}</small>
          <h2>{title}</h2>
        </div>
        <span>{tr(resources.length + (resources.length === 1 ? ' visual' : ' visuals'), arabicImageCount(resources.length))}</span>
      </div>
      <p className="studyresourcesnote">
        {tr(
          'Open the original study slide inside KIFARO. It stays view-only and carries the same personal watermark as the Datashow.',
          'افتح شريحة المراجعة الأصلية داخل KIFARO. تظل للعرض فقط وتحمل نفس العلامة المائية الشخصية الخاصة بالداتاشو.'
        )}
      </p>
      <div className="studyresourcegrid">
        {resources.map((resource) => {
          const target = unlocked
            ? '/anatomate/lecture/' + lectureSlug + '/datashow?page=' + resource.page
            : '/checkout/' + lectureSlug + '?product=datashow'
          return (
            <button
              key={resource.page + '-' + resource.title}
              className={unlocked ? 'studyresourcecard' : 'studyresourcecard locked'}
              disabled={!available}
              onClick={() => go(target)}
            >
              <span className="studyresourceicon">{unlocked ? <BookOpen size={21} /> : <Lock size={20} />}</span>
              <span className="studyresourcecopy">
                <strong>{resource.title}</strong>
                <small>
                  {available
                    ? (unlocked
                      ? tr('Open protected slide ', 'افتح الشريحة المحمية ') + resource.page
                      : tr('Unlock Datashow to open', 'افتح الداتاشو للوصول'))
                    : tr('Study slide not uploaded yet', 'شريحة المراجعة لم تُرفع بعد')}
                </small>
              </span>
              {available && <ChevronRight size={18} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ContentList({ title, items }: { title: string; items: string[] }) {
  const tr = useTr()
  const emptyText = tr('This section is in production for this lecture.', 'القسم ده لسه قيد الإنتاج للمحاضرة دي.')
  return (
    <div className="contentbox">
      <h2>{title}</h2>
      {items.length === 0 && <p className="emptynote">{emptyText}</p>}
      <div className="learninglist">
        {items.map((item, index) => (
          <div key={item}><span>{String(index + 1).padStart(2, '0')}</span><p dir="auto">{item}</p></div>
        ))}
      </div>
    </div>
  )
}

function Topics({ lectures, go }: { lectures: any[]; go: (path: string) => void }) {
  const tr = useTr()
  return (
    <div className="page">
      <PageHead eyebrow="ANATOMATE" title={tr('Topics', 'الموضوعات')} body={tr('Review anatomy by region, system and clinical relevance.', 'راجع التشريح حسب المنطقة والجهاز والأهمية الإكلينيكية.')} />
      <div className="topicgrid">
        {lectures.map((lecture, index) => (
          <button className="topiccard clickable" key={lecture.id} onClick={() => go('/anatomate/lecture/' + lecture.slug)}>
            <span className="topicindex">{String(index + 1).padStart(2, '0')}</span>
            <div>
              <small>{lecture.system}</small><h3>{lecture.title}</h3>{lecture.available ? <p>{lecture.description}</p> : <p><ProductionChip /></p>}
              <div className="tags"><span>{tr('Year', 'السنة')} {lecture.year}</span><span><bdi>{lecture.duration} {tr('min', 'دقيقة')}</bdi></span><span>{tr('Lecture', 'محاضرة')} {lecture.sequence}</span></div>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

function Studio() {
  const tr = useTr()
  const go = useNavigate()
  const tools = [
    { title: tr('Flashcards', 'بطاقات المراجعة'), body: tr('666 active-recall cards from your learning points.', '666 بطاقة استرجاع من نقاط التعلم.'), action: () => go('/flashcards'), ready: true },
    { title: tr('Revision Builder', 'منشئ المراجعة'), body: tr('Build a focused revision session.', 'جهّز جلسة مراجعة مركزة.'), ready: false },
    { title: tr('Exam Preparation', 'التحضير للامتحان'), body: tr('Practice clinically oriented MCQs.', 'تدرب على أسئلة MCQ إكلينيكية.'), ready: false },
    { title: tr('Saved Notes', 'الملاحظات المحفوظة'), body: tr('Keep important concepts in one place.', 'احتفظ بالمفاهيم المهمة في مكان واحد.'), ready: false },
  ]
  return (
    <div className="page">
      <PageHead eyebrow={tr('TOOLS', 'الأدوات')} title="KIFARO Studio" body={tr('Study tools that turn content into active revision.', 'أدوات مذاكرة بتحوّل المحتوى لمراجعة نشطة.')} />
      <div className="toolgrid">
        {tools.map((tool) => (
          <div className="toolcard" key={tool.title}><div className="softicon"><Sparkles /></div><h3>{tool.title}</h3><p>{tool.body}</p><button className="secondary" disabled={!tool.ready} onClick={tool.action}>{tool.ready ? tr('Open flashcards', 'افتح البطاقات') : tr('Coming soon', 'قريبًا')}</button></div>
        ))}
      </div>
    </div>
  )
}

function LibraryPage({ lectures, update, flash, t, go }: { lectures: any[]; update: any; flash: any; t: any; go: (path: string) => void }) {
  const favorites = lectures.filter((lecture) => lecture.favorite)
  const visible = favorites.length ? favorites : lectures.slice(0, 3)
  const tr = useTr()
  return (
    <div className="page">
      <PageHead eyebrow={tr('MY LIBRARY', 'مكتبتي')} title={t.library} body={tr('Favorites and saved learning items.', 'المفضلة والمحتوى المحفوظ.')} />
      <div className="cards wide">
        {visible.map((lecture) => (
          <div className="coursecard" key={lecture.id}>
            <div className="cover"><Library /><span>{tr('YEAR', 'السنة')} {lecture.year}</span></div>
            <div className="cardbody">
              <small>{lecture.module}</small><h3>{lecture.title}</h3><p>{lecture.system}</p>
              <div className="cardactions">
                <button className="secondary" onClick={() => go('/anatomate/lecture/' + lecture.slug)}>{tr('Open', 'فتح')}</button>
                <button
                  className="icon star"
                  aria-label={tr('Toggle favorite', 'تبديل المفضلة')}
                  onClick={() => {
                    update(lecture.id, { favorite: !lecture.favorite })
                    flash(lecture.favorite ? t.removed : t.saved)
                  }}
                >
                  <Star fill={lecture.favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Prefs({ lang, setLang, theme, setTheme, t }: { lang: Lang; setLang: any; theme: Theme; setTheme: any; t: any }) {
  const themeNames: Record<Theme, [string, string]> = {
    blue: ['KIFARO Blue', 'أزرق KIFARO'], teal: ['Teal', 'فيروزي'], violet: ['Violet', 'بنفسجي'], forest: ['Forest', 'أخضر'],
  }
  return (
    <div className="prefscontent">
      <section>
        <h3>{t.theme}</h3>
        <div className="optionlist">
          {(['blue', 'teal', 'violet', 'forest'] as Theme[]).map((item) => (
            <button key={item} className={theme === item ? 'selected' : ''} onClick={() => setTheme(item)}>
              <span className={'swatch ' + item} />
              {themeNames[item][lang === 'ar' ? 1 : 0]}
              {theme === item && <Check />}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>{t.language}</h3>
        <div className="optionlist">
          <button className={lang === 'en' ? 'selected' : ''} onClick={() => setLang('en')}>English{lang === 'en' && <Check />}</button>
          <button className={lang === 'ar' ? 'selected' : ''} onClick={() => setLang('ar')}>العربية{lang === 'ar' && <Check />}</button>
        </div>
      </section>
    </div>
  )
}

function Course({ l, go, t }: { l: any; go: (path: string) => void; t: any }) {
  return (
    <button className="coursecard clickable" onClick={() => go('/anatomate/lecture/' + l.slug)}>
      <div className="cover"><Microscope /><span>{t.lecture} {l.sequence}</span></div>
      <div className="cardbody">
        <small>{l.module}</small><h3>{l.title}</h3><p>{l.system}{l.available === false && <> · <ProductionChip /></>}</p>
        <div className="meta"><bdi>{l.duration} {t.min}</bdi><bdi dir="ltr">{l.progress || 0}%</bdi></div>
        <div className="progress"><i style={{ width: (l.progress || 0) + '%' }} /></div>
      </div>
    </button>
  )
}

function Mini({ icon, title, body }: { icon: any; title: string; body: ReactNode }) {
  return <div className="minicard"><div className="minihead"><span className="softicon">{icon}</span><h3>{title}</h3></div><p>{body}</p></div>
}
